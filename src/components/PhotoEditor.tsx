import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Save,
  Undo2,
  Redo2,
  Download,
  Upload,
  Crop,
  Sliders,
  Wand2,
  Layers,
  PenTool,
  Eye,
  RotateCw,
  RotateCcw,
  FlipHorizontal,
  FlipVertical,
  Plus,
  Trash2,
  Type,
  Image as ImageIcon,
  X,
  Eraser,
  Highlighter,
} from 'lucide-react';
import { usePhotoStore } from '../store/usePhotoStore';
import {
  DEFAULT_PHOTO_ADJUSTMENTS,
  type PhotoBlurLayer,
  type PhotoDrawStroke,
} from '../types/photo';
import type { BlendMode } from '../types/editor';
import {
  ensurePhotoSegmentationMask,
  exportPhotoProject,
  renderPhotoProject,
} from '../engine/photoRenderer';
import { detectPrimaryFaceBox } from '../engine/aiVision';
import { BlurShapeIcon } from './BlurShapeIcon';
import { uid } from '../utils/mediaUtils';

interface PhotoEditorProps {
  onBackHome: () => void;
}

const PHOTO_FONTS = [
  'Inter',
  'Plus Jakarta Sans',
  'Montserrat',
  'Poppins',
  'Bebas Neue',
  'Oswald',
  'Anton',
  'Roboto',
  'Playfair Display',
  'Pacifico',
  'Lobster',
  'Dancing Script',
  'Permanent Marker',
  'Cinzel',
  'Raleway',
  'Merriweather',
  'Space Grotesk',
  'Bangers',
  'Abril Fatface',
  'JetBrains Mono',
];

const FILTER_PRESETS = [
  { id: 'none', label: 'Original' },
  { id: 'cinematic', label: 'Cinematic' },
  { id: 'warm', label: 'Warm' },
  { id: 'cool', label: 'Cool' },
  { id: 'vintage', label: 'Vintage' },
  { id: 'bw', label: 'B&W' },
  { id: 'vivid', label: 'Vivid' },
  { id: 'moody', label: 'Moody' },
  { id: 'matte', label: 'Matte' },
];

const BLUR_SHAPES: PhotoBlurLayer['shape'][] = [
  'square',
  'circle',
  'rounded',
  'heart',
  'star',
];

