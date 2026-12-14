export interface SmoothSlowMoEntry {
  times: number[];
  bitmaps: ImageBitmap[];
}

const slowMoCache = new Map<string, SmoothSlowMoEntry>();

export function hasSmoothSlowMoCache(clipId: string): boolean {
  return slowMoCache.has(clipId);
}

export function getSmoothSlowMoPair(
  clipId: string,
  srcTime: number
): { a: ImageBitmap; b: ImageBitmap; frac: number } | null {
  const entry = slowMoCache.get(clipId);
  if (!entry || entry.bitmaps.length === 0) return null;

  const { times, bitmaps } = entry;
  if (srcTime <= times[0]) {
    return { a: bitmaps[0], b: bitmaps[0], frac: 0 };
  }
  const last = times.length - 1;
  if (srcTime >= times[last]) {
    return { a: bitmaps[last], b: bitmaps[last], frac: 0 };
  }

  // Binary search for bracketing frames
  let lo = 0;
  let hi = last;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= srcTime) lo = mid;
    else hi = mid;
  }

  const span = Math.max(0.0001, times[hi] - times[lo]);
  const frac = Math.max(0, Math.min(1, (srcTime - times[lo]) / span));
  return { a: bitmaps[lo], b: bitmaps[hi], frac };
}

export async function buildSmoothSlowMoCache(
  clipId: string,
  videoUrl: string,
  sourceStart: number,
  sourceSpan: number,
  onProgress?: (pct: number) => void
): Promise<number> {
  // Dispose previous bitmaps for this clip if any
  const prev = slowMoCache.get(clipId);
  if (prev) {
    prev.bitmaps.forEach((b) => b.close());
    slowMoCache.delete(clipId);
  }

  const video = document.createElement('video');
  video.src = videoUrl;
  video.muted = true;
  video.playsInline = true;
  video.crossOrigin = 'anonymous';

  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error('Failed to load video for smooth slow-mo'));
  });

  // Cap resolution slightly for fast memory & smooth 60fps blending
  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(video.videoWidth || 1, video.videoHeight || 1));
  const w = Math.max(2, Math.round((video.videoWidth || 640) * scale));
  const h = Math.max(2, Math.round((video.videoHeight || 360) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return 0;

  const sampleFps = 24;
  const totalSamples = Math.max(4, Math.min(220, Math.ceil(sourceSpan * sampleFps)));
  const step = sourceSpan / Math.max(1, totalSamples - 1);

  const times: number[] = [];
  const bitmaps: ImageBitmap[] = [];

  for (let i = 0; i < totalSamples; i++) {
    const t = Math.min(
      Math.max(0, video.duration - 0.02),
      Math.max(0, sourceStart + i * step)
    );
    video.currentTime = t;
    await new Promise<void>((res) => {
      video.onseeked = () => res();
      setTimeout(res, 140);
    });

    ctx.drawImage(video, 0, 0, w, h);
    const bmp = await createImageBitmap(canvas);
    times.push(t);
    bitmaps.push(bmp);
    onProgress?.(Math.round(((i + 1) / totalSamples) * 100));
  }

  slowMoCache.set(clipId, { times, bitmaps });
  return bitmaps.length;
}
