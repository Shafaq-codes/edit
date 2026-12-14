import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { Mp3Encoder } from '@breezystack/lamejs';
import type { AudioClip, ProjectData, VideoClip } from '../types/editor';
import { computeSourceTime, renderFrame, type MediaElementCache } from './compositor';

export type ExportResolution = '720p' | '1080p' | '4k' | 'project';
export type ExportQuality = 'medium' | 'high' | 'ultra';

export interface VideoExportOptions {
  resolution: ExportResolution;
  fps: 30 | 60;
  quality: ExportQuality;
  onProgress: (pct: number, stage: string) => void;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function exportFrameAsPhoto(
  project: ProjectData,
  cache: MediaElementCache,
  playhead: number,
  format: 'png' | 'jpeg' = 'png'
): Promise<void> {
  const { width, height } = project.aspectRatio;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  // Ensure video elements are seeked to exact frame
  await syncVideosToTime(project, cache, playhead);
  renderFrame(ctx, project, cache, playhead);

  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode frame'))),
      mime,
      0.96
    );
  });
  const safeName = project.name.replace(/[^a-z0-9_-]/gi, '_');
  triggerDownload(blob, `${safeName}_frame_${playhead.toFixed(2)}s.${format}`);
}

async function renderOfflineAudioMix(
  project: ProjectData,
  mediaBlobs: Record<string, Blob>,
  totalDuration: number,
  sampleRate = 44100
): Promise<AudioBuffer | null> {
  if (project.masterMuted || totalDuration <= 0) return null;

  const length = Math.max(1, Math.ceil(totalDuration * sampleRate));
  const offline = new OfflineAudioContext(2, length, sampleRate);
  const decodedCache = new Map<string, AudioBuffer>();

  const decode = async (mediaId: string): Promise<AudioBuffer | null> => {
    if (decodedCache.has(mediaId)) return decodedCache.get(mediaId)!;
    const blob = mediaBlobs[mediaId];
    if (!blob) return null;
    try {
      const arr = await blob.arrayBuffer();
      const buf = await offline.decodeAudioData(arr);
      decodedCache.set(mediaId, buf);
      return buf;
    } catch {
      return null;
    }
  };

  let hasAnyAudio = false;

  const addClip = async (clip: VideoClip | AudioClip, isFreeze = false) => {
    if (isFreeze || clip.muted || clip.volume <= 0) return;
    const buf = await decode(clip.mediaId);
    if (!buf) return;

    const src = offline.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = Math.max(0.25, Math.min(4, clip.speed));

    const gain = offline.createGain();
    const targetVol = Math.max(0, Math.min(2, clip.volume / 100));
    const startAt = Math.max(0, clip.startTime);
    const endAt = startAt + clip.duration;

    gain.gain.setValueAtTime(targetVol, startAt);
    if (clip.fadeIn > 0) {
      gain.gain.setValueAtTime(0.001, startAt);
      gain.gain.linearRampToValueAtTime(targetVol, Math.min(endAt, startAt + clip.fadeIn));
    }
    if (clip.fadeOut > 0 && clip.duration > clip.fadeOut) {
      gain.gain.setValueAtTime(targetVol, endAt - clip.fadeOut);
      gain.gain.linearRampToValueAtTime(0.001, endAt);
    }

    let lastNode: AudioNode = src;
    if (clip.noiseReduction) {
      const hp = offline.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 110;
      const lp = offline.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 6800;
      lastNode.connect(hp);
      hp.connect(lp);
      lastNode = lp;
    }

    lastNode.connect(gain);
    gain.connect(offline.destination);

    const playDur = Math.min(clip.duration * clip.speed, buf.duration - clip.sourceStart);
    if (playDur > 0 && clip.sourceStart < buf.duration) {
      src.start(startAt, Math.max(0, clip.sourceStart), playDur);
      hasAnyAudio = true;
    }
  };

  for (const v of project.videoClips) {
    if (v.mediaType === 'video') {
      await addClip(v, v.freezeFrame);
    }
  }
  for (const ov of project.overlayClips || []) {
    if (ov.mediaType === 'video') {
      await addClip(ov, ov.freezeFrame);
    }
  }
  for (const a of project.audioClips) {
    await addClip(a, false);
  }

  if (!hasAnyAudio) return null;
  return await offline.startRendering();
}

