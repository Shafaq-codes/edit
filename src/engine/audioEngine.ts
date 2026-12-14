import type { AudioClip, ProjectData, VideoClip } from '../types/editor';

interface ActiveNode {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class TimelineAudioEngine {
  private ctx: AudioContext | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private activeNodes: ActiveNode[] = [];
  private masterGain: GainNode | null = null;

  private ensureCtx(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public async getBuffer(mediaId: string, blob: Blob): Promise<AudioBuffer | null> {
    if (this.bufferCache.has(mediaId)) {
      return this.bufferCache.get(mediaId)!;
    }
    try {
      const ctx = this.ensureCtx();
      const arr = await blob.arrayBuffer();
      const buf = await ctx.decodeAudioData(arr);
      this.bufferCache.set(mediaId, buf);
      return buf;
    } catch {
      return null;
    }
  }

  public stopAll(): void {
    for (const node of this.activeNodes) {
      try {
        node.source.stop();
        node.source.disconnect();
        node.gain.disconnect();
      } catch {
        // ignore already stopped
      }
    }
    this.activeNodes = [];
  }

  public setMasterMute(muted: boolean): void {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(muted ? 0 : 1, this.ctx.currentTime);
    }
  }

  public async startPlayback(
    project: ProjectData,
    mediaBlobs: Record<string, Blob>,
    playhead: number
  ): Promise<void> {
    this.stopAll();
    const ctx = this.ensureCtx();
    if (this.masterGain) {
      this.masterGain.gain.setValueAtTime(project.masterMuted ? 0 : 1, ctx.currentTime);
    }

    const scheduleClip = async (
      clip: VideoClip | AudioClip,
      isFreeze = false
    ) => {
      if (isFreeze || clip.muted || clip.volume <= 0) return;
      const clipEnd = clip.startTime + clip.duration;
      if (clipEnd <= playhead) return;

      const blob = mediaBlobs[clip.mediaId];
      if (!blob) return;
      const buffer = await this.getBuffer(clip.mediaId, blob);
      if (!buffer) return;

      const now = ctx.currentTime;
      const delay = Math.max(0, clip.startTime - playhead);
      const passed = Math.max(0, playhead - clip.startTime);
      const offset = clip.sourceStart + passed * clip.speed;
      const remaining = clip.duration - passed;
      if (offset >= buffer.duration || remaining <= 0) return;

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = Math.max(0.25, Math.min(4, clip.speed));

      const gain = ctx.createGain();
      const targetVol = Math.max(0, Math.min(2, clip.volume / 100));

      // Fade in & fade out automation
      const startAt = now + delay;
      const endAt = startAt + remaining;
      gain.gain.setValueAtTime(targetVol, startAt);

      if (clip.fadeIn > 0 && passed < clip.fadeIn) {
        const fadeRem = clip.fadeIn - passed;
        gain.gain.setValueAtTime(0.001, startAt);
        gain.gain.linearRampToValueAtTime(targetVol, startAt + fadeRem);
      }

      if (clip.fadeOut > 0 && remaining > clip.fadeOut) {
        gain.gain.setValueAtTime(targetVol, endAt - clip.fadeOut);
        gain.gain.linearRampToValueAtTime(0.001, endAt);
      }

      let lastNode: AudioNode = source;
      if (clip.noiseReduction) {
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 110;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 6800;
        lastNode.connect(hp);
        hp.connect(lp);
        lastNode = lp;
      }

      lastNode.connect(gain);
      gain.connect(this.masterGain!);

      const playDur = Math.min(remaining * clip.speed, buffer.duration - offset);
      if (playDur > 0) {
        source.start(startAt, offset, playDur);
        this.activeNodes.push({ source, gain });
      }
    };

    const promises: Promise<void>[] = [];
    for (const v of project.videoClips) {
      if (v.mediaType === 'video') {
        promises.push(scheduleClip(v, v.freezeFrame));
      }
    }
    for (const ov of project.overlayClips || []) {
      if (ov.mediaType === 'video') {
        promises.push(scheduleClip(ov, ov.freezeFrame));
      }
    }
    for (const a of project.audioClips) {
      promises.push(scheduleClip(a, false));
    }
    await Promise.all(promises);
  }
}

export const sharedAudioEngine = new TimelineAudioEngine();