export const PhotoEditor: React.FC<PhotoEditorProps> = ({ onBackHome }) => {
  const project = usePhotoStore((s) => s.project);
  const mediaUrls = usePhotoStore((s) => s.mediaUrls);
  const selection = usePhotoStore((s) => s.selection);
  const past = usePhotoStore((s) => s.past);
  const future = usePhotoStore((s) => s.future);
  const isSaving = usePhotoStore((s) => s.isSaving);
  const lastSavedAt = usePhotoStore((s) => s.lastSavedAt);
  const statusMessage = usePhotoStore((s) => s.statusMessage);

  const closePhotoProject = usePhotoStore((s) => s.closePhotoProject);
  const persistPhotoProject = usePhotoStore((s) => s.persistPhotoProject);
  const renamePhotoProject = usePhotoStore((s) => s.renamePhotoProject);
  const setSelection = usePhotoStore((s) => s.setSelection);
  const setStatusMessage = usePhotoStore((s) => s.setStatusMessage);
  const undo = usePhotoStore((s) => s.undo);
  const redo = usePhotoStore((s) => s.redo);

  const importBasePhoto = usePhotoStore((s) => s.importBasePhoto);
  const importLayerPhoto = usePhotoStore((s) => s.importLayerPhoto);
  const importBgPhoto = usePhotoStore((s) => s.importBgPhoto);
  const updatePhotoState = usePhotoStore((s) => s.updatePhotoState);
  const addBlurLayer = usePhotoStore((s) => s.addBlurLayer);
  const updateBlurLayer = usePhotoStore((s) => s.updateBlurLayer);
  const addTextLayer = usePhotoStore((s) => s.addTextLayer);
  const updateTextLayer = usePhotoStore((s) => s.updateTextLayer);
  const updateImageLayer = usePhotoStore((s) => s.updateImageLayer);
  const addDrawStroke = usePhotoStore((s) => s.addDrawStroke);
  const undoDrawStroke = usePhotoStore((s) => s.undoDrawStroke);
  const clearDrawStrokes = usePhotoStore((s) => s.clearDrawStrokes);
  const deleteSelectedLayer = usePhotoStore((s) => s.deleteSelectedLayer);

  const [tab, setTab] = useState<'crop' | 'adjust' | 'smart' | 'layers' | 'brush'>('crop');
  const [showOriginal, setShowOriginal] = useState(false);
  const [brushTool, setBrushTool] = useState<'pen' | 'highlighter' | 'eraser'>('pen');
  const [brushColor, setBrushColor] = useState('#F43F5E');
  const [brushSize, setBrushSize] = useState(14);
  const [aiBusy, setAiBusy] = useState(false);

  const [showExport, setShowExport] = useState(false);
  const [exportFormat, setExportFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [exportQuality, setExportQuality] = useState(92);
  const [exportCustomSize, setExportCustomSize] = useState(false);
  const [exportW, setExportW] = useState(1080);
  const [exportH, setExportH] = useState(1080);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageMapRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const baseInputRef = useRef<HTMLInputElement | null>(null);
  const layerInputRef = useRef<HTMLInputElement | null>(null);
  const bgInputRef = useRef<HTMLInputElement | null>(null);
  const [loadedTick, setLoadedTick] = useState(0);

  // Preload all image elements
  useEffect(() => {
    if (!project) return;
    for (const [mId, url] of Object.entries(mediaUrls)) {
      if (!imageMapRef.current.has(mId)) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => setLoadedTick((t) => t + 1);
        img.src = url;
        imageMapRef.current.set(mId, img);
      }
    }
  }, [project, mediaUrls]);

  // Render photo canvas whenever state changes
  useEffect(() => {
    if (!project?.photoState || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    renderPhotoProject(ctx, project.photoState, imageMapRef.current, showOriginal);
  }, [project, showOriginal, loadedTick]);

  // Auto-save every 2s
  useEffect(() => {
    if (!project) return;
    const timer = setTimeout(() => {
      const thumb = project.mediaAssets.find((a) => a.thumbnailUrl)?.thumbnailUrl;
      void persistPhotoProject(thumb);
    }, 2000);
    return () => clearTimeout(timer);
  }, [project, persistPhotoProject]);

  // Toast timeout
  useEffect(() => {
    if (!statusMessage) return;
    const t = setTimeout(() => setStatusMessage(null), 3500);
    return () => clearTimeout(t);
  }, [statusMessage, setStatusMessage]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        usePhotoStore.getState().undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        usePhotoStore.getState().redo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        usePhotoStore.getState().deleteSelectedLayer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!project || !project.photoState) return null;
  const ps = project.photoState;

  const handleBack = async () => {
    const thumb = project.mediaAssets.find((a) => a.thumbnailUrl)?.thumbnailUrl;
    await persistPhotoProject(thumb);
    closePhotoProject();
    onBackHome();
  };

  const applyCropPreset = (ratioW: number, ratioH: number) => {
    const bw = ps.baseWidth || 1080;
    const bh = ps.baseHeight || 1080;
    const targetRatio = ratioW / ratioH;
    const baseRatio = bw / bh;
    let cw = 1;
    let ch = 1;
    if (baseRatio > targetRatio) {
      cw = targetRatio / baseRatio;
    } else {
      ch = baseRatio / targetRatio;
    }
    const newFrameW = Math.round(bw * cw);
    const newFrameH = Math.round(bh * ch);
    updatePhotoState({
      crop: { x: (1 - cw) / 2, y: (1 - ch) / 2, w: cw, h: ch },
      frameWidth: newFrameW,
      frameHeight: newFrameH,
    });
  };

  const handleDetectFace = async () => {
    if (!ps.baseMediaId) return;
    const img = imageMapRef.current.get(ps.baseMediaId);
    if (!img) return;
    setAiBusy(true);
    try {
      const box = await detectPrimaryFaceBox(img);
      updatePhotoState({
        faceLight: { ...ps.faceLight, enabled: true, detectedBox: box },
      });
      setStatusMessage(box ? 'Face detected & brightened!' : 'Applied center portrait light.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleToggleAiBgRemoval = async (enable: boolean) => {
    if (!enable) {
      updatePhotoState({ bgRemoval: { ...ps.bgRemoval, enabled: false } });
      return;
    }
    if (!ps.baseMediaId) return;
    const img = imageMapRef.current.get(ps.baseMediaId);
    if (!img) return;
    setAiBusy(true);
    setStatusMessage('Removing background with AI...');
    try {
      const ok = await ensurePhotoSegmentationMask(ps.baseMediaId, img);
      if (ok) {
        updatePhotoState({ bgRemoval: { ...ps.bgRemoval, enabled: true } });
        setStatusMessage('Background removed!');
      } else {
        setStatusMessage('Could not load AI background model.');
      }
    } finally {
      setAiBusy(false);
    }
  };

  const selectedBlur =
    selection?.kind === 'blur' ? ps.blurLayers.find((b) => b.id === selection.id) : undefined;
  const selectedText =
    selection?.kind === 'text' ? ps.textLayers.find((t) => t.id === selection.id) : undefined;
  const selectedImg =
    selection?.kind === 'image' ? ps.imageLayers.find((i) => i.id === selection.id) : undefined;

  return (
    <div className="h-screen w-screen bg-[#0B0F17] text-slate-100 flex flex-col overflow-hidden">
      <input
        ref={baseInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) void importBasePhoto(e.target.files[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={layerInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) void importLayerPhoto(e.target.files[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={bgInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) void importBgPhoto(e.target.files[0]);
          e.target.value = '';
        }}
      />

      {/* Top Header */}
      <header className="h-12 border-b border-slate-800 bg-[#0F1521] px-2 md:px-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => void handleBack()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Projects</span>
          </button>

          <input
            type="text"
            value={project.name}
            onChange={(e) => renamePhotoProject(e.target.value)}
            className="bg-transparent hover:bg-slate-900 focus:bg-slate-900 border border-transparent focus:border-indigo-500 rounded px-2 py-1 text-xs md:text-sm font-semibold text-white focus:outline-none w-28 sm:w-44 truncate"
          />

          <span className="text-[11px] text-slate-400 hidden md:inline">
            {isSaving
              ? 'Saving...'
              : lastSavedAt
              ? `Saved ${new Date(lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : 'Local'}
          </span>

          <button
            type="button"
            onClick={() => {
              const thumb = project.mediaAssets.find((a) => a.thumbnailUrl)?.thumbnailUrl;
              void persistPhotoProject(thumb);
            }}
            className="hidden md:inline-flex p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
            title="Save now"
          >
            <Save className="w-4 h-4" />
          </button>

          <div className="h-4 w-px bg-slate-700" />

          <button
            type="button"
            onClick={undo}
            disabled={past.length === 0}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded disabled:opacity-35 cursor-pointer"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={future.length === 0}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded disabled:opacity-35 cursor-pointer"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {ps.baseMediaId && (
            <button
              type="button"
              onPointerDown={() => setShowOriginal(true)}
              onPointerUp={() => setShowOriginal(false)}
              onPointerLeave={() => setShowOriginal(false)}
              title="Hold to compare Before / After"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-amber-300 border border-slate-700 cursor-pointer select-none"
            >
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{showOriginal ? 'Original' : 'Compare'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => baseInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-cyan-300 border border-slate-700 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{ps.baseMediaId ? 'Replace Photo' : 'Open Photo'}</span>
          </button>

          <button
            type="button"
            disabled={!ps.baseMediaId}
            onClick={() => {
              setExportW(ps.frameWidth);
              setExportH(ps.frameHeight);
              setShowExport(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-xs font-semibold text-white cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
        {/* Center Interactive Photo Canvas */}
        <div className="flex-1 bg-white flex items-center justify-center p-3 min-h-0 overflow-hidden relative">
          {!ps.baseMediaId ? (
            <div className="text-center p-6 bg-[#0F1521] border border-slate-800 rounded-xl max-w-sm">
              <ImageIcon className="w-10 h-10 text-cyan-400 mx-auto mb-3" />
              <h2 className="text-base font-bold text-white">Open a Photo to Edit</h2>
              <p className="text-xs text-slate-400 mt-1 mb-4">
                Your edits auto-save locally so you can return anytime.
              </p>
              <button
                type="button"
                onClick={() => baseInputRef.current?.click()}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white cursor-pointer"
              >
                Choose Photo from Device
              </button>
            </div>
          ) : (
            <div
              className="relative shadow-xl flex items-center justify-center h-full"
              style={{
                aspectRatio: `${ps.frameWidth} / ${ps.frameHeight}`,
                maxWidth: '100%',
                maxHeight: '100%',
                backgroundImage:
                  ps.bgRemoval.enabled && ps.bgRemoval.mode === 'transparent'
                    ? 'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)'
                    : undefined,
                backgroundSize: '20px 20px',
                backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
              }}
            >
              <canvas
                ref={canvasRef}
                width={ps.frameWidth}
                height={ps.frameHeight}
                onPointerDown={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                  const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));

                  // Brush Drawing Mode
                  if (tab === 'brush') {
                    const strokeId = uid('stroke');
                    const points: { x: number; y: number }[] = [{ x: normX, y: normY }];
                    const newStroke: PhotoDrawStroke = {
                      id: strokeId,
                      tool: brushTool,
                      color: brushColor,
                      size: brushSize,
                      points,
                    };
                    addDrawStroke(newStroke);

                    const onMove = (ev: PointerEvent) => {
                      const nx = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
                      const ny = Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)));
                      points.push({ x: nx, y: ny });
                      const current = usePhotoStore.getState().project?.photoState;
                      if (current) {
                        const updated = current.drawStrokes.map((s) =>
                          s.id === strokeId ? { ...s, points: [...points] } : s
                        );
                        updatePhotoState({ drawStrokes: updated }, false);
                      }
                    };
                    const onUp = () => {
                      window.removeEventListener('pointermove', onMove);
                      window.removeEventListener('pointerup', onUp);
                    };
                    window.addEventListener('pointermove', onMove);
                    window.addEventListener('pointerup', onUp);
                    return;
                  }

                  // Drag Text / Blur / Image Layers
                  const pctX = normX * 100;
                  const pctY = normY * 100;

                  const dragLayer = (
                    kind: 'text' | 'blur' | 'image',
                    id: string,
                    ox: number,
                    oy: number
                  ) => {
                    setSelection({ kind, id });
                    const sx = e.clientX;
                    const sy = e.clientY;
                    const onMove = (ev: PointerEvent) => {
                      const dx = ((ev.clientX - sx) / Math.max(1, rect.width)) * 100;
                      const dy = ((ev.clientY - sy) / Math.max(1, rect.height)) * 100;
                      const nx = Math.max(0, Math.min(100, Math.round(ox + dx)));
                      const ny = Math.max(0, Math.min(100, Math.round(oy + dy)));
                      if (kind === 'text') updateTextLayer(id, { x: nx, y: ny }, false);
                      if (kind === 'blur') updateBlurLayer(id, { x: nx, y: ny }, false);
                      if (kind === 'image') updateImageLayer(id, { x: nx, y: ny }, false);
                    };
                    const onUp = () => {
                      window.removeEventListener('pointermove', onMove);
                      window.removeEventListener('pointerup', onUp);
                    };
                    window.addEventListener('pointermove', onMove);
                    window.addEventListener('pointerup', onUp);
                  };

                  const hitTxt = [...ps.textLayers]
                    .reverse()
                    .find((t) => Math.abs(pctX - t.x) < 22 && Math.abs(pctY - t.y) < 12);
                  if (hitTxt) {
                    dragLayer('text', hitTxt.id, hitTxt.x, hitTxt.y);
                    return;
                  }

                  const hitBlur = [...ps.blurLayers]
                    .reverse()
                    .find(
                      (b) =>
                        Math.abs(pctX - b.x) < Math.max(10, b.width / 2) &&
                        Math.abs(pctY - b.y) < Math.max(10, b.height / 2)
                    );
                  if (hitBlur) {
                    dragLayer('blur', hitBlur.id, hitBlur.x, hitBlur.y);
                    return;
                  }

                  const hitImg = [...ps.imageLayers]
                    .reverse()
                    .find(
                      (im) =>
                        Math.abs(pctX - im.x) < Math.max(12, im.width / 2) &&
                        Math.abs(pctY - im.y) < Math.max(12, im.width / 2)
                    );
                  if (hitImg) {
                    dragLayer('image', hitImg.id, hitImg.x, hitImg.y);
                    return;
                  }

                  setSelection(null);
                }}
                className={`w-full h-full object-contain block touch-none ${
                  tab === 'brush' ? 'cursor-crosshair' : 'cursor-pointer'
                }`}
              />

              {/* Black dashed outline for selected Blur */}
              {selectedBlur && (
                <div
                  style={{
                    left: `${selectedBlur.x}%`,
                    top: `${selectedBlur.y}%`,
                    width: `${selectedBlur.width}%`,
                    height: `${selectedBlur.height}%`,
                    transform: `translate(-50%, -50%) rotate(${selectedBlur.rotation}deg)`,
                  }}
                  className="absolute border-2 border-dashed border-black pointer-events-none"
                />
              )}
            </div>
          )}
        </div>

        {/* Right Tool Panel */}
        <aside className="w-full md:w-80 h-64 md:h-auto border-t md:border-t-0 md:border-l border-slate-800 bg-[#0F1521] flex flex-col shrink-0 min-h-0">
          {/* 5 Tabs */}
          <div className="grid grid-cols-5 border-b border-slate-800 bg-[#0B0F17] shrink-0">
            {[
              { id: 'crop', icon: Crop, label: 'Crop' },
              { id: 'adjust', icon: Sliders, label: 'Adjust' },
              { id: 'smart', icon: Wand2, label: 'AI/Blur' },
              { id: 'layers', icon: Layers, label: 'Layers' },
              { id: 'brush', icon: PenTool, label: 'Brush' },
            ].map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id as typeof tab)}
                  className={`py-2 flex flex-col items-center gap-1 text-[10px] font-medium border-b-2 cursor-pointer ${
                    active
                      ? 'border-indigo-500 text-indigo-400 bg-[#0F1521]'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5 text-xs">
            {/* TAB 1: CROP, ROTATE & FRAME */}
            {tab === 'crop' && (
              <>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-semibold text-slate-300">Crop Presets</span>
                    <button
                      type="button"
                      onClick={() =>
                        updatePhotoState({
                          crop: { x: 0, y: 0, w: 1, h: 1 },
                          frameWidth: ps.baseWidth,
                          frameHeight: ps.baseHeight,
                          rotation: 0,
                          flipH: false,
                          flipV: false,
                          fitMode: 'contain',
                        })
                      }
                      className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset All
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyCropPreset(ps.baseWidth, ps.baseHeight)}
                      className="py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] cursor-pointer"
                    >
                      Original
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCropPreset(1, 1)}
                      className="py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] cursor-pointer"
                    >
                      1:1 Square
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCropPreset(4, 5)}
                      className="py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] cursor-pointer"
                    >
                      4:5 IG
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCropPreset(9, 16)}
                      className="py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] cursor-pointer"
                    >
                      9:16 Story
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCropPreset(16, 9)}
                      className="py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] cursor-pointer"
                    >
                      16:9 YT
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCropPreset(4, 3)}
                      className="py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] cursor-pointer"
                    >
                      4:3
                    </button>
                  </div>
                </div>

                {/* Freeform Crop */}
                <div className="border-t border-slate-800 pt-2.5 space-y-2">
                  <span className="font-semibold text-slate-300">Freeform Crop</span>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-slate-400 mb-0.5">Left ({Math.round(ps.crop.x * 100)}%)</label>
                      <input
                        type="range"
                        min={0}
                        max={0.85}
                        step={0.01}
                        value={ps.crop.x}
                        onChange={(e) => {
                          const x = Number(e.target.value);
                          updatePhotoState({
                            crop: { ...ps.crop, x, w: Math.min(ps.crop.w, 1 - x) },
                          });
                        }}
                        className="w-full accent-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-0.5">Top ({Math.round(ps.crop.y * 100)}%)</label>
                      <input
                        type="range"
                        min={0}
                        max={0.85}
                        step={0.01}
                        value={ps.crop.y}
                        onChange={(e) => {
                          const y = Number(e.target.value);
                          updatePhotoState({
                            crop: { ...ps.crop, y, h: Math.min(ps.crop.h, 1 - y) },
                          });
                        }}
                        className="w-full accent-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-0.5">Width ({Math.round(ps.crop.w * 100)}%)</label>
                      <input
                        type="range"
                        min={0.1}
                        max={1 - ps.crop.x}
                        step={0.01}
                        value={ps.crop.w}
                        onChange={(e) =>
                          updatePhotoState({ crop: { ...ps.crop, w: Number(e.target.value) } })
                        }
                        className="w-full accent-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-0.5">Height ({Math.round(ps.crop.h * 100)}%)</label>
                      <input
                        type="range"
                        min={0.1}
                        max={1 - ps.crop.y}
                        step={0.01}
                        value={ps.crop.h}
                        onChange={(e) =>
                          updatePhotoState({ crop: { ...ps.crop, h: Number(e.target.value) } })
                        }
                        className="w-full accent-indigo-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Rotate & Flip */}
                <div className="border-t border-slate-800 pt-2.5 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Rotation</span>
                    <span className="font-mono text-white">{ps.rotation}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={ps.rotation}
                    onChange={(e) => updatePhotoState({ rotation: Number(e.target.value) })}
                    onDoubleClick={() => updatePhotoState({ rotation: 0 })}
                    className="w-full accent-indigo-500"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updatePhotoState({ flipH: !ps.flipH })}
                      className={`flex-1 py-1.5 rounded border flex items-center justify-center gap-1 cursor-pointer ${
                        ps.flipH
                          ? 'bg-indigo-600/30 border-indigo-500 text-indigo-300'
                          : 'bg-slate-900 border-slate-700 text-slate-300'
                      }`}
                    >
                      <FlipHorizontal className="w-3.5 h-3.5" /> Flip H
                    </button>
                    <button
                      type="button"
                      onClick={() => updatePhotoState({ flipV: !ps.flipV })}
                      className={`flex-1 py-1.5 rounded border flex items-center justify-center gap-1 cursor-pointer ${
                        ps.flipV
                          ? 'bg-indigo-600/30 border-indigo-500 text-indigo-300'
                          : 'bg-slate-900 border-slate-700 text-slate-300'
                      }`}
                    >
                      <FlipVertical className="w-3.5 h-3.5" /> Flip V
                    </button>
                    <button
                      type="button"
                      onClick={() => updatePhotoState({ rotation: (ps.rotation + 90) % 360 })}
                      className="px-2.5 py-1.5 rounded border bg-slate-900 border-slate-700 text-slate-300 cursor-pointer"
                      title="Rotate 90°"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Frame Fit Mode */}
                <div className="border-t border-slate-800 pt-2.5 space-y-2">
                  <span className="font-semibold text-slate-300">Frame Fit</span>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        ['contain', 'Fit'],
                        ['cover', 'Fill'],
                        ['blur-bg', 'Blur BG'],
                        ['color-bg', 'Color BG'],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updatePhotoState({ fitMode: m })}
                        className={`py-1.5 rounded border text-[10px] font-medium cursor-pointer ${
                          ps.fitMode === m
                            ? 'bg-indigo-600 border-indigo-500 text-white'
                            : 'bg-slate-900 border-slate-700 text-slate-300'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {ps.fitMode === 'color-bg' && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Frame Color</span>
                      <input
                        type="color"
                        value={ps.frameBgColor}
                        onChange={(e) => updatePhotoState({ frameBgColor: e.target.value })}
                        className="w-16 h-6 bg-slate-900 border border-slate-700 rounded cursor-pointer"
                      />
                    </div>
                  )}
                </div>
              </>
            )}

            {/* TAB 2: COLOR, LIGHT & FILTERS */}
            {tab === 'adjust' && (
              <>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-semibold text-slate-300">Filter Presets</span>
                    <button
                      type="button"
                      onClick={() =>
                        updatePhotoState({ adjustments: { ...DEFAULT_PHOTO_ADJUSTMENTS } })
                      }
                      className="text-[11px] text-indigo-400 hover:underline cursor-pointer"
                    >
                      Reset All
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {FILTER_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          updatePhotoState({
                            adjustments: { ...ps.adjustments, preset: p.id },
                          })
                        }
                        className={`py-1.5 rounded border text-[11px] font-medium cursor-pointer ${
                          ps.adjustments.preset === p.id
                            ? 'bg-indigo-600 border-indigo-400 text-white'
                            : 'bg-slate-900 border-slate-700 text-slate-300'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {(
                  [
                    ['brightness', 'Brightness', -100, 100],
                    ['contrast', 'Contrast', -100, 100],
                    ['saturation', 'Saturation', -100, 100],
                    ['exposure', 'Exposure', -100, 100],
                    ['highlights', 'Highlights', -100, 100],
                    ['shadows', 'Shadows', -100, 100],
                    ['temperature', 'Temperature', -100, 100],
                    ['sharpness', 'Sharpness', 0, 100],
                    ['vignette', 'Vignette', 0, 100],
                    ['blur', 'Blur', 0, 20],
                    ['grain', 'Grain', 0, 100],
                  ] as const
                ).map(([key, label, min, max]) => (
                  <div key={key}>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-slate-400">{label}</span>
                      <span className="font-mono text-white">{ps.adjustments[key]}</span>
                    </div>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      value={ps.adjustments[key]}
                      onChange={(e) =>
                        updatePhotoState({
                          adjustments: {
                            ...ps.adjustments,
                            [key]: Number(e.target.value),
                          },
                        })
                      }
                      onDoubleClick={() =>
                        updatePhotoState({
                          adjustments: {
                            ...ps.adjustments,
                            [key]: 0,
                          },
                        })
                      }
                      title="Double-click to reset to 0"
                      className="w-full accent-indigo-500"
                    />
                  </div>
                ))}

                {/* Smart Face Brightness */}
                <div className="border-t border-slate-800 pt-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">Smart Face Brightness</span>
                    <input
                      type="checkbox"
                      checked={ps.faceLight.enabled}
                      onChange={(e) =>
                        updatePhotoState({
                          faceLight: { ...ps.faceLight, enabled: e.target.checked },
                        })
                      }
                      className="accent-indigo-500"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => void handleDetectFace()}
                    className="w-full py-1.5 px-2.5 rounded bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/50 text-indigo-300 font-medium cursor-pointer"
                  >
                    {aiBusy ? 'Detecting Face...' : 'Auto-Detect Face & Brighten'}
                  </button>
                  {ps.faceLight.enabled && (
                    <div>
                      <label className="block text-slate-400 mb-0.5">
                        Intensity ({ps.faceLight.intensity}%)
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={ps.faceLight.intensity}
                        onChange={(e) =>
                          updatePhotoState({
                            faceLight: { ...ps.faceLight, intensity: Number(e.target.value) },
                          })
                        }
                        onDoubleClick={() =>
                          updatePhotoState({
                            faceLight: { ...ps.faceLight, intensity: 40 },
                          })
                        }
                        className="w-full accent-indigo-500"
                      />
                    </div>
                  )}
                </div>
              </>
            )}

            {/* TAB 3: AI BACKGROUND REMOVAL & SHAPE BLUR */}
            {tab === 'smart' && (
              <>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">Auto Remove Background (AI)</span>
                    <input
                      type="checkbox"
                      checked={ps.bgRemoval.enabled}
                      disabled={aiBusy}
                      onChange={(e) => void handleToggleAiBgRemoval(e.target.checked)}
                      className="accent-cyan-500"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => void handleToggleAiBgRemoval(!ps.bgRemoval.enabled)}
                    className="w-full py-2 px-3 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/50 text-cyan-300 font-semibold cursor-pointer"
                  >
                    {aiBusy
                      ? 'Processing AI Cutout...'
                      : ps.bgRemoval.enabled
                      ? 'Restore Original Background'
                      : 'Remove Background (AI)'}
                  </button>

                  {ps.bgRemoval.enabled && (
                    <div className="space-y-2 pt-1">
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            ['transparent', 'Transparent'],
                            ['color', 'Solid Color'],
                            ['gradient', 'Gradient'],
                            ['image', 'Custom Photo'],
                          ] as const
                        ).map(([m, label]) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              if (m === 'image' && !ps.bgRemoval.bgMediaId) {
                                bgInputRef.current?.click();
                              } else {
                                updatePhotoState({
                                  bgRemoval: { ...ps.bgRemoval, mode: m },
                                });
                              }
                            }}
                            className={`py-1.5 rounded border text-[11px] cursor-pointer ${
                              ps.bgRemoval.mode === m
                                ? 'bg-cyan-600 text-white border-cyan-500'
                                : 'bg-slate-900 text-slate-300 border-slate-700'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {ps.bgRemoval.mode === 'color' && (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">BG Color</span>
                          <input
                            type="color"
                            value={ps.bgRemoval.bgColor}
                            onChange={(e) =>
                              updatePhotoState({
                                bgRemoval: { ...ps.bgRemoval, bgColor: e.target.value },
                              })
                            }
                            className="w-16 h-6 bg-slate-900 border border-slate-700 rounded cursor-pointer"
                          />
                        </div>
                      )}
                      {ps.bgRemoval.mode === 'gradient' && (
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="color"
                            value={ps.bgRemoval.gradientStart}
                            onChange={(e) =>
                              updatePhotoState({
                                bgRemoval: { ...ps.bgRemoval, gradientStart: e.target.value },
                              })
                            }
                            className="w-full h-7 bg-slate-900 border border-slate-700 rounded cursor-pointer"
                          />
                          <input
                            type="color"
                            value={ps.bgRemoval.gradientEnd}
                            onChange={(e) =>
                              updatePhotoState({
                                bgRemoval: { ...ps.bgRemoval, gradientEnd: e.target.value },
                              })
                            }
                            className="w-full h-7 bg-slate-900 border border-slate-700 rounded cursor-pointer"
                          />
                        </div>
                      )}
                      {ps.bgRemoval.mode === 'image' && (
                        <button
                          type="button"
                          onClick={() => bgInputRef.current?.click()}
                          className="w-full py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 cursor-pointer"
                        >
                          Choose Background Image
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Shape Blur */}
                <div className="border-t border-slate-800 pt-3 space-y-2.5">
                  <p className="font-semibold text-slate-200">Add Shape Blur (Drag on Photo)</p>
                  <div className="grid grid-cols-5 gap-1.5">
                    {BLUR_SHAPES.map((s) => (
                      <button
                        key={s}
                        type="button"
                        title={`Add ${s} blur`}
                        onClick={() => addBlurLayer(s)}
                        className="py-2 rounded bg-slate-900 hover:bg-purple-600/30 border border-slate-700 hover:border-purple-400 text-purple-300 flex items-center justify-center cursor-pointer"
                      >
                        <BlurShapeIcon shape={s} className="w-5 h-5" />
                      </button>
                    ))}
                  </div>

                  {selectedBlur && (
                    <div className="space-y-2 pt-2 border-t border-slate-800">
                      <div className="flex items-center justify-between">
                        <span className="text-purple-300 font-semibold capitalize">
                          Selected: {selectedBlur.shape} Blur
                        </span>
                        <button
                          type="button"
                          onClick={deleteSelectedLayer}
                          className="text-rose-400 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-0.5">
                          Blur Strength ({selectedBlur.blurAmount}px)
                        </label>
                        <input
                          type="range"
                          min={2}
                          max={50}
                          value={selectedBlur.blurAmount}
                          onChange={(e) =>
                            updateBlurLayer(selectedBlur.id, { blurAmount: Number(e.target.value) })
                          }
                          onDoubleClick={() => updateBlurLayer(selectedBlur.id, { blurAmount: 20 })}
                          className="w-full accent-purple-500"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-slate-400 mb-0.5">
                            Width ({selectedBlur.width}%)
                          </label>
                          <input
                            type="range"
                            min={5}
                            max={100}
                            value={selectedBlur.width}
                            onChange={(e) =>
                              updateBlurLayer(selectedBlur.id, { width: Number(e.target.value) })
                            }
                            className="w-full accent-purple-500"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-0.5">
                            Height ({selectedBlur.height}%)
                          </label>
                          <input
                            type="range"
                            min={5}
                            max={100}
                            value={selectedBlur.height}
                            onChange={(e) =>
                              updateBlurLayer(selectedBlur.id, { height: Number(e.target.value) })
                            }
                            className="w-full accent-purple-500"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* TAB 4: PHOTO LAYERS & RICH TEXT */}
            {tab === 'layers' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => layerInputRef.current?.click()}
                    className="py-2 px-2 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/50 text-cyan-300 font-semibold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Photo
                  </button>
                  <button
                    type="button"
                    onClick={addTextLayer}
                    className="py-2 px-2 rounded-lg bg-violet-600/25 hover:bg-violet-600/40 border border-violet-500/50 text-violet-300 font-semibold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Type className="w-3.5 h-3.5" /> Add Text
                  </button>
                </div>

                {/* Selected Image/Sticker Layer Controls */}
                {selectedImg && (
                  <div className="border-t border-slate-800 pt-2.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-cyan-300 truncate">
                        Layer: {selectedImg.name}
                      </span>
                      <button
                        type="button"
                        onClick={deleteSelectedLayer}
                        className="text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-0.5">
                        Size ({selectedImg.width}%)
                      </label>
                      <input
                        type="range"
                        min={5}
                        max={100}
                        value={selectedImg.width}
                        onChange={(e) =>
                          updateImageLayer(selectedImg.id, { width: Number(e.target.value) })
                        }
                        onDoubleClick={() => updateImageLayer(selectedImg.id, { width: 35 })}
                        className="w-full accent-cyan-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-0.5">
                        Opacity ({selectedImg.opacity}%)
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={selectedImg.opacity}
                        onChange={(e) =>
                          updateImageLayer(selectedImg.id, { opacity: Number(e.target.value) })
                        }
                        onDoubleClick={() => updateImageLayer(selectedImg.id, { opacity: 100 })}
                        className="w-full accent-cyan-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-0.5">
                        Rotation ({selectedImg.rotation}°)
                      </label>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        value={selectedImg.rotation}
                        onChange={(e) =>
                          updateImageLayer(selectedImg.id, { rotation: Number(e.target.value) })
                        }
                        onDoubleClick={() => updateImageLayer(selectedImg.id, { rotation: 0 })}
                        className="w-full accent-cyan-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-0.5">Blend Mode</label>
                      <select
                        value={selectedImg.blendMode}
                        onChange={(e) =>
                          updateImageLayer(selectedImg.id, {
                            blendMode: e.target.value as BlendMode,
                          })
                        }
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-white"
                      >
                        <option value="source-over">Normal</option>
                        <option value="multiply">Multiply</option>
                        <option value="screen">Screen</option>
                        <option value="overlay">Overlay</option>
                        <option value="lighten">Lighten</option>
                        <option value="darken">Darken</option>
                      </select>
                    </div>
                  </div>
                )}

                {/* Selected Text Layer Controls */}
                {selectedText && (
                  <div className="border-t border-slate-800 pt-2.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-violet-300">Text Settings</span>
                      <button
                        type="button"
                        onClick={deleteSelectedLayer}
                        className="text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={selectedText.text}
                      onChange={(e) => updateTextLayer(selectedText.id, { text: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-white focus:outline-none focus:border-indigo-500"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-slate-400 mb-0.5">Font</label>
                        <select
                          value={selectedText.fontFamily}
                          onChange={(e) =>
                            updateTextLayer(selectedText.id, { fontFamily: e.target.value })
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"
                        >
                          {PHOTO_FONTS.map((f) => (
                            <option key={f} value={f}>
                              {f}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-0.5">Text Color</label>
                        <input
                          type="color"
                          value={selectedText.color}
                          onChange={(e) =>
                            updateTextLayer(selectedText.id, { color: e.target.value })
                          }
                          className="w-full h-7 bg-slate-900 border border-slate-700 rounded cursor-pointer"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-slate-400 mb-0.5">
                          Size ({selectedText.fontSize}px)
                        </label>
                        <input
                          type="range"
                          min={16}
                          max={200}
                          value={selectedText.fontSize}
                          onChange={(e) =>
                            updateTextLayer(selectedText.id, { fontSize: Number(e.target.value) })
                          }
                          className="w-full accent-violet-500"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-0.5">
                          Border ({selectedText.strokeWidth}px)
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={20}
                          value={selectedText.strokeWidth}
                          onChange={(e) =>
                            updateTextLayer(selectedText.id, {
                              strokeWidth: Number(e.target.value),
                            })
                          }
                          className="w-full accent-violet-500"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-slate-400 mb-0.5">
                          BG Pill ({selectedText.bgOpacity}%)
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={selectedText.bgOpacity}
                          onChange={(e) =>
                            updateTextLayer(selectedText.id, { bgOpacity: Number(e.target.value) })
                          }
                          className="w-full accent-violet-500"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-0.5">BG Color</label>
                        <input
                          type="color"
                          value={selectedText.bgColor}
                          onChange={(e) =>
                            updateTextLayer(selectedText.id, { bgColor: e.target.value })
                          }
                          className="w-full h-7 bg-slate-900 border border-slate-700 rounded cursor-pointer"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Layer List */}
                <div className="border-t border-slate-800 pt-2.5 space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-400">
                    All Layers ({ps.imageLayers.length + ps.textLayers.length + ps.blurLayers.length})
                  </p>
                  {ps.textLayers.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelection({ kind: 'text', id: t.id })}
                      className={`w-full text-left px-2.5 py-1.5 rounded border flex items-center justify-between cursor-pointer ${
                        selection?.id === t.id
                          ? 'bg-violet-600/25 border-violet-500 text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-300'
                      }`}
                    >
                      <span className="truncate">Text: {t.text}</span>
                    </button>
                  ))}
                  {ps.imageLayers.map((im) => (
                    <button
                      key={im.id}
                      type="button"
                      onClick={() => setSelection({ kind: 'image', id: im.id })}
                      className={`w-full text-left px-2.5 py-1.5 rounded border flex items-center justify-between cursor-pointer ${
                        selection?.id === im.id
                          ? 'bg-cyan-600/25 border-cyan-500 text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-300'
                      }`}
                    >
                      <span className="truncate">Photo: {im.name}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* TAB 5: BRUSH / DRAW TOOL */}
            {tab === 'brush' && (
              <div className="space-y-3">
                <p className="text-[11px] text-slate-400">
                  Draw directly on the photo canvas with your mouse or finger.
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBrushTool('pen')}
                    className={`py-2 rounded border flex flex-col items-center gap-1 cursor-pointer ${
                      brushTool === 'pen'
                        ? 'bg-indigo-600 border-indigo-400 text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-300'
                    }`}
                  >
                    <PenTool className="w-3.5 h-3.5" /> Pen
                  </button>
                  <button
                    type="button"
                    onClick={() => setBrushTool('highlighter')}
                    className={`py-2 rounded border flex flex-col items-center gap-1 cursor-pointer ${
                      brushTool === 'highlighter'
                        ? 'bg-indigo-600 border-indigo-400 text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-300'
                    }`}
                  >
                    <Highlighter className="w-3.5 h-3.5" /> Highlight
                  </button>
                  <button
                    type="button"
                    onClick={() => setBrushTool('eraser')}
                    className={`py-2 rounded border flex flex-col items-center gap-1 cursor-pointer ${
                      brushTool === 'eraser'
                        ? 'bg-indigo-600 border-indigo-400 text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-300'
                    }`}
                  >
                    <Eraser className="w-3.5 h-3.5" /> Eraser
                  </button>
                </div>

                {brushTool !== 'eraser' && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Brush Color</span>
                    <input
                      type="color"
                      value={brushColor}
                      onChange={(e) => setBrushColor(e.target.value)}
                      className="w-20 h-7 bg-slate-900 border border-slate-700 rounded cursor-pointer"
                    />
                  </div>
                )}

                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-slate-400">Brush Size</span>
                    <span className="font-mono text-white">{brushSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={80}
                    value={brushSize}
                    onChange={(e) => setBrushSize(Number(e.target.value))}
                    onDoubleClick={() => setBrushSize(14)}
                    className="w-full accent-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2">
                  <button
                    type="button"
                    disabled={ps.drawStrokes.length === 0}
                    onClick={undoDrawStroke}
                    className="py-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 cursor-pointer"
                  >
                    Undo Stroke
                  </button>
                  <button
                    type="button"
                    disabled={ps.drawStrokes.length === 0}
                    onClick={clearDrawStrokes}
                    className="py-1.5 rounded bg-slate-800 hover:bg-rose-900/50 disabled:opacity-40 border border-slate-700 text-rose-300 cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Status Toast */}
      {statusMessage && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 bg-slate-900 border border-indigo-500/60 text-slate-100 text-xs font-medium px-4 py-2 rounded-lg shadow-lg z-40">
          {statusMessage}
        </div>
      )}

      {/* Export Modal */}
      {showExport && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4">
          <div className="bg-[#111827] border border-slate-700 rounded-xl w-full max-w-md overflow-hidden text-xs">
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Download className="w-4 h-4 text-indigo-400" /> Export Photo
              </h3>
              <button
                type="button"
                onClick={() => setShowExport(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-slate-400 mb-1.5">Format</label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['png', 'PNG (Lossless)'],
                      ['jpeg', 'JPEG'],
                      ['webp', 'WebP'],
                    ] as const
                  ).map(([fmt, label]) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setExportFormat(fmt)}
                      className={`py-2 rounded-lg border font-medium cursor-pointer ${
                        exportFormat === fmt
                          ? 'bg-indigo-600 border-indigo-400 text-white'
                          : 'bg-slate-900 border-slate-700 text-slate-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {exportFormat !== 'png' && (
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-slate-400">Quality</span>
                    <span className="font-mono text-white">{exportQuality}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={exportQuality}
                    onChange={(e) => setExportQuality(Number(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>
              )}

              <div>
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer mb-2">
                  <input
                    type="checkbox"
                    checked={exportCustomSize}
                    onChange={(e) => setExportCustomSize(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  Custom Export Size (Default: {ps.frameWidth}×{ps.frameHeight})
                </label>
                {exportCustomSize && (
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="number"
                      min={100}
                      max={6000}
                      value={exportW}
                      onChange={(e) => setExportW(Number(e.target.value))}
                      className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-white"
                      placeholder="Width"
                    />
                    <input
                      type="number"
                      min={100}
                      max={6000}
                      value={exportH}
                      onChange={(e) => setExportH(Number(e.target.value))}
                      className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-white"
                      placeholder="Height"
                    />
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowExport(false)}
                  className="px-4 py-2 rounded-lg text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const outW = exportCustomSize ? Math.max(100, exportW) : ps.frameWidth;
                    const outH = exportCustomSize ? Math.max(100, exportH) : ps.frameHeight;
                    void exportPhotoProject(
                      project.name,
                      ps,
                      imageMapRef.current,
                      exportFormat,
                      exportQuality / 100,
                      outW,
                      outH
                    );
                    setShowExport(false);
                  }}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer"
                >
                  Download {exportFormat.toUpperCase()}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
