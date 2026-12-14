import type {
  BeatMarker,
  BlurOverlay,
  ColorGrading,
  ImageOverlay,
  ProjectData,
  SpeedCurvePoint,
  TextOverlay,
  VideoClip,
} from '../types/editor';
import { getSelfieSegmenter, segmentPersonMask } from './aiVision';
import { getSmoothSlowMoPair } from './slowMoCache';
import type { ImageSegmenter } from '@mediapipe/tasks-vision';

export interface MediaElementCache {
  videos: Map<string, HTMLVideoElement>;
  images: Map<string, HTMLImageElement>;
}

let cachedSegmenter: ImageSegmenter | null = null;
let segmenterLoading = false;

export function preloadSegmenterIfNeeded(clips: VideoClip[]) {
  if (cachedSegmenter || segmenterLoading) return;
  if (clips.some((c) => c.bgRemoval.enabled)) {
    segmenterLoading = true;
    void getSelfieSegmenter().then((seg) => {
      cachedSegmenter = seg;
      segmenterLoading = false;
    });
  }
}

/**
 * Evaluates time-remapped source timestamp using either linear speed or SpeedCurvePoints.
 */
export function computeSourceTime(clip: VideoClip, localTimelineTime: number): number {
  if (clip.freezeFrame) {
    return clip.sourceStart;
  }

  let mappedOffset = 0;
  if (clip.speedCurve && clip.speedCurve.length >= 2) {
    const pts: SpeedCurvePoint[] = [...clip.speedCurve].sort((a, b) => a.t - b.t);
    const steps = 24;
    const targetNorm = Math.max(0, Math.min(1, localTimelineTime / Math.max(0.01, clip.duration)));
    const dt = (targetNorm * clip.duration) / steps;
    for (let i = 0; i < steps; i++) {
      const u = ((i + 0.5) / steps) * targetNorm;
      const spd = sampleSpeedCurve(pts, u);
      mappedOffset += dt * spd;
    }
  } else {
    mappedOffset = localTimelineTime * clip.speed;
  }

  if (clip.reverse) {
    const endPos = Math.min(clip.sourceDuration, clip.sourceStart + clip.duration * clip.speed);
    return Math.max(0, endPos - mappedOffset);
  }
  return Math.max(0, Math.min(clip.sourceDuration - 0.02, clip.sourceStart + mappedOffset));
}

export function sampleSpeedCurve(pts: SpeedCurvePoint[], u: number): number {
  if (u <= pts[0].t) return pts[0].speed;
  if (u >= pts[pts.length - 1].t) return pts[pts.length - 1].speed;
  for (let i = 0; i < pts.length - 1; i++) {
    if (u >= pts[i].t && u <= pts[i + 1].t) {
      const span = Math.max(0.0001, pts[i + 1].t - pts[i].t);
      const alpha = (u - pts[i].t) / span;
      // Smoothstep interpolation
      const s = alpha * alpha * (3 - 2 * alpha);
      return pts[i].speed + (pts[i + 1].speed - pts[i].speed) * s;
    }
  }
  return 1;
}

