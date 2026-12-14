import React, { useEffect, useRef, useState } from 'react';
import {
  Scissors,
  Trash2,
  Copy,
  Snowflake,
  Unlink,
  Magnet,
  ZoomIn,
  ZoomOut,
  Music,
  Type,
  Image as ImageIcon,
  Film,
  VolumeX,
  Plus,
  Sparkles,
  X,
  Diamond,
  Layers,
  Link2,
  Droplets,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { formatTime, uid } from '../utils/mediaUtils';
import type { BlurShape, ClipKeyframe, TransitionType } from '../types/editor';
import { BlurShapeIcon } from './BlurShapeIcon';

const BLUR_SHAPES: { id: BlurShape; label: string }[] = [
  { id: 'square', label: 'Square' },
  { id: 'rectangle', label: 'Rectangle' },
  { id: 'rounded', label: 'Rounded Box' },
  { id: 'circle', label: 'Circle' },
  { id: 'oval', label: 'Oval' },
  { id: 'diamond', label: 'Diamond' },
  { id: 'star', label: 'Star' },
  { id: 'heart', label: 'Heart' },
];

const TIMELINE_TRANSITIONS: { id: TransitionType; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'fade', label: 'Fade' },
  { id: 'dissolve', label: 'Cross Dissolve' },
  { id: 'slide-left', label: 'Slide Left' },
  { id: 'slide-right', label: 'Slide Right' },
  { id: 'slide-up', label: 'Slide Up' },
  { id: 'zoom-in', label: 'Zoom In' },
  { id: 'zoom-out', label: 'Zoom Out' },
  { id: 'wipe-left', label: 'Wipe Left' },
  { id: 'blur', label: 'Blur Dissolve' },
  { id: 'spin', label: 'Spin' },
  { id: 'glitch', label: 'Glitch' },
];