export async function exportAudioOnlyMp3(
  project: ProjectData,
  mediaBlobs: Record<string, Blob>,
  totalDuration: number,
  onProgress?: (pct: number) => void
): Promise<void> {
  onProgress?.(15);
  const audioBuffer = await renderOfflineAudioMix(project, mediaBlobs, totalDuration, 44100);
  if (!audioBuffer) {
    throw new Error('No unmuted audio found in the timeline to export.');
  }
  onProgress?.(45);

  const channels = Math.min(2, audioBuffer.numberOfChannels);
  const left = audioBuffer.getChannelData(0);
  const right = channels > 1 ? audioBuffer.getChannelData(1) : left;

  const toInt16 = (f32: Float32Array) => {
    const out = new Int16Array(f32.length);
    for (let i = 0; i < f32.length; i++) {
      const s = Math.max(-1, Math.min(1, f32[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  };

  const left16 = toInt16(left);
  const right16 = toInt16(right);
  const encoder = new Mp3Encoder(2, audioBuffer.sampleRate, 192);
  const mp3Chunks: BlobPart[] = [];
  const blockSize = 1152;

  for (let i = 0; i < left16.length; i += blockSize) {
    const lChunk = left16.subarray(i, i + blockSize);
    const rChunk = right16.subarray(i, i + blockSize);
    const mp3buf = encoder.encodeBuffer(lChunk, rChunk);
    if (mp3buf.length > 0) {
      mp3Chunks.push(new Uint8Array(mp3buf));
    }
    if (i % (blockSize * 40) === 0) {
      onProgress?.(45 + Math.round((i / left16.length) * 50));
    }
  }
  const endBuf = encoder.flush();
  if (endBuf.length > 0) {
    mp3Chunks.push(new Uint8Array(endBuf));
  }

  onProgress?.(100);
  const blob = new Blob(mp3Chunks, { type: 'audio/mp3' });
  const safeName = project.name.replace(/[^a-z0-9_-]/gi, '_');
  triggerDownload(blob, `${safeName}_audio.mp3`);
}

async function syncVideosToTime(
  project: ProjectData,
  cache: MediaElementCache,
  timelineTime: number
): Promise<void> {
  const active = [...project.videoClips, ...(project.overlayClips || [])].filter(
    (c) =>
      c.mediaType === 'video' &&
      timelineTime >= c.startTime &&
      timelineTime <= c.startTime + c.duration
  );

  await Promise.all(
    active.map(async (clip) => {
      const video = cache.videos.get(clip.mediaId);
      if (!video) return;
      const targetSrcT = computeSourceTime(clip, timelineTime - clip.startTime);
      if (Math.abs(video.currentTime - targetSrcT) < 0.015) return;
      video.currentTime = targetSrcT;
      await new Promise<void>((res) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          res();
        };
        video.addEventListener('seeked', onSeeked);
        setTimeout(() => {
          video.removeEventListener('seeked', onSeeked);
          res();
        }, 120);
      });
    })
  );
}

function getTargetDimensions(
  project: ProjectData,
  resolution: ExportResolution
): { width: number; height: number } {
  const baseW = project.aspectRatio.width;
  const baseH = project.aspectRatio.height;
  if (resolution === 'project') {
    return {
      width: baseW % 2 === 0 ? baseW : baseW + 1,
      height: baseH % 2 === 0 ? baseH : baseH + 1,
    };
  }
  const targetShort = resolution === '720p' ? 720 : resolution === '1080p' ? 1080 : 2160;
  const scale = targetShort / Math.min(baseW, baseH);
  let w = Math.round(baseW * scale);
  let h = Math.round(baseH * scale);
  if (w % 2 !== 0) w += 1;
  if (h % 2 !== 0) h += 1;
  return { width: w, height: h };
}

export async function exportVideoProject(
  project: ProjectData,
  cache: MediaElementCache,
  mediaBlobs: Record<string, Blob>,
  totalDuration: number,
  options: VideoExportOptions
): Promise<void> {
  if (totalDuration <= 0) {
    throw new Error('Timeline is empty. Add clips before exporting.');
  }

  const { resolution, fps, quality, onProgress } = options;
  const { width, height } = getTargetDimensions(project, resolution);

  const bitrateMap: Record<ExportQuality, number> = {
    medium: 4_000_000,
    high: 10_000_000,
    ultra: 22_000_000,
  };
  const bitrate = bitrateMap[quality];

  const hasWebCodecs = typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
  if (!hasWebCodecs) {
    throw new Error(
      'WebCodecs API is not supported in this browser. Please use Chrome, Edge, or a recent Safari/Firefox.'
    );
  }

  onProgress(5, 'Mixing audio tracks...');
  const audioBuffer = await renderOfflineAudioMix(project, mediaBlobs, totalDuration, 48000);

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: {
      codec: 'avc',
      width,
      height,
    },
    audio: audioBuffer
      ? {
          codec: 'aac',
          numberOfChannels: 2,
          sampleRate: 48000,
        }
      : undefined,
    fastStart: 'in-memory',
  });

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => console.error('VideoEncoder error:', e),
  });

  videoEncoder.configure({
    codec: 'avc1.640028', // H.264 High Profile
    width,
    height,
    bitrate,
    framerate: fps,
  });

  let audioEncoder: AudioEncoder | null = null;
  if (audioBuffer && typeof AudioEncoder !== 'undefined') {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => console.error('AudioEncoder error:', e),
    });
    audioEncoder.configure({
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate: 48000,
      bitrate: 192_000,
    });
  }

  // Create scaled render project copy so compositor draws directly at export resolution
  const renderProject: ProjectData = {
    ...project,
    aspectRatio: {
      ...project.aspectRatio,
      width,
      height,
    },
  };

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  const totalFrames = Math.ceil(totalDuration * fps);
  const frameDurationUs = Math.round(1_000_000 / fps);

  onProgress(10, `Rendering ${totalFrames} video frames...`);
  for (let f = 0; f < totalFrames; f++) {
    const t = f / fps;
    await syncVideosToTime(renderProject, cache, t);
    renderFrame(ctx, renderProject, cache, t);

    const frame = new VideoFrame(canvas, {
      timestamp: f * frameDurationUs,
      duration: frameDurationUs,
    });
    videoEncoder.encode(frame, { keyFrame: f % (fps * 2) === 0 });
    frame.close();

    if (videoEncoder.encodeQueueSize > 8) {
      await videoEncoder.flush();
    }

    if (f % 5 === 0 || f === totalFrames - 1) {
      onProgress(10 + Math.round((f / totalFrames) * 75), `Encoding frame ${f + 1}/${totalFrames}`);
    }
  }

  await videoEncoder.flush();
  videoEncoder.close();

  // Encode audio chunks
  if (audioEncoder && audioBuffer) {
    onProgress(88, 'Encoding AAC audio...');
    const sr = audioBuffer.sampleRate;
    const ch0 = audioBuffer.getChannelData(0);
    const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : ch0;
    const chunkSamples = 1024;

    for (let offset = 0; offset < ch0.length; offset += chunkSamples) {
      const len = Math.min(chunkSamples, ch0.length - offset);
      const planar = new Float32Array(len * 2);
      planar.set(ch0.subarray(offset, offset + len), 0);
      planar.set(ch1.subarray(offset, offset + len), len);

      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate: sr,
        numberOfFrames: len,
        numberOfChannels: 2,
        timestamp: Math.round((offset / sr) * 1_000_000),
        data: planar,
      });
      audioEncoder.encode(audioData);
      audioData.close();
    }
    await audioEncoder.flush();
    audioEncoder.close();
  }

  onProgress(97, 'Finalizing MP4...');
  muxer.finalize();
  const { buffer } = muxer.target;
  const mp4Blob = new Blob([buffer], { type: 'video/mp4' });
  const safeName = project.name.replace(/[^a-z0-9_-]/gi, '_');
  triggerDownload(mp4Blob, `${safeName}_${resolution}.mp4`);
  onProgress(100, 'Export complete!');
}
