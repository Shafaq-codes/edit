import type { MediaAsset, MediaType } from '../types/editor';

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) seconds = 0;
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export async function extractWaveformPeaks(
  blob: Blob,
  samples = 120
): Promise<number[]> {
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(channelData.length / samples));
    const peaks: number[] = [];
    for (let i = 0; i < samples; i++) {
      const start = i * blockSize;
      let max = 0;
      for (let j = 0; j < blockSize && start + j < channelData.length; j += 4) {
        const val = Math.abs(channelData[start + j]);
        if (val > max) max = val;
      }
      peaks.push(Math.min(1, max));
    }
    await ctx.close();
    return peaks;
  } catch {
    return Array.from({ length: samples }, () => 0.15);
  }
}

export async function probeMediaFile(
  file: Blob,
  name: string,
  forcedType?: MediaType
): Promise<{ asset: MediaAsset; url: string }> {
  const mime = file.type || 'application/octet-stream';
  let type: MediaType = forcedType || 'video';
  if (!forcedType) {
    if (mime.startsWith('audio/')) type = 'audio';
    else if (mime.startsWith('image/')) type = 'image';
    else type = 'video';
  }

  const url = URL.createObjectURL(file);
  const id = uid('media');

  if (type === 'image') {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = 160;
    thumbCanvas.height = 90;
    const tctx = thumbCanvas.getContext('2d');
    if (tctx) {
      tctx.drawImage(img, 0, 0, 160, 90);
    }
    return {
      url,
      asset: {
        id,
        name,
        type: 'image',
        mimeType: mime,
        size: file.size,
        duration: 5,
        width: img.naturalWidth,
        height: img.naturalHeight,
        thumbnailUrl: thumbCanvas.toDataURL('image/jpeg', 0.7),
      },
    };
  }

  if (type === 'audio') {
    const audio = await new Promise<HTMLAudioElement>((resolve, reject) => {
      const a = new Audio();
      a.preload = 'metadata';
      a.onloadedmetadata = () => resolve(a);
      a.onerror = reject;
      a.src = url;
    });
    const waveform = await extractWaveformPeaks(file, 140);
    return {
      url,
      asset: {
        id,
        name,
        type: 'audio',
        mimeType: mime,
        size: file.size,
        duration: isFinite(audio.duration) ? audio.duration : 10,
        waveform,
      },
    };
  }

  // Video
  const video = await new Promise<HTMLVideoElement>((resolve, reject) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.onloadeddata = () => resolve(v);
    v.onerror = reject;
    v.src = url;
  });

  // Seek slightly to grab a representative thumbnail
  try {
    video.currentTime = Math.min(0.5, video.duration / 4);
    await new Promise<void>((res) => {
      video.onseeked = () => res();
      setTimeout(res, 400);
    });
  } catch {
    // ignore seek error
  }

  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = 160;
  thumbCanvas.height = 90;
  const tctx = thumbCanvas.getContext('2d');
  if (tctx) {
    tctx.drawImage(video, 0, 0, 160, 90);
  }

  const waveform = await extractWaveformPeaks(file, 120);

  return {
    url,
    asset: {
      id,
      name,
      type: 'video',
      mimeType: mime,
      size: file.size,
      duration: isFinite(video.duration) ? video.duration : 5,
      width: video.videoWidth,
      height: video.videoHeight,
      waveform,
      thumbnailUrl: thumbCanvas.toDataURL('image/jpeg', 0.7),
    },
  };
}
