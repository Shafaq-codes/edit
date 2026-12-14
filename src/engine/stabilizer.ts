import type { StabilizationFrame } from '../types/editor';

/**
 * Estimates frame-to-frame camera motion using fast grayscale block-matching
 * on downscaled frames, then applies a Gaussian smoothing filter to compute
 * stabilizing (dx, dy) offsets in normalized [-0.15, 0.15] coordinates.
 */
export async function analyzeVideoStabilization(
  videoUrl: string,
  sourceStart: number,
  duration: number,
  onProgress?: (pct: number) => void
): Promise<StabilizationFrame[]> {
  const video = document.createElement('video');
  video.src = videoUrl;
  video.muted = true;
  video.playsInline = true;
  video.crossOrigin = 'anonymous';

  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error('Failed to load video for stabilization'));
  });

  const w = 96;
  const h = 54;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  const sampleFps = 12;
  const totalSamples = Math.max(2, Math.min(240, Math.floor(duration * sampleFps)));
  const step = duration / totalSamples;

  const rawDx: number[] = [0];
  const rawDy: number[] = [0];
  const times: number[] = [];

  let prevGray: Uint8Array | null = null;
  let cumX = 0;
  let cumY = 0;

  for (let i = 0; i < totalSamples; i++) {
    const t = Math.min(video.duration - 0.05, Math.max(0, sourceStart + i * step));
    times.push(t);
    video.currentTime = t;
    await new Promise<void>((res) => {
      video.onseeked = () => res();
      setTimeout(res, 120);
    });

    ctx.drawImage(video, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h).data;
    const gray = new Uint8Array(w * h);
    for (let p = 0; p < w * h; p++) {
      gray[p] = (img[p * 4] * 77 + img[p * 4 + 1] * 150 + img[p * 4 + 2] * 29) >> 8;
    }

    if (prevGray) {
      // Search window [-8, +8] pixels on center region
      const search = 8;
      let bestDx = 0;
      let bestDy = 0;
      let bestSad = Infinity;

      for (let dy = -search; dy <= search; dy++) {
        for (let dx = -search; dx <= search; dx++) {
          let sad = 0;
          for (let y = search; y < h - search; y += 2) {
            for (let x = search; x < w - search; x += 2) {
              const a = prevGray[y * w + x];
              const b = gray[(y + dy) * w + (x + dx)];
              sad += Math.abs(a - b);
            }
          }
          if (sad < bestSad) {
            bestSad = sad;
            bestDx = dx;
            bestDy = dy;
          }
        }
      }

      cumX += bestDx / w;
      cumY += bestDy / h;
      rawDx.push(cumX);
      rawDy.push(cumY);
    }

    prevGray = gray;
    onProgress?.(Math.round(((i + 1) / totalSamples) * 100));
  }

  // Smooth trajectory with moving window
  const radius = 6;
  const frames: StabilizationFrame[] = [];
  for (let i = 0; i < times.length; i++) {
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    for (let k = Math.max(0, i - radius); k <= Math.min(times.length - 1, i + radius); k++) {
      sumX += rawDx[k];
      sumY += rawDy[k];
      count++;
    }
    const smoothX = sumX / count;
    const smoothY = sumY / count;
    // Correction is difference between smooth path and raw shaky path
    const corrX = Math.max(-0.08, Math.min(0.08, smoothX - rawDx[i]));
    const corrY = Math.max(-0.08, Math.min(0.08, smoothY - rawDy[i]));
    frames.push({
      t: times[i],
      dx: corrX,
      dy: corrY,
    });
  }

  return frames;
}
