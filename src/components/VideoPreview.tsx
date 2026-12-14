import React, { useEffect, useRef } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Camera,
  Undo2,
  Redo2,
  Ratio,
  Minus,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { ASPECT_RATIO_PRESETS } from '../types/editor';
import {
  computeSourceTime,
  preloadSegmenterIfNeeded,
  renderFrame,
  sampleSpeedCurve,
  type MediaElementCache,
} from '../engine/compositor';
import { hasSmoothSlowMoCache } from '../engine/slowMoCache';
import { sharedAudioEngine } from '../engine/audioEngine';
import { formatTime } from '../utils/mediaUtils';

interface VideoPreviewProps {
  cacheRef: React.MutableRefObject<MediaElementCache>;
  onExportFrame: () => void;
}

export const VideoPreview: React.FC<VideoPreviewProps> = ({
  cacheRef,
  onExportFrame,
}) => {
  const project = useEditorStore((s) => s.project);
  const mediaUrls = useEditorStore((s) => s.mediaUrls);
  const mediaBlobs = useEditorStore((s) => s.mediaBlobs);
  const playhead = useEditorStore((s) => s.playhead);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const setPlayhead = useEditorStore((s) => s.setPlayhead);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const setSelection = useEditorStore((s) => s.setSelection);
  const selection = useEditorStore((s) => s.selection);
  const updateBlurOverlay = useEditorStore((s) => s.updateBlurOverlay);
  const updateTextOverlay = useEditorStore((s) => s.updateTextOverlay);
  const updateImageOverlay = useEditorStore((s) => s.updateImageOverlay);
  const toggleMasterMute = useEditorStore((s) => s.toggleMasterMute);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const getTotalDuration = useEditorStore((s) => s.getTotalDuration);
  const past = useEditorStore((s) => s.past);
  const future = useEditorStore((s) => s.future);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);

  // Build / sync HTMLVideoElement & HTMLImageElement cache
  useEffect(() => {
    if (!project) return;
    const cache = cacheRef.current;

    for (const asset of project.mediaAssets) {
      const url = mediaUrls[asset.id];
      if (!url) continue;

      if (asset.type === 'video' && !cache.videos.has(asset.id)) {
        const v = document.createElement('video');
        v.src = url;
        v.muted = true; // Web Audio handles all audio playback accurately
        v.playsInline = true;
        v.preload = 'auto';
        v.crossOrigin = 'anonymous';
        cache.videos.set(asset.id, v);
      } else if (asset.type === 'image' && !cache.images.has(asset.id)) {
        const img = new Image();
        img.src = url;
        img.crossOrigin = 'anonymous';
        cache.images.set(asset.id, img);
      }
    }

    preloadSegmenterIfNeeded([...project.videoClips, ...(project.overlayClips || [])]);
  }, [project, mediaUrls, cacheRef]);

  // Render current frame whenever playhead or project changes
  useEffect(() => {
    if (!project || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;

    const activeVideoClips = [...project.videoClips, ...(project.overlayClips || [])].filter(
      (c) =>
        c.mediaType === 'video' &&
        playhead >= c.startTime &&
        playhead <= c.startTime + c.duration
    );

    // Sync video elements to exact source time
    for (const clip of activeVideoClips) {
      const v = cacheRef.current.videos.get(clip.mediaId);
      if (!v || v.readyState < 1) continue;
      if (isPlaying && clip.smoothSlowMo && hasSmoothSlowMoCache(clip.id)) {
        if (!v.paused) v.pause();
        continue;
      }

      const localT = playhead - clip.startTime;
      const targetT = computeSourceTime(clip, localT);
      const diff = Math.abs(v.currentTime - targetT);
      const needsSeek = !isPlaying || clip.reverse || clip.freezeFrame || diff > 0.3;

      if (needsSeek && diff > 0.02) {
        v.currentTime = targetT;
      }
      if (isPlaying && !clip.freezeFrame && !clip.reverse) {
        const u = Math.max(0, Math.min(1, localT / Math.max(0.01, clip.duration)));
        const liveSpeed =
          clip.speedCurve.length >= 2
            ? sampleSpeedCurve(clip.speedCurve, u)
            : clip.speed;
        v.playbackRate = Math.max(0.1, Math.min(4, liveSpeed));
        if (v.paused) {
          void v.play().catch(() => { });
        }
      } else if (!v.paused) {
        v.pause();
      }
    }

    // Pause inactive videos
    for (const [mId, v] of cacheRef.current.videos.entries()) {
      const isUsedNow = activeVideoClips.some((c) => c.mediaId === mId);
      if (!isUsedNow && !v.paused) {
        v.pause();
      }
    }

    renderFrame(ctx, project, cacheRef.current, playhead);
  }, [project, playhead, isPlaying, cacheRef]);

  // Playback loop & Web Audio sync
  useEffect(() => {
    if (!isPlaying || !project) {
      sharedAudioEngine.stopAll();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    const totalDur = getTotalDuration();
    void sharedAudioEngine.startPlayback(project, mediaBlobs, useEditorStore.getState().playhead);
    lastTickRef.current = performance.now();

    const tick = (now: number) => {
      const dt = (now - lastTickRef.current) / 1000;
      lastTickRef.current = now;
      const current = useEditorStore.getState().playhead;
      const next = current + dt;
      if (totalDur > 0 && next >= totalDur) {
        setPlayhead(0);
        setIsPlaying(false);
        return;
      }
      setPlayhead(next);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      sharedAudioEngine.stopAll();
    };
  }, [isPlaying, project?.id]);

  // Update master mute immediately during playback
  useEffect(() => {
    if (project) {
      sharedAudioEngine.setMasterMute(project.masterMuted);
    }
  }, [project?.masterMuted]);

  if (!project) return null;
  const totalDuration = getTotalDuration();
  const { width, height } = project.aspectRatio;

  return (
    <div className="flex-1 flex flex-col bg-white min-h-0">
      {/* Canvas Container */}
      <div className="flex-1 flex items-center justify-center p-0 min-h-0 overflow-hidden">
        <div
          className="relative bg-black shadow-xl flex items-center justify-center h-full"
          style={{
            aspectRatio: `${width} / ${height}`,
            maxHeight: '100%',
            maxWidth: '100%',
          }}
        >
          <canvas
            ref={canvasRef}
            width={width}
            height={height}
            onPointerDown={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const pctX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
              const pctY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;

              const startDragOverlay = (
                kind: 'blur' | 'text' | 'image',
                id: string,
                origX: number,
                origY: number
              ) => {
                setSelection({ kind, id });
                const startClientX = e.clientX;
                const startClientY = e.clientY;
                const onMove = (ev: PointerEvent) => {
                  const dxPct = ((ev.clientX - startClientX) / Math.max(1, rect.width)) * 100;
                  const dyPct = ((ev.clientY - startClientY) / Math.max(1, rect.height)) * 100;
                  const nx = Math.max(0, Math.min(100, Math.round(origX + dxPct)));
                  const ny = Math.max(0, Math.min(100, Math.round(origY + dyPct)));
                  if (kind === 'blur') updateBlurOverlay(id, { x: nx, y: ny }, false);
                  if (kind === 'text') updateTextOverlay(id, { x: nx, y: ny }, false);
                  if (kind === 'image') updateImageOverlay(id, { x: nx, y: ny }, false);
                };
                const onUp = () => {
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                };
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
              };

              // Check text overlays near pointer first
              const hitText = [...project.textOverlays]
                .reverse()
                .find(
                  (t) =>
                    playhead >= t.startTime &&
                    playhead <= t.startTime + t.duration &&
                    Math.abs(pctX - t.x) < 22 &&
                    Math.abs(pctY - t.y) < 12
                );
              if (hitText) {
                startDragOverlay('text', hitText.id, hitText.x, hitText.y);
                return;
              }

              // Check blur overlays near pointer
              const hitBlur = [...(project.blurOverlays || [])]
                .reverse()
                .find(
                  (b) =>
                    playhead >= b.startTime &&
                    playhead <= b.startTime + b.duration &&
                    Math.abs(pctX - b.x) < Math.max(10, b.width / 2) &&
                    Math.abs(pctY - b.y) < Math.max(10, b.height / 2)
                );
              if (hitBlur) {
                startDragOverlay('blur', hitBlur.id, hitBlur.x, hitBlur.y);
                return;
              }

              // Check image/PiP overlays near pointer
              const hitImg = [...project.imageOverlays]
                .reverse()
                .find(
                  (o) =>
                    playhead >= o.startTime &&
                    playhead <= o.startTime + o.duration &&
                    Math.abs(pctX - o.x) < Math.max(12, o.width / 2) &&
                    Math.abs(pctY - o.y) < Math.max(12, o.width / 2)
                );
              if (hitImg) {
                startDragOverlay('image', hitImg.id, hitImg.x, hitImg.y);
                return;
              }

              // Check overlay video clips at playhead
              const activeOverlay = (project.overlayClips || []).find(
                (c) => playhead >= c.startTime && playhead <= c.startTime + c.duration
              );
              if (activeOverlay) {
                setSelection({ kind: 'overlay', id: activeOverlay.id });
                return;
              }

              // Otherwise select the active video clip at playhead
              const activeClip = project.videoClips.find(
                (c) => playhead >= c.startTime && playhead <= c.startTime + c.duration
              );
              if (activeClip) {
                setSelection({ kind: 'video', id: activeClip.id });
              }
            }}
            className="w-full h-full object-contain block cursor-pointer touch-none"
          />

          {/* Selection outline for active Blur Overlay */}
          {selection?.kind === 'blur' &&
            (() => {
              const b = (project.blurOverlays || []).find((x) => x.id === selection.id);
              if (!b || playhead < b.startTime || playhead > b.startTime + b.duration) return null;
              return (
                <div
                  style={{
                    left: `${b.x}%`,
                    top: `${b.y}%`,
                    width: `${b.width}%`,
                    height: `${b.height}%`,
                    transform: `translate(-50%, -50%) rotate(${b.rotation}deg)`,
                  }}
                  className="absolute border-2 border-dashed border-purple-400 pointer-events-none"
                />
              );
            })()}
          {project.videoClips.length === 0 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 pointer-events-none">
              <p className="text-sm font-medium text-slate-400">Preview Canvas ({width}×{height})</p>
              <p className="text-xs text-slate-500 mt-1">
                Import a video or image from the left panel to begin editing
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Frame Ratio & Live Width/Height Bar */}
      <div className="h-9 border-t border-slate-800 bg-[#0D131F] px-2 md:px-4 flex items-center justify-between gap-2 md:gap-3 shrink-0 text-xs overflow-x-auto">
        <div className="flex items-center gap-2">
          <Ratio className="w-3.5 h-3.5 text-indigo-400" />
          <select
            value={project.aspectRatio.id}
            onChange={(e) => {
              const found = ASPECT_RATIO_PRESETS.find((p) => p.id === e.target.value);
              if (found) setAspectRatio(found);
            }}
            className="bg-slate-900 border border-slate-700 rounded px-2 py-0.5 text-xs text-slate-200 focus:outline-none cursor-pointer"
          >
            {ASPECT_RATIO_PRESETS.map((p) => (
              <option key={p.id} value={p.id} className="bg-slate-900">
                {p.label}
              </option>
            ))}
            {project.aspectRatio.id === 'custom' && (
              <option value="custom" className="bg-slate-900">
                Custom ({width}×{height})
              </option>
            )}
          </select>
        </div>

        <div className="hidden sm:flex items-center gap-3">
          {/* Live Width +/- */}
          <div className="flex items-center gap-1">
            <span className="text-slate-400 text-[11px]">W</span>
            <button
              type="button"
              onClick={() => {
                const nw = Math.max(240, width - 20);
                setAspectRatio({ id: 'custom', label: `Custom (${nw}×${height})`, width: nw, height });
              }}
              className="w-5 h-5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
              title="Decrease frame width"
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="font-mono text-white text-[11px] w-10 text-center">{width}</span>
            <button
              type="button"
              onClick={() => {
                const nw = Math.min(3840, width + 20);
                setAspectRatio({ id: 'custom', label: `Custom (${nw}×${height})`, width: nw, height });
              }}
              className="w-5 h-5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
              title="Increase frame width"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          {/* Live Height +/- */}
          <div className="flex items-center gap-1">
            <span className="text-slate-400 text-[11px]">H</span>
            <button
              type="button"
              onClick={() => {
                const nh = Math.max(240, height - 20);
                setAspectRatio({ id: 'custom', label: `Custom (${width}×${nh})`, width, height: nh });
              }}
              className="w-5 h-5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
              title="Decrease frame height"
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="font-mono text-white text-[11px] w-10 text-center">{height}</span>
            <button
              type="button"
              onClick={() => {
                const nh = Math.min(3840, height + 20);
                setAspectRatio({ id: 'custom', label: `Custom (${width}×${nh})`, width, height: nh });
              }}
              className="w-5 h-5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
              title="Increase frame height"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              const firstClip =
                project.videoClips.find((c) => playhead >= c.startTime && playhead <= c.startTime + c.duration) ||
                project.videoClips[0];
              const asset = firstClip
                ? project.mediaAssets.find((a) => a.id === firstClip.mediaId)
                : undefined;
              if (asset?.width && asset?.height) {
                const origW = asset.width % 2 === 0 ? asset.width : asset.width + 1;
                const origH = asset.height % 2 === 0 ? asset.height : asset.height + 1;
                const matchedPreset = ASPECT_RATIO_PRESETS.find(
                  (p) => Math.abs(p.width / p.height - origW / origH) < 0.02
                );
                if (matchedPreset) {
                  setAspectRatio(matchedPreset);
                } else {
                  setAspectRatio({
                    id: 'custom',
                    label: `Original (${origW}×${origH})`,
                    width: origW,
                    height: origH,
                  });
                }
              } else {
                setAspectRatio(ASPECT_RATIO_PRESETS[0]);
              }
            }}
            title="Reset frame to original video ratio"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-[11px] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
        </div>
      </div>

      {/* Transport Bar */}
      <div className="h-12 border-t border-slate-800 bg-[#0F1521] px-2 md:px-4 flex items-center justify-between gap-1 shrink-0">
        <div className="flex items-center gap-2 md:gap-3">
          <div className="flex items-center gap-1.5 md:gap-2 text-[11px] md:text-xs font-mono text-slate-300">
            <span className="text-indigo-400 font-semibold">{formatTime(playhead)}</span>
            <span className="text-slate-600">/</span>
            <span className="text-slate-400 hidden sm:inline">{formatTime(totalDuration)}</span>
          </div>
          <div className="hidden sm:block h-4 w-px bg-slate-700" />
          <div className="flex items-center gap-0.5 md:gap-1">
            <button
              type="button"
              onClick={undo}
              disabled={past.length === 0}
              title="Undo (Ctrl+Z)"
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded disabled:opacity-35 cursor-pointer"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={future.length === 0}
              title="Redo (Ctrl+Y)"
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded disabled:opacity-35 cursor-pointer"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            title="Jump to start"
            onClick={() => {
              setIsPlaying(false);
              setPlayhead(0);
            }}
            className="hidden sm:inline-flex p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setIsPlaying(!isPlaying)}
            className="w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center cursor-pointer"
            title="Play / Pause (Space)"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>

          <button
            type="button"
            title="Jump to end"
            onClick={() => {
              setIsPlaying(false);
              setPlayhead(totalDuration);
            }}
            className="hidden sm:inline-flex p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleMasterMute}
            title={project.masterMuted ? 'Unmute All Clips' : 'Mute All Clips'}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium border cursor-pointer ${project.masterMuted
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                : 'bg-slate-800 text-slate-300 border-slate-700 hover:text-white'
              }`}
          >
            {project.masterMuted ? (
              <>
                <VolumeX className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Muted All</span>
              </>
            ) : (
              <>
                <Volume2 className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Mute All Clips</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onExportFrame}
            title="Save current frame as high-quality photo"
            className="inline-flex items-center gap-1.5 px-2 md:px-2.5 py-1 rounded text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden sm:inline">Snap Frame</span>
          </button>
        </div>
      </div>
    </div>
  );
};
