import type { BeatMarker } from '../types/editor';
import { uid } from '../utils/mediaUtils';

/**
 * Analyzes an audio/video Blob using OfflineAudioContext + low-pass energy onset detection
 * to accurately detect music beats and return timeline BeatMarkers.
 */
export async function detectBeatsFromBlob(
  blob: Blob,
  clipStartTime = 0,
  sourceStart = 0,
  clipDuration?: number,
  sensitivity = 1.35 // lower = more beats, higher = only strong beats
): Promise<BeatMarker[]> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const tempCtx = new AudioCtx();
  const decoded = await tempCtx.decodeAudioData(arrayBuffer);
  await tempCtx.close();

  // Render through a 150Hz low-pass filter to isolate kick/bass transients
  const offline = new OfflineAudioContext(
    1,
    decoded.length,
    decoded.sampleRate
  );
  const src = offline.createBufferSource();
  src.buffer = decoded;

  const lowpass = offline.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 150;

  src.connect(lowpass);
  lowpass.connect(offline.destination);
  src.start(0);

  const filtered = await offline.startRendering();
  const data = filtered.getChannelData(0);
  const sr = filtered.sampleRate;

  // Compute RMS energy in ~23ms windows (1024 samples @ 44.1kHz)
  const hop = Math.max(256, Math.floor(sr * 0.023));
  const energies: number[] = [];
  for (let i = 0; i < data.length; i += hop) {
    let sum = 0;
    const end = Math.min(data.length, i + hop);
    for (let j = i; j < end; j++) {
      sum += data[j] * data[j];
    }
    energies.push(Math.sqrt(sum / (end - i)));
  }

  // Local average over ~1 second (~43 windows)
  const historySize = 43;
  const minBeatGapSec = 0.24; // max ~250 BPM
  let lastBeatTime = -999;
  const markers: BeatMarker[] = [];

  const maxClipEnd = clipDuration !== undefined ? sourceStart + clipDuration : decoded.duration;

  for (let i = 1; i < energies.length; i++) {
    const startIdx = Math.max(0, i - Math.floor(historySize / 2));
    const endIdx = Math.min(energies.length, i + Math.floor(historySize / 2));
    let localSum = 0;
    for (let k = startIdx; k < endIdx; k++) {
      localSum += energies[k];
    }
    const localAvg = localSum / (endIdx - startIdx);
    const timeSec = (i * hop) / sr;

    if (timeSec < sourceStart || timeSec > maxClipEnd) continue;

    // Peak detection: current energy exceeds local average * sensitivity and is a local maximum
    const prev = energies[i - 1] ?? 0;
    const next = energies[i + 1] ?? 0;
    if (
      energies[i] > localAvg * sensitivity &&
      energies[i] > 0.03 &&
      energies[i] >= prev &&
      energies[i] >= next &&
      timeSec - lastBeatTime >= minBeatGapSec
    ) {
      lastBeatTime = timeSec;
      const timelineTime = clipStartTime + (timeSec - sourceStart);
      const strength = Math.min(1, (energies[i] - localAvg) / (localAvg + 0.01));
      markers.push({
        id: uid('beat'),
        time: Number(timelineTime.toFixed(3)),
        strength: Number(strength.toFixed(2)),
      });
    }
  }

  return markers;
}