export const Timeline: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const playhead = useEditorStore((s) => s.playhead);
  const zoom = useEditorStore((s) => s.zoom);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);
  const selection = useEditorStore((s) => s.selection);

  const setPlayhead = useEditorStore((s) => s.setPlayhead);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const setZoom = useEditorStore((s) => s.setZoom);
  const setSnapEnabled = useEditorStore((s) => s.setSnapEnabled);
  const setSelection = useEditorStore((s) => s.setSelection);
  const splitAtPlayhead = useEditorStore((s) => s.splitAtPlayhead);
  const deleteSelected = useEditorStore((s) => s.deleteSelected);
  const duplicateSelected = useEditorStore((s) => s.duplicateSelected);
  const reorderVideoClipToTime = useEditorStore((s) => s.reorderVideoClipToTime);
  const detachAudioFromSelected = useEditorStore((s) => s.detachAudioFromSelected);
  const freezeFrameAtPlayhead = useEditorStore((s) => s.freezeFrameAtPlayhead);
  const updateVideoClip = useEditorStore((s) => s.updateVideoClip);
  const updateOverlayClip = useEditorStore((s) => s.updateOverlayClip);
  const duplicateClipToOverlay = useEditorStore((s) => s.duplicateClipToOverlay);
  const toggleLinkOverlayToMain = useEditorStore((s) => s.toggleLinkOverlayToMain);
  const updateAudioClip = useEditorStore((s) => s.updateAudioClip);
  const updateTextOverlay = useEditorStore((s) => s.updateTextOverlay);
  const updateImageOverlay = useEditorStore((s) => s.updateImageOverlay);
  const addBlurOverlay = useEditorStore((s) => s.addBlurOverlay);
  const updateBlurOverlay = useEditorStore((s) => s.updateBlurOverlay);
  const pickedUpClip = useEditorStore((s) => s.pickedUpClip);
  const setPickedUpClip = useEditorStore((s) => s.setPickedUpClip);
  const moveClipToMediaBin = useEditorStore((s) => s.moveClipToMediaBin);
  const addVideoClipFromAsset = useEditorStore((s) => s.addVideoClipFromAsset);
  const addAudioClipFromAsset = useEditorStore((s) => s.addAudioClipFromAsset);
  const addTextOverlay = useEditorStore((s) => s.addTextOverlay);
  const importMedia = useEditorStore((s) => s.importMedia);
  const applyTransitionToAllClips = useEditorStore((s) => s.applyTransitionToAllClips);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const getTotalDuration = useEditorStore((s) => s.getTotalDuration);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const videoTrackInputRef = useRef<HTMLInputElement | null>(null);
  const audioTrackInputRef = useRef<HTMLInputElement | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [transModalClipId, setTransModalClipId] = useState<string | null>(null);
  const [transType, setTransType] = useState<TransitionType>('dissolve');
  const [transDur, setTransDur] = useState<number>(0.6);
  const [showBlurModal, setShowBlurModal] = useState(false);

  // Mouse wheel & trackpad pinch-to-zoom on timeline (anchored at cursor)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // Only zoom on trackpad pinch (ctrlKey) or Ctrl/Alt + mouse wheel;
      // normal two-finger vertical/horizontal scroll scrolls the tracks.
      if (!e.ctrlKey && !e.altKey) return;

      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cursorOffsetInTracks = Math.max(0, e.clientX - rect.left - 112);
      const currentZoom = useEditorStore.getState().zoom;
      const anchorTime = (el.scrollLeft + cursorOffsetInTracks) / currentZoom;

      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      const nextZoom = Math.max(4, Math.min(800, Math.round(currentZoom * factor)));
      if (nextZoom === currentZoom) return;

      setZoom(nextZoom);
      requestAnimationFrame(() => {
        if (scrollRef.current) {
          scrollRef.current.scrollLeft = Math.max(0, anchorTime * nextZoom - cursorOffsetInTracks);
        }
      });
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setZoom]);

  if (!project) return null;

  const totalDur = Math.max(20, getTotalDuration() + 8);
  const timelineWidth = Math.max(900, totalDur * zoom);

  const clientXToTime = (clientX: number) => {
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft - 112; // 112px track header
    return Math.max(0, x / zoom);
  };

  const snapTime = (t: number, ignoreId?: string): number => {
    if (!snapEnabled) return Math.max(0, t);
    const threshold = 10 / zoom;
    const candidates = [0, playhead];
    for (const c of project.videoClips) {
      if (c.id !== ignoreId) {
        candidates.push(c.startTime, c.startTime + c.duration);
      }
    }
    for (const b of project.beatMarkers) {
      candidates.push(b.time);
    }
    for (const cand of candidates) {
      if (Math.abs(t - cand) < threshold) return cand;
    }
    return Math.max(0, t);
  };

  const startDrag = (
    e: React.MouseEvent,
    kind: 'move' | 'trim-left' | 'trim-right',
    itemKind: 'video' | 'overlay' | 'audio' | 'text' | 'image' | 'blur',
    id: string,
    origStart: number,
    origDur: number,
    origSrcStart: number,
    speed = 1,
    maxSrcDur = 9999
  ) => {
    e.stopPropagation();
    setSelection({ kind: itemKind, id });
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    let isPicked = false;

    const canPick =
      kind === 'move' &&
      (itemKind === 'video' || itemKind === 'overlay' || itemKind === 'audio');

    const getClipMeta = () => {
      if (itemKind === 'video') return project.videoClips.find((c) => c.id === id);
      if (itemKind === 'overlay') return (project.overlayClips || []).find((c) => c.id === id);
      if (itemKind === 'audio') return project.audioClips.find((c) => c.id === id);
      return undefined;
    };

    const activatePick = (cx: number, cy: number) => {
      if (isPicked || !canPick) return;
      isPicked = true;
      const meta = getClipMeta();
      setPickedUpClip({
        kind: itemKind as 'video' | 'overlay' | 'audio',
        id,
        name: meta?.name || 'Clip',
        duration: meta?.duration || origDur,
        x: cx,
        y: cy,
      });
    };

    const longPressTimer = canPick
      ? window.setTimeout(() => {
        activatePick(startX, startY);
      }, 220)
      : null;

    const onMove = (ev: MouseEvent) => {
      if (Math.abs(ev.clientX - startX) > 3 || Math.abs(ev.clientY - startY) > 3) moved = true;
      if (canPick && !isPicked && Math.abs(ev.clientY - startY) > 22) {
        activatePick(ev.clientX, ev.clientY);
      }
      if (isPicked) {
        const meta = getClipMeta();
        setPickedUpClip({
          kind: itemKind as 'video' | 'overlay' | 'audio',
          id,
          name: meta?.name || 'Clip',
          duration: meta?.duration || origDur,
          x: ev.clientX,
          y: ev.clientY,
        });
      }
      const dxSec = (ev.clientX - startX) / zoom;
      if (kind === 'move') {
        if (itemKind === 'video') {
          reorderVideoClipToTime(id, Math.max(0, origStart + dxSec + origDur / 2));
        } else {
          const nextStart = snapTime(Math.max(0, origStart + dxSec), id);
          if (itemKind === 'overlay') updateOverlayClip(id, { startTime: nextStart }, false);
          if (itemKind === 'audio') updateAudioClip(id, { startTime: nextStart }, false);
          if (itemKind === 'text') updateTextOverlay(id, { startTime: nextStart }, false);
          if (itemKind === 'image') updateImageOverlay(id, { startTime: nextStart }, false);
          if (itemKind === 'blur') updateBlurOverlay(id, { startTime: nextStart }, false);
        }
      } else if (kind === 'trim-left') {
        const delta = Math.min(origDur - 0.15, Math.max(-origStart, dxSec));
        const newStart = origStart + delta;
        const newDur = origDur - delta;
        const newSrcStart = Math.max(0, origSrcStart + delta * speed);
        if (itemKind === 'video')
          updateVideoClip(id, { startTime: newStart, duration: newDur, sourceStart: newSrcStart }, false);
        if (itemKind === 'overlay')
          updateOverlayClip(id, { startTime: newStart, duration: newDur, sourceStart: newSrcStart }, false);
        if (itemKind === 'audio')
          updateAudioClip(id, { startTime: newStart, duration: newDur, sourceStart: newSrcStart }, false);
        if (itemKind === 'text')
          updateTextOverlay(id, { startTime: newStart, duration: newDur }, false);
        if (itemKind === 'image')
          updateImageOverlay(id, { startTime: newStart, duration: newDur }, false);
        if (itemKind === 'blur')
          updateBlurOverlay(id, { startTime: newStart, duration: newDur }, false);
      } else if (kind === 'trim-right') {
        const maxDur =
          itemKind === 'video' || itemKind === 'overlay' || itemKind === 'audio'
            ? Math.max(0.2, (maxSrcDur - origSrcStart) / speed)
            : 999;
        const newDur = Math.max(0.15, Math.min(maxDur, origDur + dxSec));
        if (itemKind === 'video') updateVideoClip(id, { duration: newDur }, false);
        if (itemKind === 'overlay') updateOverlayClip(id, { duration: newDur }, false);
        if (itemKind === 'audio') updateAudioClip(id, { duration: newDur }, false);
        if (itemKind === 'text') updateTextOverlay(id, { duration: newDur }, false);
        if (itemKind === 'image') updateImageOverlay(id, { duration: newDur }, false);
        if (itemKind === 'blur') updateBlurOverlay(id, { duration: newDur }, false);
      }
    };

    const onUp = (ev: MouseEvent) => {
      if (longPressTimer !== null) window.clearTimeout(longPressTimer);
      if (isPicked && canPick) {
        const els = document.elementsFromPoint(ev.clientX, ev.clientY);
        const droppedInMedia = els.some(
          (el) => el instanceof HTMLElement && el.dataset.mediaDropzone === 'true'
        );
        if (droppedInMedia) {
          moveClipToMediaBin(itemKind as 'video' | 'overlay' | 'audio', id);
        }
        setPickedUpClip(null);
      } else if (!moved && kind === 'move') {
        setIsPlaying(false);
        setPlayhead(clientXToTime(ev.clientX));
      }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Ruler ticks
  const stepSec =
    zoom >= 450
      ? 0.2
      : zoom >= 220
        ? 0.5
        : zoom >= 110
          ? 1
          : zoom >= 55
            ? 2
            : zoom >= 25
              ? 5
              : zoom >= 12
                ? 10
                : 30;
  const ticks: number[] = [];
  for (let s = 0; s <= totalDur; s = Number((s + stepSec).toFixed(2))) {
    ticks.push(s);
  }

  return (
    <div className="h-56 md:h-72 border-t border-slate-800 bg-[#0B0F17] flex flex-col shrink-0 select-none">
      {/* Timeline Toolbar */}
      <div className="h-10 border-b border-slate-800 bg-[#0F1521] px-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={splitAtPlayhead}
            title="Split clip at playhead (S)"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5 text-indigo-400" /> Split
          </button>

          <button
            type="button"
            onClick={duplicateSelected}
            disabled={!selection}
            title="Duplicate selected"
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" /> Duplicate
          </button>

          <button
            type="button"
            onClick={deleteSelected}
            disabled={!selection}
            title="Delete selected (Delete)"
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-slate-800 hover:bg-rose-900/50 disabled:opacity-40 text-slate-200 border border-slate-700 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-400" /> Delete
          </button>

          <div className="h-4 w-px bg-slate-700 mx-1" />

          <button
            type="button"
            onClick={freezeFrameAtPlayhead}
            title="Insert Freeze Frame at playhead"
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
          >
            <Snowflake className="w-3.5 h-3.5 text-cyan-400" /> Freeze
          </button>

          <button
            type="button"
            onClick={detachAudioFromSelected}
            disabled={selection?.kind !== 'video'}
            title="Extract audio from selected video clip"
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700 cursor-pointer"
          >
            <Unlink className="w-3.5 h-3.5 text-emerald-400" /> Extract Audio
          </button>

          <button
            type="button"
            onClick={duplicateClipToOverlay}
            disabled={selection?.kind !== 'video'}
            title="Copy selected video clip to Overlay track"
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-sky-300 border border-slate-700 cursor-pointer shrink-0"
          >
            <Layers className="w-3.5 h-3.5 text-sky-400" /> Overlay
          </button>

          {(() => {
            const selectedOv =
              selection?.kind === 'overlay'
                ? (project.overlayClips || []).find((c) => c.id === selection.id)
                : undefined;
            const isLinked = Boolean(selectedOv?.linkedMainClipId);
            return (
              <button
                type="button"
                onClick={toggleLinkOverlayToMain}
                disabled={selection?.kind !== 'overlay'}
                title={
                  isLinked
                    ? 'Unlink overlay from main clip above'
                    : 'Link selected overlay clip to the main clip above so both shift together'
                }
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium border disabled:opacity-40 cursor-pointer shrink-0 ${isLinked
                  ? 'bg-amber-600/25 border-amber-500/60 text-amber-300'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                  }`}
              >
                <Link2 className="w-3.5 h-3.5 text-amber-400" /> {isLinked ? 'Linked' : 'Link'}
              </button>
            );
          })()}

          <button
            type="button"
            onClick={() => setShowBlurModal(true)}
            title="Add shape blur overlay at red playhead line"
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-slate-800 hover:bg-slate-700 text-purple-300 border border-slate-700 cursor-pointer shrink-0"
          >
            <Droplets className="w-3.5 h-3.5 text-purple-400" /> Blur
          </button>

          <button
            type="button"
            onClick={() => {
              const isOv = selection?.kind === 'overlay';
              const targetClip = isOv
                ? (project.overlayClips || []).find((c) => c.id === selection.id)
                : (selection?.kind === 'video'
                  ? project.videoClips.find((c) => c.id === selection.id)
                  : undefined) ||
                project.videoClips.find(
                  (c) => playhead >= c.startTime && playhead <= c.startTime + c.duration
                );
              if (!targetClip) {
                setStatusMessage('Select or place the red line on a video/overlay clip first.');
                return;
              }
              const localT = Number(
                Math.max(0, Math.min(targetClip.duration, playhead - targetClip.startTime)).toFixed(2)
              );
              const kfs = [...(targetClip.keyframes || [])];
              const existingIdx = kfs.findIndex((k) => Math.abs(k.time - localT) < 0.08);
              const newKf: ClipKeyframe = {
                id: existingIdx !== -1 ? kfs[existingIdx].id : uid('kf'),
                time: localT,
                opacity: targetClip.opacity,
                scale: targetClip.scale,
                posX: targetClip.posX,
                posY: targetClip.posY,
                rotation: targetClip.rotation,
              };
              if (existingIdx !== -1) kfs[existingIdx] = newKf;
              else kfs.push(newKf);
              kfs.sort((a, b) => a.time - b.time);
              if (isOv) updateOverlayClip(targetClip.id, { keyframes: kfs });
              else updateVideoClip(targetClip.id, { keyframes: kfs });
              setStatusMessage(`Keyframe added at ${localT.toFixed(2)}s (Opacity ${targetClip.opacity}%)`);
            }}
            title="Add or update keyframe at red playhead line"
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 cursor-pointer shrink-0"
          >
            <Diamond className="w-3.5 h-3.5 text-cyan-400" /> +Key
          </button>

          {(() => {
            const isOv = selection?.kind === 'overlay';
            const activeClip = isOv
              ? (project.overlayClips || []).find((c) => c.id === selection.id)
              : (selection?.kind === 'video'
                ? project.videoClips.find((c) => c.id === selection.id)
                : undefined) ||
              project.videoClips.find(
                (c) => playhead >= c.startTime && playhead <= c.startTime + c.duration
              );
            if (!activeClip) return null;
            return (
              <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded px-2 py-0.5 shrink-0">
                <span className="text-[11px] text-slate-400">Opacity</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={activeClip.opacity}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    const localT = Math.max(
                      0,
                      Math.min(activeClip.duration, playhead - activeClip.startTime)
                    );
                    const kfs = activeClip.keyframes || [];
                    const nearIdx = kfs.findIndex((k) => Math.abs(k.time - localT) < 0.08);
                    const applyUpdate = isOv ? updateOverlayClip : updateVideoClip;
                    if (nearIdx !== -1) {
                      const nextKfs = [...kfs];
                      nextKfs[nearIdx] = { ...nextKfs[nearIdx], opacity: val };
                      applyUpdate(activeClip.id, { opacity: val, keyframes: nextKfs });
                    } else {
                      applyUpdate(activeClip.id, { opacity: val });
                    }
                  }}
                  onDoubleClick={() => {
                    const val = 100;
                    const localT = Math.max(
                      0,
                      Math.min(activeClip.duration, playhead - activeClip.startTime)
                    );
                    const kfs = activeClip.keyframes || [];
                    const nearIdx = kfs.findIndex((k) => Math.abs(k.time - localT) < 0.08);
                    const applyUpdate = isOv ? updateOverlayClip : updateVideoClip;
                    if (nearIdx !== -1) {
                      const nextKfs = [...kfs];
                      nextKfs[nearIdx] = { ...nextKfs[nearIdx], opacity: val };
                      applyUpdate(activeClip.id, { opacity: val, keyframes: nextKfs });
                    } else {
                      applyUpdate(activeClip.id, { opacity: val });
                    }
                  }}
                  title="Double-click to reset to 100%"
                  className="w-16 accent-cyan-400"
                />
                <span className="text-[11px] font-mono text-white w-8 text-right">
                  {activeClip.opacity}%
                </span>
              </div>
            );
          })()}
        </div>

        <div className="hidden sm:flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSnapEnabled(!snapEnabled)}
            title="Snap to clips & beat markers"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium border cursor-pointer ${snapEnabled
              ? 'bg-indigo-600/25 text-indigo-300 border-indigo-500/50'
              : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
          >
            <Magnet className="w-3.5 h-3.5" /> Snap
          </button>

          <div
            className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded px-2 py-0.5"
            title="Scroll mouse wheel or pinch trackpad on timeline to zoom"
          >
            <button
              type="button"
              onClick={() => setZoom(Math.max(4, Math.floor(zoom / 1.35)))}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={4}
              max={800}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              onDoubleClick={() => setZoom(70)}
              title="Double-click to reset zoom"
              className="w-24 accent-indigo-500"
            />
            <button
              type="button"
              onClick={() => setZoom(Math.min(800, Math.ceil(zoom * 1.35)))}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Tracks Area */}
      <div
        ref={scrollRef}
        className={`flex-1 relative overflow-x-auto ${
          (project.overlayClips || []).length > 0 || (project.blurOverlays || []).length > 0
            ? 'overflow-y-auto'
            : 'overflow-y-hidden'
        }`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('application/x-clipcraft-asset')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }
        }}
        onDrop={(e) => {
          const raw = e.dataTransfer.getData('application/x-clipcraft-asset');
          if (!raw) return;
          e.preventDefault();
          try {
            const parsed = JSON.parse(raw) as { id: string; type: string };
            const dropTime = clientXToTime(e.clientX);
            if (parsed.type === 'audio') {
              addAudioClipFromAsset(parsed.id, dropTime);
            } else {
              addVideoClipFromAsset(parsed.id, dropTime);
            }
          } catch {
            // ignore invalid drop payload
          }
        }}
      >
        <div
          style={{ width: timelineWidth + 112 }}
          className="min-h-full relative"
          onMouseDown={(e) => {
            const rect = scrollRef.current?.getBoundingClientRect();
            if (rect && e.clientX - rect.left < 112) return; // ignore track header column
            setIsPlaying(false);
            setIsScrubbing(true);
            setPlayhead(clientXToTime(e.clientX));
            const onMove = (ev: MouseEvent) => setPlayhead(clientXToTime(ev.clientX));
            const onUp = () => {
              setIsScrubbing(false);
              window.removeEventListener('mousemove', onMove);
              window.removeEventListener('mouseup', onUp);
            };
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
          }}
        >
          {/* Time Ruler */}
          <div
            className="h-7 flex border-b border-slate-800 bg-[#0F1521] sticky top-0 z-20 cursor-pointer"
            onMouseDown={(e) => {
              setIsPlaying(false);
              setIsScrubbing(true);
              setPlayhead(clientXToTime(e.clientX));
              const onMove = (ev: MouseEvent) => setPlayhead(clientXToTime(ev.clientX));
              const onUp = () => {
                setIsScrubbing(false);
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
              };
              window.addEventListener('mousemove', onMove);
              window.addEventListener('mouseup', onUp);
            }}
          >
            <div className="w-28 shrink-0 border-r border-slate-800 bg-[#0F1521] px-2 flex items-center text-[10px] font-semibold text-slate-400 sticky left-0 z-50">
              TIMELINE
            </div>
            <div className="flex-1 relative">
              {ticks.map((s) => (
                <div
                  key={s}
                  style={{ left: s * zoom }}
                  className="absolute top-0 bottom-0 border-l border-slate-700/70 pl-1 text-[10px] font-mono text-slate-400 pt-1"
                >
                  {formatTime(s).slice(0, 5)}
                </div>
              ))}
              {/* Beat Markers on Ruler */}
              {project.beatMarkers.map((b) => (
                <div
                  key={b.id}
                  style={{ left: b.time * zoom }}
                  title={`Beat @ ${b.time.toFixed(2)}s`}
                  className="absolute bottom-0 w-1.5 h-2.5 -ml-[3px] bg-amber-400 rounded-t-sm"
                />
              ))}
            </div>
          </div>

          {/* Text & Image Overlays Track */}
          <div className="h-12 flex border-b border-slate-800/80 bg-[#0D131F]">
            <div className="w-28 shrink-0 border-r border-slate-800 bg-[#0F1521] px-2 flex items-center justify-between text-xs text-slate-300 sticky left-0 z-40">
              <div className="flex items-center gap-1.5">
                <Type className="w-3.5 h-3.5 text-violet-400" />
                <span>Text</span>
              </div>
              <button
                type="button"
                onClick={() => addTextOverlay()}
                title="Add text at red playhead line"
                className="p-1 rounded bg-slate-800 hover:bg-violet-600/40 border border-slate-700 text-violet-300 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 relative py-1.5">
              {project.textOverlays.map((t) => {
                const isSel = selection?.kind === 'text' && selection.id === t.id;
                return (
                  <div
                    key={t.id}
                    style={{ left: t.startTime * zoom, width: Math.max(24, t.duration * zoom) }}
                    onMouseDown={(e) =>
                      startDrag(e, 'move', 'text', t.id, t.startTime, t.duration, 0)
                    }
                    className={`absolute top-1.5 bottom-1.5 rounded px-2 flex items-center text-[11px] font-medium truncate cursor-move border ${isSel
                      ? 'bg-violet-600/40 border-violet-400 text-white'
                      : 'bg-violet-900/35 border-violet-700/60 text-violet-200'
                      }`}
                  >
                    <div
                      onMouseDown={(e) =>
                        startDrag(e, 'trim-left', 'text', t.id, t.startTime, t.duration, 0)
                      }
                      className="w-1.5 h-full absolute left-0 top-0 cursor-ew-resize hover:bg-white/40"
                    />
                    <span className="truncate">{t.text || 'Text'}</span>
                    <div
                      onMouseDown={(e) =>
                        startDrag(e, 'trim-right', 'text', t.id, t.startTime, t.duration, 0)
                      }
                      className="w-1.5 h-full absolute right-0 top-0 cursor-ew-resize hover:bg-white/40"
                    />
                  </div>
                );
              })}

              {project.imageOverlays.map((ov) => {
                const isSel = selection?.kind === 'image' && selection.id === ov.id;
                return (
                  <div
                    key={ov.id}
                    style={{ left: ov.startTime * zoom, width: Math.max(24, ov.duration * zoom) }}
                    onMouseDown={(e) =>
                      startDrag(e, 'move', 'image', ov.id, ov.startTime, ov.duration, 0)
                    }
                    className={`absolute top-1.5 bottom-1.5 rounded px-2 flex items-center gap-1 text-[11px] font-medium truncate cursor-move border ${isSel
                      ? 'bg-cyan-600/40 border-cyan-400 text-white'
                      : 'bg-cyan-900/35 border-cyan-700/60 text-cyan-200'
                      }`}
                  >
                    <ImageIcon className="w-3 h-3 shrink-0" />
                    <span className="truncate">{ov.name}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Dedicated Blur Overlay Track (below Text so Text appears on top of Blur) */}
          {(project.blurOverlays || []).length > 0 && (
            <div className="h-12 flex border-b border-slate-800/80 bg-[#0D131F]">
              <div className="w-28 shrink-0 border-r border-slate-800 bg-[#0F1521] px-2 flex items-center justify-between text-xs text-slate-300 sticky left-0 z-40">
                <div className="flex items-center gap-1.5">
                  <Droplets className="w-3.5 h-3.5 text-purple-400" />
                  <span>Blur</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBlurModal(true)}
                  title="Add another blur overlay"
                  className="p-1 rounded bg-slate-800 hover:bg-purple-600/40 border border-slate-700 text-purple-300 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex-1 relative py-1.5">
                {(project.blurOverlays || []).map((b) => {
                  const isSel = selection?.kind === 'blur' && selection.id === b.id;
                  return (
                    <div
                      key={b.id}
                      style={{ left: b.startTime * zoom, width: Math.max(24, b.duration * zoom) }}
                      onMouseDown={(e) =>
                        startDrag(e, 'move', 'blur', b.id, b.startTime, b.duration, 0)
                      }
                      className={`absolute top-1.5 bottom-1.5 rounded px-2 flex items-center gap-1 text-[11px] font-medium truncate cursor-move border ${isSel
                        ? 'bg-purple-600/45 border-purple-400 text-white'
                        : 'bg-purple-900/40 border-purple-700/60 text-purple-200'
                        }`}
                    >
                      <div
                        onMouseDown={(e) =>
                          startDrag(e, 'trim-left', 'blur', b.id, b.startTime, b.duration, 0)
                        }
                        className="w-1.5 h-full absolute left-0 top-0 cursor-ew-resize hover:bg-white/40"
                      />
                      <Droplets className="w-3 h-3 shrink-0" />
                      <span className="truncate capitalize">{b.shape} Blur</span>
                      <div
                        onMouseDown={(e) =>
                          startDrag(e, 'trim-right', 'blur', b.id, b.startTime, b.duration, 0)
                        }
                        className="w-1.5 h-full absolute right-0 top-0 cursor-ew-resize hover:bg-white/40"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Main Video Track */}
          <div className="h-20 flex border-b border-slate-800/80 bg-[#0B0F17]">
            <div className="w-28 shrink-0 border-r border-slate-800 bg-[#0F1521] px-2 flex items-center justify-between text-xs text-slate-300 sticky left-0 z-40">
              <div className="flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5 text-indigo-400" />
                <span>Video</span>
              </div>
              <input
                ref={videoTrackInputRef}
                type="file"
                multiple
                accept="video/*,image/*"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void importMedia(e.target.files, false);
                  }
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => videoTrackInputRef.current?.click()}
                title="Add one or multiple video/photo clips in sequence"
                className="p-1 rounded bg-slate-800 hover:bg-indigo-600/40 border border-slate-700 text-indigo-300 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 relative py-2">
              {project.videoClips.map((c) => {
                const isSel = selection?.kind === 'video' && selection.id === c.id;
                const asset = project.mediaAssets.find((a) => a.id === c.mediaId);
                return (
                  <div
                    key={c.id}
                    style={{ left: c.startTime * zoom, width: Math.max(28, c.duration * zoom) }}
                    onMouseDown={(e) =>
                      startDrag(
                        e,
                        'move',
                        'video',
                        c.id,
                        c.startTime,
                        c.duration,
                        c.sourceStart,
                        c.speed,
                        c.sourceDuration
                      )
                    }
                    className={`absolute top-2 bottom-2 rounded-md overflow-hidden cursor-move border flex flex-col justify-between ${pickedUpClip?.id === c.id
                      ? 'scale-90 opacity-40 border-indigo-400 ring-2 ring-indigo-400 bg-indigo-950/60'
                      : isSel
                        ? 'border-indigo-400 ring-1 ring-indigo-400 bg-indigo-950/60'
                        : 'border-slate-700 bg-slate-800/80 hover:border-slate-500'
                      }`}
                  >
                    {asset?.thumbnailUrl && (
                      <div
                        className="absolute inset-0 opacity-30 bg-repeat-x bg-contain pointer-events-none"
                        style={{ backgroundImage: `url(${asset.thumbnailUrl})` }}
                      />
                    )}
                    <div
                      onMouseDown={(e) =>
                        startDrag(
                          e,
                          'trim-left',
                          'video',
                          c.id,
                          c.startTime,
                          c.duration,
                          c.sourceStart,
                          c.speed,
                          c.sourceDuration
                        )
                      }
                      className="w-2 h-full absolute left-0 top-0 cursor-ew-resize bg-white/10 hover:bg-indigo-400/70 z-10"
                    />
                    <div className="relative z-10 px-2.5 pt-1 flex items-center justify-between gap-1 text-[11px] font-medium text-white truncate">
                      <span className="truncate">{c.name}</span>
                      {c.muted && <VolumeX className="w-3 h-3 text-rose-400 shrink-0" />}
                    </div>
                    <div className="relative z-10 px-2.5 pb-1 flex items-center gap-1.5 text-[10px] text-slate-300">
                      <span>{c.duration.toFixed(1)}s</span>
                      {c.speed !== 1 && (
                        <span className="bg-amber-500/20 text-amber-300 px-1 rounded">
                          {c.speed}x
                        </span>
                      )}
                      {c.transitionIn.type !== 'none' && (
                        <span className="bg-indigo-500/30 text-indigo-200 px-1 rounded">
                          {c.transitionIn.type}
                        </span>
                      )}
                    </div>
                    {/* Keyframe diamond markers */}
                    {(c.keyframes || []).map((kf) => (
                      <div
                        key={kf.id}
                        title={`Keyframe @ ${kf.time.toFixed(2)}s (Opacity ${kf.opacity}%)`}
                        style={{ left: Math.max(4, Math.min(c.duration * zoom - 8, kf.time * zoom)) }}
                        className="absolute bottom-1 w-2 h-2 -ml-1 bg-cyan-400 rotate-45 z-20 pointer-events-none border border-slate-900"
                      />
                    ))}
                    <div
                      onMouseDown={(e) =>
                        startDrag(
                          e,
                          'trim-right',
                          'video',
                          c.id,
                          c.startTime,
                          c.duration,
                          c.sourceStart,
                          c.speed,
                          c.sourceDuration
                        )
                      }
                      className="w-2 h-full absolute right-0 top-0 cursor-ew-resize bg-white/10 hover:bg-indigo-400/70 z-10"
                    />
                  </div>
                );
              })}

              {/* Transition + buttons between split/adjacent video clips */}
              {[...project.videoClips]
                .sort((a, b) => a.startTime - b.startTime)
                .map((c, idx, arr) => {
                  if (idx === 0) return null;
                  const prev = arr[idx - 1];
                  const seamGap = Math.abs(c.startTime - (prev.startTime + prev.duration));
                  if (seamGap > 0.35) return null;
                  const hasTrans = c.transitionIn.type !== 'none';
                  return (
                    <button
                      key={`tr_${c.id}`}
                      type="button"
                      title={
                        hasTrans
                          ? `Transition: ${c.transitionIn.type} (${c.transitionIn.duration}s)`
                          : 'Add transition between clips'
                      }
                      style={{ left: c.startTime * zoom }}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setTransModalClipId(c.id);
                        setTransType(c.transitionIn.type === 'none' ? 'dissolve' : c.transitionIn.type);
                        setTransDur(c.transitionIn.duration || 0.6);
                      }}
                      className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-5 h-5 rounded-full flex items-center justify-center z-20 border cursor-pointer ${hasTrans
                        ? 'bg-indigo-600 border-white text-white'
                        : 'bg-slate-900 hover:bg-indigo-600 border-slate-400 text-white'
                        }`}
                    >
                      {hasTrans ? <Sparkles className="w-2.5 h-2.5" /> : <Plus className="w-3 h-3" />}
                    </button>
                  );
                })}
            </div>
          </div>

          {/* Overlay Video Track (shown when overlay clips exist) */}
          {(project.overlayClips || []).length > 0 && (
            <div className="h-16 flex border-b border-slate-800/80 bg-[#0D131F]">
              <div className="w-28 shrink-0 border-r border-slate-800 bg-[#0F1521] px-2 flex items-center gap-1.5 text-xs text-slate-300 sticky left-0 z-40">
                <Layers className="w-3.5 h-3.5 text-sky-400" />
                <span>Overlay</span>
              </div>
              <div className="flex-1 relative py-1.5">
                {(project.overlayClips || []).map((c) => {
                  const isSel = selection?.kind === 'overlay' && selection.id === c.id;
                  const asset = project.mediaAssets.find((a) => a.id === c.mediaId);
                  return (
                    <div
                      key={c.id}
                      style={{ left: c.startTime * zoom, width: Math.max(28, c.duration * zoom) }}
                      onMouseDown={(e) =>
                        startDrag(
                          e,
                          'move',
                          'overlay',
                          c.id,
                          c.startTime,
                          c.duration,
                          c.sourceStart,
                          c.speed,
                          c.sourceDuration
                        )
                      }
                      className={`absolute top-1.5 bottom-1.5 rounded-md overflow-hidden cursor-move border flex flex-col justify-between ${pickedUpClip?.id === c.id
                        ? 'scale-90 opacity-40 border-sky-400 ring-2 ring-sky-400 bg-sky-950/60'
                        : isSel
                          ? 'border-sky-400 ring-1 ring-sky-400 bg-sky-950/60'
                          : 'border-sky-800/70 bg-sky-950/35 hover:border-sky-500'
                        }`}
                    >
                      {asset?.thumbnailUrl && (
                        <div
                          className="absolute inset-0 opacity-25 bg-repeat-x bg-contain pointer-events-none"
                          style={{ backgroundImage: `url(${asset.thumbnailUrl})` }}
                        />
                      )}
                      <div
                        onMouseDown={(e) =>
                          startDrag(
                            e,
                            'trim-left',
                            'overlay',
                            c.id,
                            c.startTime,
                            c.duration,
                            c.sourceStart,
                            c.speed,
                            c.sourceDuration
                          )
                        }
                        className="w-2 h-full absolute left-0 top-0 cursor-ew-resize bg-white/10 hover:bg-sky-400/70 z-10"
                      />
                      <div className="relative z-10 px-2.5 pt-0.5 flex items-center justify-between gap-1 text-[11px] font-medium text-white truncate">
                        <span className="truncate">{c.name}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          {c.linkedMainClipId && (
                            <span title="Linked to main clip">
                              <Link2 className="w-3 h-3 text-amber-400" />
                            </span>
                          )}
                          {c.muted && <VolumeX className="w-3 h-3 text-rose-400" />}
                        </div>
                      </div>
                      <div className="relative z-10 px-2.5 pb-0.5 flex items-center gap-1.5 text-[10px] text-sky-200">
                        <span>{c.duration.toFixed(1)}s</span>
                        {c.speed !== 1 && (
                          <span className="bg-amber-500/20 text-amber-300 px-1 rounded">
                            {c.speed}x
                          </span>
                        )}
                      </div>
                      {(c.keyframes || []).map((kf) => (
                        <div
                          key={kf.id}
                          title={`Keyframe @ ${kf.time.toFixed(2)}s (Opacity ${kf.opacity}%)`}
                          style={{ left: Math.max(4, Math.min(c.duration * zoom - 8, kf.time * zoom)) }}
                          className="absolute bottom-1 w-2 h-2 -ml-1 bg-cyan-400 rotate-45 z-20 pointer-events-none border border-slate-900"
                        />
                      ))}
                      <div
                        onMouseDown={(e) =>
                          startDrag(
                            e,
                            'trim-right',
                            'overlay',
                            c.id,
                            c.startTime,
                            c.duration,
                            c.sourceStart,
                            c.speed,
                            c.sourceDuration
                          )
                        }
                        className="w-2 h-full absolute right-0 top-0 cursor-ew-resize bg-white/10 hover:bg-sky-400/70 z-10"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Audio / Music Track */}
          <div className="h-16 flex border-b border-slate-800/80 bg-[#0D131F]">
            <div className="w-28 shrink-0 border-r border-slate-800 bg-[#0F1521] px-2 flex items-center justify-between text-xs text-slate-300 sticky left-0 z-40">
              <div className="flex items-center gap-1.5">
                <Music className="w-3.5 h-3.5 text-emerald-400" />
                <span>Audio</span>
              </div>
              <input
                ref={audioTrackInputRef}
                type="file"
                multiple
                accept="audio/*,video/*"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void importMedia(e.target.files, true);
                  }
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => audioTrackInputRef.current?.click()}
                title="Add one or multiple audio files in sequence"
                className="p-1 rounded bg-slate-800 hover:bg-emerald-600/40 border border-slate-700 text-emerald-300 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 relative py-1.5">
              {project.audioClips.map((a) => {
                const isSel = selection?.kind === 'audio' && selection.id === a.id;
                const asset = project.mediaAssets.find((m) => m.id === a.mediaId);
                const peaks = asset?.waveform || [];
                return (
                  <div
                    key={a.id}
                    style={{ left: a.startTime * zoom, width: Math.max(24, a.duration * zoom) }}
                    onMouseDown={(e) =>
                      startDrag(
                        e,
                        'move',
                        'audio',
                        a.id,
                        a.startTime,
                        a.duration,
                        a.sourceStart,
                        a.speed,
                        a.sourceDuration
                      )
                    }
                    className={`absolute top-1.5 bottom-1.5 rounded border overflow-hidden cursor-move flex flex-col justify-between ${pickedUpClip?.id === a.id
                      ? 'scale-90 opacity-40 bg-emerald-900/50 border-emerald-400 ring-2 ring-emerald-400 text-white'
                      : isSel
                        ? 'bg-emerald-900/50 border-emerald-400 text-white'
                        : 'bg-emerald-950/50 border-emerald-700/60 text-emerald-200'
                      }`}
                  >
                    <div
                      onMouseDown={(e) =>
                        startDrag(
                          e,
                          'trim-left',
                          'audio',
                          a.id,
                          a.startTime,
                          a.duration,
                          a.sourceStart,
                          a.speed,
                          a.sourceDuration
                        )
                      }
                      className="w-1.5 h-full absolute left-0 top-0 cursor-ew-resize hover:bg-white/40 z-10"
                    />
                    <div className="px-2 pt-0.5 text-[10px] font-medium truncate z-10 flex items-center justify-between">
                      <span className="truncate">{a.name}</span>
                      {a.muted && <VolumeX className="w-3 h-3 text-rose-400 shrink-0" />}
                    </div>
                    {/* Waveform bars */}
                    {peaks.length > 0 && (
                      <div className="h-5 px-1 flex items-end gap-[1px] opacity-65 pointer-events-none">
                        {peaks.slice(0, 60).map((p, idx) => (
                          <div
                            key={idx}
                            style={{ height: `${Math.max(15, p * 100)}%` }}
                            className="flex-1 bg-emerald-400 rounded-t-[1px]"
                          />
                        ))}
                      </div>
                    )}
                    <div
                      onMouseDown={(e) =>
                        startDrag(
                          e,
                          'trim-right',
                          'audio',
                          a.id,
                          a.startTime,
                          a.duration,
                          a.sourceStart,
                          a.speed,
                          a.sourceDuration
                        )
                      }
                      className="w-1.5 h-full absolute right-0 top-0 cursor-ew-resize hover:bg-white/40 z-10"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Playhead Vertical Line */}
          <div
            style={{ left: 112 + playhead * zoom }}
            className={`absolute top-0 bottom-0 w-0.5 bg-rose-500 z-30 pointer-events-none ${isScrubbing ? 'opacity-100' : 'opacity-90'
              }`}
          >
            <div className="w-3 h-3 -ml-[5px] bg-rose-500 rotate-45 -mt-1" />
          </div>
        </div>
      </div>

      {/* Blur Shape Picker Modal */}
      {showBlurModal && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-[#111827] border border-slate-700 rounded-xl w-full max-w-sm p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                <Droplets className="w-4 h-4 text-purple-400" /> Choose Blur Shape
              </h3>
              <button
                type="button"
                onClick={() => setShowBlurModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {BLUR_SHAPES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  title={s.label}
                  onClick={() => {
                    addBlurOverlay(s.id);
                    setStatusMessage(`Added ${s.label} Blur overlay!`);
                    setShowBlurModal(false);
                  }}
                  className="py-3 px-2 rounded-lg bg-slate-900 hover:bg-purple-600/30 border border-slate-700 hover:border-purple-400 text-purple-300 flex items-center justify-center cursor-pointer"
                >
                  <BlurShapeIcon shape={s.id} className="w-8 h-8" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Transition Picker Modal (from + button between clips) */}
      {transModalClipId && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-[#111827] border border-slate-700 rounded-xl w-full max-w-sm p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-indigo-400" /> Add Transition
              </h3>
              <button
                type="button"
                onClick={() => setTransModalClipId(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {TIMELINE_TRANSITIONS.map((tr) => (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => setTransType(tr.id)}
                  className={`py-2 px-2 rounded-lg border text-[11px] font-medium cursor-pointer ${transType === tr.id
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
                    }`}
                >
                  {tr.label}
                </button>
              ))}
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-400">Duration</span>
                <span className="font-mono text-white">{transDur.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={2.0}
                step={0.1}
                value={transDur}
                onChange={(e) => setTransDur(Number(e.target.value))}
                className="w-full accent-indigo-500"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  applyTransitionToAllClips({ type: transType, duration: transDur });
                  setStatusMessage(`Applied "${transType}" transition to all clips!`);
                  setTransModalClipId(null);
                }}
                className="px-3 py-2 rounded-lg bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/50 text-amber-300 font-semibold cursor-pointer"
              >
                Apply to All Clips
              </button>
              <button
                type="button"
                onClick={() => {
                  updateVideoClip(transModalClipId, {
                    transitionIn: { type: transType, duration: transDur },
                  });
                  setStatusMessage(`Applied "${transType}" transition`);
                  setTransModalClipId(null);
                }}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