export function buildCssFilter(cg: ColorGrading): string {
  let b = 100 + cg.brightness * 0.7 + cg.exposure * 0.6;
  let c = 100 + cg.contrast * 0.7;
  let s = 100 + cg.saturation * 0.9;
  let sepia = 0;
  let hue = 0;

  switch (cg.preset) {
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
  }

  if (cg.temperature > 0) {
    sepia += cg.temperature * 0.35;
  } else if (cg.temperature < 0) {
    hue += cg.temperature * 0.25;
  }

  const parts = [
    `brightness(${Math.max(10, b)}%)`,
    `contrast(${Math.max(10, c)}%)`,
    `saturate(${Math.max(0, s)}%)`,
  ];
  if (sepia > 0) parts.push(`sepia(${Math.min(100, sepia)}%)`);
  if (hue !== 0) parts.push(`hue-rotate(${hue}deg)`);
  if (cg.blur > 0) parts.push(`blur(${cg.blur}px)`);
  return parts.join(' ');
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function applyChromaKeyToCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  colorHex: string,
  similarity: number,
  smoothness: number,
  spillReduction: number
) {
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const [kr, kg, kb] = hexToRgb(colorHex);
  const simDist = (similarity / 100) * 260;
  const smoothDist = Math.max(1, (smoothness / 100) * 120);

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const dist = Math.sqrt((r - kr) ** 2 + (g - kg) ** 2 + (b - kb) ** 2);

    if (dist < simDist) {
      data[i + 3] = 0;
    } else if (dist < simDist + smoothDist) {
      const alpha = (dist - simDist) / smoothDist;
      data[i + 3] = Math.round(data[i + 3] * alpha);
      if (spillReduction > 0 && kg > kr && kg > kb) {
        const factor = spillReduction / 100;
        const avgRB = (r + b) * 0.5;
        if (g > avgRB) {
          data[i + 1] = Math.round(g - (g - avgRB) * factor);
        }
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

function getBeatPulseScale(time: number, markers: BeatMarker[]): number {
  if (!markers.length) return 1;
  let boost = 0;
  for (const m of markers) {
    const dt = time - m.time;
    if (dt >= 0 && dt < 0.18) {
      const decay = 1 - dt / 0.18;
      boost = Math.max(boost, decay * 0.08 * (0.5 + m.strength * 0.5));
    }
  }
  return 1 + boost;
}

// Offscreen scratch canvas for per-clip chroma key / bg removal
let scratchCanvas: HTMLCanvasElement | null = null;
function getScratchCanvas(w: number, h: number): HTMLCanvasElement {
  if (!scratchCanvas) scratchCanvas = document.createElement('canvas');
  if (scratchCanvas.width !== w) scratchCanvas.width = w;
  if (scratchCanvas.height !== h) scratchCanvas.height = h;
  return scratchCanvas;
}

function sampleClipKeyframes(clip: VideoClip, localTime: number) {
  const kfs = clip.keyframes;
  if (!kfs || kfs.length === 0) {
    return {
      opacity: clip.opacity,
      scale: clip.scale,
      posX: clip.posX,
      posY: clip.posY,
      rotation: clip.rotation,
    };
  }
  const sorted = [...kfs].sort((a, b) => a.time - b.time);
  if (localTime <= sorted[0].time) return sorted[0];
  if (localTime >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1];

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localTime >= a.time && localTime <= b.time) {
      const span = Math.max(0.0001, b.time - a.time);
      const t = (localTime - a.time) / span;
      return {
        opacity: a.opacity + (b.opacity - a.opacity) * t,
        scale: a.scale + (b.scale - a.scale) * t,
        posX: a.posX + (b.posX - a.posX) * t,
        posY: a.posY + (b.posY - a.posY) * t,
        rotation: a.rotation + (b.rotation - a.rotation) * t,
      };
    }
  }
  return sorted[0];
}

function drawSingleVideoClip(
  ctx: CanvasRenderingContext2D,
  clip: VideoClip,
  sourceEl: HTMLVideoElement | HTMLImageElement,
  canvasW: number,
  canvasH: number,
  localTime: number,
  timelineTime: number,
  beatMarkers: BeatMarker[],
  transitionProgress: number // 0..1 (1 = fully visible)
) {
  const srcW =
    sourceEl instanceof HTMLVideoElement ? sourceEl.videoWidth : sourceEl.naturalWidth;
  const srcH =
    sourceEl instanceof HTMLVideoElement ? sourceEl.videoHeight : sourceEl.naturalHeight;
  if (!srcW || !srcH) return;

  const kf = sampleClipKeyframes(clip, localTime);

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, kf.opacity / 100));
  ctx.globalCompositeOperation = clip.blendMode || 'source-over';

  // Apply transition transform/alpha
  const tr = clip.transitionIn;
  if (tr && tr.type !== 'none' && transitionProgress < 1) {
    const p = transitionProgress;
    switch (tr.type) {
      case 'fade':
      case 'dissolve':
        ctx.globalAlpha *= p;
        break;
      case 'slide-left':
        ctx.translate((1 - p) * canvasW, 0);
        break;
      case 'slide-right':
        ctx.translate(-(1 - p) * canvasW, 0);
        break;
      case 'slide-up':
        ctx.translate(0, (1 - p) * canvasH);
        break;
      case 'zoom-in': {
        const s = 0.4 + 0.6 * p;
        ctx.translate(canvasW / 2, canvasH / 2);
        ctx.scale(s, s);
        ctx.translate(-canvasW / 2, -canvasH / 2);
        ctx.globalAlpha *= p;
        break;
      }
      case 'zoom-out': {
        const s = 1.6 - 0.6 * p;
        ctx.translate(canvasW / 2, canvasH / 2);
        ctx.scale(s, s);
        ctx.translate(-canvasW / 2, -canvasH / 2);
        ctx.globalAlpha *= p;
        break;
      }
      case 'wipe-left':
        ctx.beginPath();
        ctx.rect(0, 0, canvasW * p, canvasH);
        ctx.clip();
        break;
      case 'blur':
        ctx.filter = `blur(${(1 - p) * 24}px)`;
        ctx.globalAlpha *= p;
        break;
      case 'spin': {
        ctx.translate(canvasW / 2, canvasH / 2);
        ctx.rotate((1 - p) * Math.PI);
        ctx.scale(p, p);
        ctx.translate(-canvasW / 2, -canvasH / 2);
        break;
      }
      case 'glitch': {
        const jitter = (1 - p) * 35 * Math.sin(p * 40);
        ctx.translate(jitter, 0);
        ctx.globalAlpha *= 0.4 + 0.6 * p;
        break;
      }
    }
  }

  // Blur background fill mode
  if (clip.fitMode === 'blur-bg') {
    ctx.save();
    ctx.filter = 'blur(26px) brightness(0.6)';
    const coverScale = Math.max(canvasW / srcW, canvasH / srcH);
    const bw = srcW * coverScale;
    const bh = srcH * coverScale;
    ctx.drawImage(sourceEl, (canvasW - bw) / 2, (canvasH - bh) / 2, bw, bh);
    ctx.restore();
  }

  // Compute fit dimensions
  const fitScale =
    clip.fitMode === 'cover'
      ? Math.max(canvasW / srcW, canvasH / srcH)
      : Math.min(canvasW / srcW, canvasH / srcH);
  const drawW = srcW * fitScale;
  const drawH = srcH * fitScale;

  // Stabilization offset
  let stabDx = 0;
  let stabDy = 0;
  let stabZoom = 1;
  if (clip.stabilization.enabled && clip.stabilization.frames.length > 0) {
    const srcT = computeSourceTime(clip, localTime);
    const frames = clip.stabilization.frames;
    let nearest = frames[0];
    let minDiff = Infinity;
    for (const f of frames) {
      const d = Math.abs(f.t - srcT);
      if (d < minDiff) {
        minDiff = d;
        nearest = f;
      }
    }
    const strength = clip.stabilization.strength / 100;
    stabDx = nearest.dx * canvasW * strength;
    stabDy = nearest.dy * canvasH * strength;
    stabZoom = 1 + 0.12 * strength; // slight crop to hide border motion
  }

  const pulse = clip.beatPulse ? getBeatPulseScale(timelineTime, beatMarkers) : 1;

  ctx.translate(
    canvasW / 2 + (kf.posX / 100) * canvasW + stabDx,
    canvasH / 2 + (kf.posY / 100) * canvasH + stabDy
  );
  ctx.rotate((kf.rotation * Math.PI) / 180);
  ctx.scale(
    kf.scale * stabZoom * pulse * (clip.flipH ? -1 : 1),
    kf.scale * stabZoom * pulse * (clip.flipV ? -1 : 1)
  );

  // Color grading filter
  const cgFilter = buildCssFilter(clip.colorGrading);
  ctx.filter = cgFilter;

  const needsPixelProcessing = clip.chromaKey.enabled || clip.bgRemoval.enabled;

  if (needsPixelProcessing) {
    const sw = Math.max(64, Math.min(640, Math.round(drawW)));
    const sh = Math.max(64, Math.min(640, Math.round(drawH)));
    const sc = getScratchCanvas(sw, sh);
    const sctx = sc.getContext('2d', { willReadFrequently: true });
    if (sctx) {
      sctx.clearRect(0, 0, sw, sh);
      sctx.drawImage(sourceEl, 0, 0, sw, sh);

      if (clip.bgRemoval.enabled && cachedSegmenter) {
        const mask = segmentPersonMask(cachedSegmenter, sc);
        if (mask && mask.length === sw * sh) {
          const imgData = sctx.getImageData(0, 0, sw, sh);
          const d = imgData.data;
          for (let i = 0; i < sw * sh; i++) {
            const conf = mask[i]; // 0..1 person confidence
            if (clip.bgRemoval.mode === 'transparent') {
              d[i * 4 + 3] = Math.round(d[i * 4 + 3] * Math.min(1, Math.max(0, (conf - 0.25) / 0.5)));
            } else if (clip.bgRemoval.mode === 'color') {
              const alpha = Math.min(1, Math.max(0, (conf - 0.25) / 0.5));
              const [br, bg, bb] = hexToRgb(clip.bgRemoval.bgColor);
              d[i * 4] = Math.round(d[i * 4] * alpha + br * (1 - alpha));
              d[i * 4 + 1] = Math.round(d[i * 4 + 1] * alpha + bg * (1 - alpha));
              d[i * 4 + 2] = Math.round(d[i * 4 + 2] * alpha + bb * (1 - alpha));
            }
          }
          sctx.putImageData(imgData, 0, 0);
        }
      }

      if (clip.chromaKey.enabled) {
        applyChromaKeyToCanvas(
          sctx,
          sw,
          sh,
          clip.chromaKey.color,
          clip.chromaKey.similarity,
          clip.chromaKey.smoothness,
          clip.chromaKey.spillReduction
        );
      }

      ctx.drawImage(sc, -drawW / 2, -drawH / 2, drawW, drawH);
    }
  } else {
    const srcT = computeSourceTime(clip, localTime);
    const pair = clip.smoothSlowMo ? getSmoothSlowMoPair(clip.id, srcT) : null;
    if (pair) {
      ctx.drawImage(pair.a, -drawW / 2, -drawH / 2, drawW, drawH);
      if (pair.frac > 0.02) {
        const prevAlpha = ctx.globalAlpha;
        ctx.globalAlpha = prevAlpha * pair.frac;
        ctx.drawImage(pair.b, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.globalAlpha = prevAlpha;
      }
    } else {
      ctx.drawImage(sourceEl, -drawW / 2, -drawH / 2, drawW, drawH);
    }
  }

  // Face Brightness Boost (soft radial light over detected face or center-upper portrait area)
  if (clip.faceLight.enabled && clip.faceLight.intensity > 0) {
    ctx.save();
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'screen';
    const box = clip.faceLight.detectedBox || { x: 0.35, y: 0.18, w: 0.3, h: 0.35 };
    const cx = -drawW / 2 + (box.x + box.w / 2) * drawW;
    const cy = -drawH / 2 + (box.y + box.h / 2) * drawH;
    const rad = Math.max(box.w * drawW, box.h * drawH) * (0.8 + (clip.faceLight.softness / 100) * 0.9);
    const alpha = (clip.faceLight.intensity / 100) * 0.55;
    const grad = ctx.createRadialGradient(cx, cy, rad * 0.15, cx, cy, rad);
    grad.addColorStop(0, `rgba(255, 248, 238, ${alpha})`);
    grad.addColorStop(1, 'rgba(255, 248, 238, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Vignette
  if (clip.colorGrading.vignette > 0) {
    ctx.save();
    ctx.filter = 'none';
    const vAlpha = (clip.colorGrading.vignette / 100) * 0.75;
    const outerR = Math.hypot(drawW / 2, drawH / 2);
    const grad = ctx.createRadialGradient(0, 0, outerR * 0.35, 0, 0, outerR);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${vAlpha})`);
    ctx.fillStyle = grad;
    ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }

  ctx.restore();
}

function drawTextOverlay(
  ctx: CanvasRenderingContext2D,
  t: TextOverlay,
  canvasW: number,
  canvasH: number,
  timelineTime: number
) {
  const localT = timelineTime - t.startTime;
  const animDur = Math.max(0.1, Math.min(t.duration, t.animationDuration || 0.4));
  const p = Math.min(1, Math.max(0, localT / animDur));

  let displayText = t.text;
  let alpha = t.opacity / 100;
  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;

  switch (t.animation) {
    case 'fade':
      alpha *= p;
      break;
    case 'pop':
      scale = 0.5 + 0.5 * (1 - Math.pow(1 - p, 3));
      alpha *= p;
      break;
    case 'slide-up':
      offsetY = (1 - p) * 60;
      alpha *= p;
      break;
    case 'slide-down':
      offsetY = -(1 - p) * 60;
      alpha *= p;
      break;
    case 'slide-left':
      offsetX = (1 - p) * 80;
      alpha *= p;
      break;
    case 'bounce':
      scale = p < 1 ? 1 + Math.sin(p * Math.PI * 2.5) * 0.18 * (1 - p) : 1;
      break;
    case 'typewriter': {
      const chars = Math.max(1, Math.floor(t.text.length * p));
      displayText = t.text.slice(0, chars);
      break;
    }
  }

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  const scaledSize = Math.round((t.fontSize / 1080) * canvasH);
  ctx.font = `${t.fontWeight} ${scaledSize}px "${t.fontFamily}", sans-serif`;
  ctx.textAlign = t.align;
  ctx.textBaseline = 'middle';

  const px = (t.x / 100) * canvasW + offsetX;
  const py = (t.y / 100) * canvasH + offsetY;

  ctx.translate(px, py);
  ctx.rotate((t.rotation * Math.PI) / 180);
  ctx.scale(scale, scale);

  const lines = displayText.split('\n');
  const lineHeight = scaledSize * 1.25;
  const totalH = lines.length * lineHeight;
  const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), 40);

  // Background box
  if (t.bgOpacity > 0) {
    ctx.save();
    ctx.globalAlpha *= t.bgOpacity / 100;
    ctx.fillStyle = t.bgColor;
    const pad = (t.bgPadding / 1080) * canvasH;
    let boxX = -maxW / 2 - pad;
    if (t.align === 'left') boxX = -pad;
    if (t.align === 'right') boxX = -maxW - pad;
    const boxY = -totalH / 2 - pad * 0.6;
    const boxW = maxW + pad * 2;
    const boxH = totalH + pad * 1.2;
    const r = (t.bgRadius / 1080) * canvasH;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, r);
    ctx.fill();
    ctx.restore();
  }

  if (t.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = Math.max(4, scaledSize * 0.12);
    ctx.shadowOffsetY = Math.max(2, scaledSize * 0.05);
  }

  lines.forEach((line, idx) => {
    const ly = -totalH / 2 + lineHeight * (idx + 0.5);
    if (t.strokeWidth > 0) {
      ctx.lineWidth = (t.strokeWidth / 1080) * canvasH * 2;
      ctx.strokeStyle = t.strokeColor;
      ctx.lineJoin = 'round';
      ctx.strokeText(line, 0, ly);
    }
    ctx.fillStyle = t.color;
    ctx.fillText(line, 0, ly);
  });

  ctx.restore();
}

function drawImageOverlay(
  ctx: CanvasRenderingContext2D,
  ov: ImageOverlay,
  img: HTMLImageElement,
  canvasW: number,
  canvasH: number
) {
  if (!img.naturalWidth || !img.naturalHeight) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, ov.opacity / 100));
  ctx.globalCompositeOperation = ov.blendMode || 'source-over';
  const w = (ov.width / 100) * canvasW;
  const h = (w / img.naturalWidth) * img.naturalHeight;
  ctx.translate((ov.x / 100) * canvasW, (ov.y / 100) * canvasH);
  ctx.rotate((ov.rotation * Math.PI) / 180);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  ctx.restore();
}

let blurSnapCanvas: HTMLCanvasElement | null = null;
function getBlurSnapCanvas(w: number, h: number): HTMLCanvasElement {
  if (!blurSnapCanvas) blurSnapCanvas = document.createElement('canvas');
  if (blurSnapCanvas.width !== w) blurSnapCanvas.width = w;
  if (blurSnapCanvas.height !== h) blurSnapCanvas.height = h;
  return blurSnapCanvas;
}

function traceBlurShapePath(
  ctx: CanvasRenderingContext2D,
  shape: BlurOverlay['shape'],
  w: number,
  h: number
) {
  ctx.beginPath();
  if (shape === 'square') {
    const s = Math.min(w, h);
    ctx.rect(-s / 2, -s / 2, s, s);
  } else if (shape === 'rectangle') {
    ctx.rect(-w / 2, -h / 2, w, h);
  } else if (shape === 'rounded') {
    const r = Math.min(w, h) * 0.22;
    ctx.roundRect(-w / 2, -h / 2, w, h, r);
  } else if (shape === 'circle') {
    const r = Math.min(w, h) / 2;
    ctx.arc(0, 0, r, 0, Math.PI * 2);
  } else if (shape === 'oval') {
    ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (shape === 'diamond') {
    ctx.moveTo(0, -h / 2);
    ctx.lineTo(w / 2, 0);
    ctx.lineTo(0, h / 2);
    ctx.lineTo(-w / 2, 0);
    ctx.closePath();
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

let blurTinyCanvas: HTMLCanvasElement | null = null;
function getBlurTinyCanvas(w: number, h: number): HTMLCanvasElement {
  if (!blurTinyCanvas) blurTinyCanvas = document.createElement('canvas');
  if (blurTinyCanvas.width !== w) blurTinyCanvas.width = w;
  if (blurTinyCanvas.height !== h) blurTinyCanvas.height = h;
  return blurTinyCanvas;
}

function drawBlurOverlay(
  ctx: CanvasRenderingContext2D,
  b: BlurOverlay,
  canvasW: number,
  canvasH: number
) {
  const snap = getBlurSnapCanvas(canvasW, canvasH);
  const sctx = snap.getContext('2d');
  if (!sctx) return;
  sctx.clearRect(0, 0, canvasW, canvasH);
  sctx.drawImage(ctx.canvas, 0, 0);

  // Cross-browser guaranteed blur: downscale proportional to blurAmount, then upscale with smoothing
  const divisor = Math.max(2, Math.min(28, Math.round(b.blurAmount * 0.75)));
  const tinyW = Math.max(8, Math.round(canvasW / divisor));
  const tinyH = Math.max(8, Math.round(canvasH / divisor));
  const tiny = getBlurTinyCanvas(tinyW, tinyH);
  const tctx = tiny.getContext('2d');
  if (tctx) {
    tctx.imageSmoothingEnabled = true;
    tctx.imageSmoothingQuality = 'high';
    tctx.clearRect(0, 0, tinyW, tinyH);
    tctx.drawImage(snap, 0, 0, tinyW, tinyH);
  }

  const cx = (b.x / 100) * canvasW;
  const cy = (b.y / 100) * canvasH;
  const boxW = (b.width / 100) * canvasW;
  const boxH = (b.height / 100) * canvasH;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, b.opacity / 100));
  ctx.translate(cx, cy);
  ctx.rotate((b.rotation * Math.PI) / 180);
  traceBlurShapePath(ctx, b.shape, boxW, boxH);
  ctx.clip();

  ctx.rotate((-b.rotation * Math.PI) / 180);
  ctx.translate(-cx, -cy);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.filter = `blur(${Math.max(1, Math.round(b.blurAmount * 0.6))}px)`;
  ctx.drawImage(tctx ? tiny : snap, 0, 0, canvasW, canvasH);
  ctx.restore();
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  project: ProjectData,
  cache: MediaElementCache,
  timelineTime: number
) {
  const { width, height } = project.aspectRatio;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  // Active video clips at timelineTime
  const activeClips = project.videoClips
    .filter((c) => timelineTime >= c.startTime && timelineTime <= c.startTime + c.duration)
    .sort((a, b) => a.startTime - b.startTime);

  for (const clip of activeClips) {
    const el =
      clip.mediaType === 'image'
        ? cache.images.get(clip.mediaId)
        : cache.videos.get(clip.mediaId);
    if (!el) continue;

    const localT = timelineTime - clip.startTime;
    const transDur = clip.transitionIn?.duration || 0.6;
    const transProgress =
      clip.transitionIn?.type && clip.transitionIn.type !== 'none'
        ? Math.min(1, localT / Math.max(0.05, transDur))
        : 1;

    drawSingleVideoClip(
      ctx,
      clip,
      el,
      width,
      height,
      localT,
      timelineTime,
      project.beatMarkers,
      transProgress
    );
  }

  // Video / Photo Overlay Track clips (rendered on top of main video track)
  const activeOverlays = (project.overlayClips || [])
    .filter((c) => timelineTime >= c.startTime && timelineTime <= c.startTime + c.duration)
    .sort((a, b) => a.startTime - b.startTime);

  for (const clip of activeOverlays) {
    const el =
      clip.mediaType === 'image'
        ? cache.images.get(clip.mediaId)
        : cache.videos.get(clip.mediaId);
    if (!el) continue;

    const localT = timelineTime - clip.startTime;
    const transDur = clip.transitionIn?.duration || 0.6;
    const transProgress =
      clip.transitionIn?.type && clip.transitionIn.type !== 'none'
        ? Math.min(1, localT / Math.max(0.05, transDur))
        : 1;

    drawSingleVideoClip(
      ctx,
      clip,
      el,
      width,
      height,
      localT,
      timelineTime,
      project.beatMarkers,
      transProgress
    );
  }

  // Image overlays (PiP / stickers)
  for (const ov of project.imageOverlays) {
    if (timelineTime >= ov.startTime && timelineTime <= ov.startTime + ov.duration) {
      const img = cache.images.get(ov.mediaId);
      if (img) drawImageOverlay(ctx, ov, img, width, height);
    }
  }

  // Blur overlays
  for (const b of project.blurOverlays || []) {
    if (timelineTime >= b.startTime && timelineTime <= b.startTime + b.duration) {
      drawBlurOverlay(ctx, b, width, height);
    }
  }

  // Text overlays
  for (const t of project.textOverlays) {
    if (timelineTime >= t.startTime && timelineTime <= t.startTime + t.duration) {
      drawTextOverlay(ctx, t, width, height, timelineTime);
    }
  }
}
