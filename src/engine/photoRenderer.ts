import type {
  PhotoAdjustments,
  PhotoBlurLayer,
  PhotoProjectState,
} from '../types/photo';
import { getSelfieSegmenter, segmentPersonMask } from './aiVision';

const segMaskCache = new Map<string, { w: number; h: number; mask: Float32Array }>();
let segLoading = false;

export async function ensurePhotoSegmentationMask(
  mediaId: string,
  img: HTMLImageElement
): Promise<boolean> {
  if (segMaskCache.has(mediaId)) return true;
  if (segLoading) return false;
  segLoading = true;
  try {
    const seg = await getSelfieSegmenter();
    if (!seg) return false;
    const maxDim = 640;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const sw = Math.max(32, Math.round((img.naturalWidth || 512) * scale));
    const sh = Math.max(32, Math.round((img.naturalHeight || 512) * scale));
    const c = document.createElement('canvas');
    c.width = sw;
    c.height = sh;
    const cctx = c.getContext('2d');
    if (!cctx) return false;
    cctx.drawImage(img, 0, 0, sw, sh);
    const mask = segmentPersonMask(seg, c);
    if (mask && mask.length === sw * sh) {
      segMaskCache.set(mediaId, { w: sw, h: sh, mask });
      return true;
    }
    return false;
  } finally {
    segLoading = false;
  }
}

function buildPhotoFilter(adj: PhotoAdjustments): string {
  let b = 100 + adj.brightness * 0.7 + adj.exposure * 0.6;
  let c = 100 + adj.contrast * 0.7;
  let s = 100 + adj.saturation * 0.9;
  let sepia = 0;
  let hue = 0;

  switch (adj.preset) {
    case 'cinematic':
      c += 18;
      s -= 15;
      b -= 4;
      break;
    case 'warm':
      sepia += 22;
      s += 12;
      break;
    case 'cool':
      hue = -12;
      s += 5;
      break;
    case 'vintage':
      sepia += 42;
      c -= 10;
      s -= 20;
      break;
    case 'bw':
      s = 0;
      c += 15;
      break;
    case 'vivid':
      s += 40;
      c += 14;
      break;
    case 'moody':
      b -= 12;
      c += 22;
      s -= 22;
      break;
    case 'matte':
      c -= 16;
      b += 8;
      s -= 10;
      break;
  }

  if (adj.temperature > 0) sepia += adj.temperature * 0.35;
  else if (adj.temperature < 0) hue += adj.temperature * 0.25;

  const parts = [
    `brightness(${Math.max(10, b)}%)`,
    `contrast(${Math.max(10, c)}%)`,
    `saturate(${Math.max(0, s)}%)`,
  ];
  if (sepia > 0) parts.push(`sepia(${Math.min(100, sepia)}%)`);
  if (hue !== 0) parts.push(`hue-rotate(${hue}deg)`);
  if (adj.blur > 0) parts.push(`blur(${adj.blur}px)`);
  return parts.join(' ');
}

function applyHighlightsShadowsGrainSharpness(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  adj: PhotoAdjustments
) {
  const needTone = adj.highlights !== 0 || adj.shadows !== 0 || adj.grain > 0 || adj.sharpness > 0;
  if (!needTone) return;

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Highlights, Shadows, Grain
  const hl = adj.highlights * 0.9;
  const sh = adj.shadows * 0.9;
  const grainAmt = (adj.grain / 100) * 45;

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];

    const lum = (r * 77 + g * 150 + b * 29) >> 8;
    if (hl !== 0 && lum > 128) {
      const weight = (lum - 128) / 127;
      const delta = hl * weight;
      r += delta;
      g += delta;
      b += delta;
    }
    if (sh !== 0 && lum < 128) {
      const weight = (128 - lum) / 128;
      const delta = sh * weight;
      r += delta;
      g += delta;
      b += delta;
    }
    if (grainAmt > 0) {
      const noise = (Math.random() - 0.5) * grainAmt;
      r += noise;
      g += noise;
      b += noise;
    }

    d[i] = Math.max(0, Math.min(255, r));
    d[i + 1] = Math.max(0, Math.min(255, g));
    d[i + 2] = Math.max(0, Math.min(255, b));
  }

  // Fast 4-neighbor sharpness pass if enabled
  if (adj.sharpness > 0) {
    const amt = (adj.sharpness / 100) * 0.85;
    const copy = new Uint8ClampedArray(d);
    const row = w * 4;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) {
          const center = copy[idx + c];
          const avg =
            (copy[idx - 4 + c] +
              copy[idx + 4 + c] +
              copy[idx - row + c] +
              copy[idx + row + c]) *
            0.25;
          d[idx + c] = Math.max(0, Math.min(255, center + (center - avg) * amt));
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

function traceShape(
  ctx: CanvasRenderingContext2D,
  shape: PhotoBlurLayer['shape'],
  w: number,
  h: number
) {
  ctx.beginPath();
  if (shape === 'square') {
    ctx.rect(-w / 2, -h / 2, w, h);
  } else if (shape === 'rounded') {
    ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) * 0.22);
  } else if (shape === 'circle') {
    ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (shape === 'star') {
    const outerR = Math.min(w, h) / 2;
    const innerR = outerR * 0.45;
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (Math.PI / 5) * i - Math.PI / 2;
      const px = Math.cos(angle) * r;
      const py = Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (shape === 'heart') {
    const s = Math.min(w, h) / 2;
    ctx.moveTo(0, s * 0.85);
    ctx.bezierCurveTo(-s * 1.3, s * 0.1, -s * 0.9, -s * 0.9, 0, -s * 0.35);
    ctx.bezierCurveTo(s * 0.9, -s * 0.9, s * 1.3, s * 0.1, 0, s * 0.85);
    ctx.closePath();
  }
}

export function renderPhotoProject(
  ctx: CanvasRenderingContext2D,
  ps: PhotoProjectState,
  imageMap: Map<string, HTMLImageElement>,
  showOriginal = false
) {
  const W = ps.frameWidth || 1080;
  const H = ps.frameHeight || 1080;
  ctx.clearRect(0, 0, W, H);

  const baseImg = ps.baseMediaId ? imageMap.get(ps.baseMediaId) : undefined;
  if (!baseImg || !baseImg.naturalWidth) {
    ctx.fillStyle = '#0F1521';
    ctx.fillRect(0, 0, W, H);
    return;
  }

  if (showOriginal) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
    const scale = Math.min(W / baseImg.naturalWidth, H / baseImg.naturalHeight);
    const dw = baseImg.naturalWidth * scale;
    const dh = baseImg.naturalHeight * scale;
    ctx.drawImage(baseImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
    return;
  }

  // 1. Frame Background (unless AI BG Removal transparent mode)
  if (!ps.bgRemoval.enabled || ps.bgRemoval.mode !== 'transparent') {
    if (ps.bgRemoval.enabled && ps.bgRemoval.mode === 'color') {
      ctx.fillStyle = ps.bgRemoval.bgColor;
      ctx.fillRect(0, 0, W, H);
    } else if (ps.bgRemoval.enabled && ps.bgRemoval.mode === 'gradient') {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, ps.bgRemoval.gradientStart);
      g.addColorStop(1, ps.bgRemoval.gradientEnd);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    } else if (ps.bgRemoval.enabled && ps.bgRemoval.mode === 'image' && ps.bgRemoval.bgMediaId) {
      const bgImg = imageMap.get(ps.bgRemoval.bgMediaId);
      if (bgImg && bgImg.naturalWidth) {
        const sc = Math.max(W / bgImg.naturalWidth, H / bgImg.naturalHeight);
        const bw = bgImg.naturalWidth * sc;
        const bh = bgImg.naturalHeight * sc;
        ctx.drawImage(bgImg, (W - bw) / 2, (H - bh) / 2, bw, bh);
      }
    } else if (ps.fitMode === 'color-bg') {
      ctx.fillStyle = ps.frameBgColor || '#000000';
      ctx.fillRect(0, 0, W, H);
    } else if (ps.fitMode === 'blur-bg') {
      ctx.save();
      ctx.filter = 'blur(28px) brightness(0.65)';
      const sc = Math.max(W / baseImg.naturalWidth, H / baseImg.naturalHeight);
      const bw = baseImg.naturalWidth * sc;
      const bh = baseImg.naturalHeight * sc;
      ctx.drawImage(baseImg, (W - bw) / 2, (H - bh) / 2, bw, bh);
      ctx.restore();
    } else {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, W, H);
    }
  }

  // 2. Source Crop Rect
  const sx = Math.max(0, Math.min(0.95, ps.crop.x)) * baseImg.naturalWidth;
  const sy = Math.max(0, Math.min(0.95, ps.crop.y)) * baseImg.naturalHeight;
  const sw = Math.max(10, Math.min(baseImg.naturalWidth - sx, ps.crop.w * baseImg.naturalWidth));
  const sh = Math.max(10, Math.min(baseImg.naturalHeight - sy, ps.crop.h * baseImg.naturalHeight));

  const fitScale =
    ps.fitMode === 'cover' ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
  const drawW = sw * fitScale;
  const drawH = sh * fitScale;

  // Prepare cropped + segmented base on scratch canvas if needed
  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = Math.max(2, Math.round(drawW));
  baseCanvas.height = Math.max(2, Math.round(drawH));
  const bctx = baseCanvas.getContext('2d');
  if (bctx) {
    bctx.filter = buildPhotoFilter(ps.adjustments);
    bctx.drawImage(baseImg, sx, sy, sw, sh, 0, 0, baseCanvas.width, baseCanvas.height);
    bctx.filter = 'none';

    applyHighlightsShadowsGrainSharpness(
      bctx,
      baseCanvas.width,
      baseCanvas.height,
      ps.adjustments
    );

    if (ps.bgRemoval.enabled && ps.baseMediaId) {
      const seg = segMaskCache.get(ps.baseMediaId);
      if (seg) {
        // Draw mask aligned with crop
        const maskCanvas = document.createElement('canvas');
        maskCanvas.width = seg.w;
        maskCanvas.height = seg.h;
        const mctx = maskCanvas.getContext('2d');
        if (mctx) {
          const mImg = mctx.createImageData(seg.w, seg.h);
          for (let i = 0; i < seg.mask.length; i++) {
            const conf = seg.mask[i];
            const alpha = Math.round(Math.min(1, Math.max(0, (conf - 0.25) / 0.5)) * 255);
            mImg.data[i * 4 + 3] = alpha;
          }
          mctx.putImageData(mImg, 0, 0);
          bctx.save();
          bctx.globalCompositeOperation = 'destination-in';
          const msx = ps.crop.x * seg.w;
          const msy = ps.crop.y * seg.h;
          const msw = ps.crop.w * seg.w;
          const msh = ps.crop.h * seg.h;
          bctx.drawImage(maskCanvas, msx, msy, msw, msh, 0, 0, baseCanvas.width, baseCanvas.height);
          bctx.restore();
        }
      }
    }
  }

  // Draw base photo with rotation & flip
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate((ps.rotation * Math.PI) / 180);
  ctx.scale(ps.flipH ? -1 : 1, ps.flipV ? -1 : 1);
  ctx.drawImage(baseCanvas, -drawW / 2, -drawH / 2, drawW, drawH);

  // Face Brightness Boost
  if (ps.faceLight.enabled && ps.faceLight.intensity > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const box = ps.faceLight.detectedBox || { x: 0.35, y: 0.18, w: 0.3, h: 0.35 };
    const cx = -drawW / 2 + (box.x + box.w / 2) * drawW;
    const cy = -drawH / 2 + (box.y + box.h / 2) * drawH;
    const rad =
      Math.max(box.w * drawW, box.h * drawH) *
      (0.8 + (ps.faceLight.softness / 100) * 0.9);
    const alpha = (ps.faceLight.intensity / 100) * 0.55;
    const grad = ctx.createRadialGradient(cx, cy, rad * 0.15, cx, cy, rad);
    grad.addColorStop(0, `rgba(255, 248, 238, ${alpha})`);
    grad.addColorStop(1, 'rgba(255, 248, 238, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // Vignette
  if (ps.adjustments.vignette > 0) {
    ctx.save();
    const vAlpha = (ps.adjustments.vignette / 100) * 0.78;
    const outerR = Math.hypot(W / 2, H / 2);
    const grad = ctx.createRadialGradient(W / 2, H / 2, outerR * 0.35, W / 2, H / 2, outerR);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${vAlpha})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // 3. Image / Sticker Layers
  for (const layer of ps.imageLayers) {
    const img = imageMap.get(layer.mediaId);
    if (!img || !img.naturalWidth) continue;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity / 100));
    ctx.globalCompositeOperation = layer.blendMode || 'source-over';
    const lw = (layer.width / 100) * W;
    const lh = (lw / img.naturalWidth) * img.naturalHeight;
    ctx.translate((layer.x / 100) * W, (layer.y / 100) * H);
    ctx.rotate((layer.rotation * Math.PI) / 180);
    ctx.drawImage(img, -lw / 2, -lh / 2, lw, lh);
    ctx.restore();
  }

  // 4. Shape Blur Layers
  for (const b of ps.blurLayers) {
    const snap = document.createElement('canvas');
    snap.width = W;
    snap.height = H;
    const sctx = snap.getContext('2d');
    if (!sctx) continue;
    sctx.drawImage(ctx.canvas, 0, 0);

    const divisor = Math.max(2, Math.min(28, Math.round(b.blurAmount * 0.75)));
    const tiny = document.createElement('canvas');
    tiny.width = Math.max(8, Math.round(W / divisor));
    tiny.height = Math.max(8, Math.round(H / divisor));
    const tctx = tiny.getContext('2d');
    if (tctx) {
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(snap, 0, 0, tiny.width, tiny.height);
    }

    const cx = (b.x / 100) * W;
    const cy = (b.y / 100) * H;
    const boxW = (b.width / 100) * W;
    const boxH = (b.height / 100) * H;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((b.rotation * Math.PI) / 180);
    traceShape(ctx, b.shape, boxW, boxH);
    ctx.clip();
    ctx.rotate((-b.rotation * Math.PI) / 180);
    ctx.translate(-cx, -cy);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.filter = `blur(${Math.max(1, Math.round(b.blurAmount * 0.6))}px)`;
    ctx.drawImage(tctx ? tiny : snap, 0, 0, W, H);
    ctx.restore();
  }

  // 5. Freehand Brush / Highlighter / Eraser Strokes
  for (const stroke of ps.drawStrokes) {
    if (stroke.points.length < 1) continue;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, (stroke.size / 1080) * H);
    if (stroke.tool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = '#000000';
    } else if (stroke.tool === 'highlighter') {
      ctx.globalAlpha = 0.4;
      ctx.strokeStyle = stroke.color;
    } else {
      ctx.strokeStyle = stroke.color;
    }
    ctx.beginPath();
    stroke.points.forEach((pt, idx) => {
      const px = pt.x * W;
      const py = pt.y * H;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    if (stroke.points.length === 1) {
      ctx.lineTo(stroke.points[0].x * W + 0.5, stroke.points[0].y * H + 0.5);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 6. Rich Text Layers
  for (const t of ps.textLayers) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, t.opacity / 100));
    const scaledSize = Math.round((t.fontSize / 1080) * H);
    ctx.font = `${t.fontWeight} ${scaledSize}px "${t.fontFamily}", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.translate((t.x / 100) * W, (t.y / 100) * H);
    ctx.rotate((t.rotation * Math.PI) / 180);

    const lines = t.text.split('\n');
    const lh = scaledSize * 1.25;
    const totalH = lines.length * lh;
    const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), 40);

    if (t.bgOpacity > 0) {
      ctx.save();
      ctx.globalAlpha *= t.bgOpacity / 100;
      ctx.fillStyle = t.bgColor;
      const pad = (t.bgPadding / 1080) * H;
      const r = (t.bgRadius / 1080) * H;
      ctx.beginPath();
      ctx.roundRect(-maxW / 2 - pad, -totalH / 2 - pad * 0.6, maxW + pad * 2, totalH + pad * 1.2, r);
      ctx.fill();
      ctx.restore();
    }

    if (t.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = Math.max(4, scaledSize * 0.12);
      ctx.shadowOffsetY = Math.max(2, scaledSize * 0.05);
    }

    lines.forEach((line, idx) => {
      const ly = -totalH / 2 + lh * (idx + 0.5);
      if (t.strokeWidth > 0) {
        ctx.lineWidth = (t.strokeWidth / 1080) * H * 2;
        ctx.strokeStyle = t.strokeColor;
        ctx.lineJoin = 'round';
        ctx.strokeText(line, 0, ly);
      }
      ctx.fillStyle = t.color;
      ctx.fillText(line, 0, ly);
    });
    ctx.restore();
  }
}

export async function exportPhotoProject(
  projectName: string,
  ps: PhotoProjectState,
  imageMap: Map<string, HTMLImageElement>,
  format: 'png' | 'jpeg' | 'webp',
  quality: number,
  outW: number,
  outH: number
): Promise<void> {
  const scaledState: PhotoProjectState = {
    ...ps,
    frameWidth: outW,
    frameHeight: outH,
  };
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  renderPhotoProject(ctx, scaledState, imageMap, false);

  const mime =
    format === 'png'
      ? 'image/png'
      : format === 'webp'
      ? 'image/webp'
      : 'image/jpeg';
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to export photo'))),
      mime,
      format === 'png' ? undefined : quality
    );
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = projectName.replace(/[^a-z0-9_-]/gi, '_');
  a.download = `${safeName}.${format}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
