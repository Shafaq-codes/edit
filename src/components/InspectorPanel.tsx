import React, { useState } from 'react';
import {
  Sliders,
  Volume2,
  Gauge,
  Sparkles,
  Wand2,
  Type,
  Activity,
  FlipHorizontal,
  FlipVertical,
  RotateCw,
  RotateCcw,
  Minus,
  Plus,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import {
  DEFAULT_COLOR_GRADING,
  type BlendMode,
  type BlurShape,
  type SpeedCurvePoint,
  type TextAnimationType,
} from '../types/editor';
import { detectPrimaryFaceBox } from '../engine/aiVision';
import { analyzeVideoStabilization } from '../engine/stabilizer';
import { detectBeatsFromBlob } from '../engine/beatDetector';
import { buildSmoothSlowMoCache, hasSmoothSlowMoCache } from '../engine/slowMoCache';
import type { MediaElementCache } from '../engine/compositor';
import { computeCurveDuration, SpeedCurveEditor } from './SpeedCurveEditor';
import { BlurShapeIcon } from './BlurShapeIcon';

const GOOGLE_FONTS = [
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

const TEXT_ANIMATIONS: { id: TextAnimationType; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'fade', label: 'Fade In' },
  { id: 'pop', label: 'Pop' },
  { id: 'slide-up', label: 'Slide Up' },
  { id: 'slide-down', label: 'Slide Down' },
  { id: 'slide-left', label: 'Slide Left' },
  { id: 'typewriter', label: 'Typewriter' },
  { id: 'bounce', label: 'Bounce' },
];

const SPEED_CURVE_PRESETS: { label: string; points: SpeedCurvePoint[] }[] = [
  { label: 'Normal (1x)', points: [] },
  {
    label: 'Smooth Slow-Mo',
    points: [
      { t: 0, speed: 1.15 },
      { t: 0.16, speed: 1.0 },
      { t: 0.28, speed: 0.25 },
      { t: 1, speed: 0.25 },
    ],
  },
];

interface StepperSliderProps {
  label: string;
  valueText: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  onChange: (val: number) => void;
}

const StepperSlider: React.FC<StepperSliderProps> = ({
  label,
  valueText,
  value,
  min,
  max,
  step = 1,
  defaultValue,
  onChange,
}) => {
  const clamp = (v: number) => Math.max(min, Math.min(max, Number(v.toFixed(2))));
  return (
    <div>
      <div className="flex justify-between items-center mb-1">
        <span className="text-slate-400">{label}</span>
        <span className="font-mono text-white text-[11px]">{valueText}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onChange(clamp(value - step))}
          className="w-6 h-6 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          title={`Decrease ${label}`}
        >
          <Minus className="w-3 h-3" />
        </button>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          onDoubleClick={() => {
            if (defaultValue !== undefined) onChange(defaultValue);
          }}
          title={defaultValue !== undefined ? 'Double-click to reset' : undefined}
          className="flex-1 min-w-0 accent-indigo-500"
        />
        <button
          type="button"
          onClick={() => onChange(clamp(value + step))}
          className="w-6 h-6 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          title={`Increase ${label}`}
        >
          <Plus className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};

interface InspectorPanelProps {
  cacheRef: React.MutableRefObject<MediaElementCache>;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({ cacheRef }) => {
  const project = useEditorStore((s) => s.project);
  const selection = useEditorStore((s) => s.selection);
  const playhead = useEditorStore((s) => s.playhead);
  const mediaUrls = useEditorStore((s) => s.mediaUrls);
  const mediaBlobs = useEditorStore((s) => s.mediaBlobs);

  const updateVideoClipAction = useEditorStore((s) => s.updateVideoClip);
  const updateOverlayClip = useEditorStore((s) => s.updateOverlayClip);
  const setPlayhead = useEditorStore((s) => s.setPlayhead);
  const updateAudioClip = useEditorStore((s) => s.updateAudioClip);
  const updateTextOverlay = useEditorStore((s) => s.updateTextOverlay);
  const updateImageOverlay = useEditorStore((s) => s.updateImageOverlay);
  const updateBlurOverlay = useEditorStore((s) => s.updateBlurOverlay);
  const setBeatMarkers = useEditorStore((s) => s.setBeatMarkers);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);

  const [tab, setTab] = useState<'basic' | 'audio' | 'speed' | 'color' | 'smart'>('basic');
  const [speedMode, setSpeedMode] = useState<'normal' | 'curve'>('normal');
  const [stabProgress, setStabProgress] = useState<number | null>(null);
  const [slowMoProgress, setSlowMoProgress] = useState<number | null>(null);
  const [detectingFace, setDetectingFace] = useState(false);
  const [detectingBeats, setDetectingBeats] = useState(false);

  if (!project) return null;

  if (!selection) {
    return (
      <aside className="w-80 border-l border-slate-800 bg-[#0F1521] p-5 flex flex-col items-center justify-center text-center shrink-0">
        <Sliders className="w-8 h-8 text-slate-600 mb-2" />
        <p className="text-sm font-medium text-slate-300">Nothing Selected</p>
        <p className="text-xs text-slate-500 mt-1">
          Click any video, audio, text, or image clip on the timeline to edit its settings.
        </p>
      </aside>
    );
  }

  // TEXT INSPECTOR
  if (selection.kind === 'text') {
    const t = project.textOverlays.find((x) => x.id === selection.id);
    if (!t) return null;
    return (
      <aside className="w-80 border-l border-slate-800 bg-[#0F1521] flex flex-col shrink-0 overflow-y-auto">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-2">
          <Type className="w-4 h-4 text-violet-400" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">Text Settings</h3>
        </div>
        <div className="p-4 space-y-4 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Text Content</label>
            <textarea
              rows={3}
              value={t.text}
              onChange={(e) => updateTextOverlay(t.id, { text: e.target.value })}
              className="w-full bg-slate-900 border border-slate-700 rounded-md p-2 text-white focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-slate-400 mb-1">Font Family</label>
              <select
                value={t.fontFamily}
                onChange={(e) => updateTextOverlay(t.id, { fontFamily: e.target.value })}
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-white"
              >
                {GOOGLE_FONTS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Animation</label>
              <select
                value={t.animation}
                onChange={(e) =>
                  updateTextOverlay(t.id, { animation: e.target.value as TextAnimationType })
                }
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-white"
              >
                {TEXT_ANIMATIONS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Size ({t.fontSize}px)</label>
              <input
                type="range"
                min={18}
                max={180}
                value={t.fontSize}
                onChange={(e) => updateTextOverlay(t.id, { fontSize: Number(e.target.value) })}
                className="w-full accent-indigo-500"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Text Color</label>
              <input
                type="color"
                value={t.color}
                onChange={(e) => updateTextOverlay(t.id, { color: e.target.value })}
                className="w-full h-7 bg-slate-900 border border-slate-700 rounded cursor-pointer"
              />
            </div>
          </div>

          <div className="border-t border-slate-800 pt-3 space-y-2">
            <p className="font-semibold text-slate-300">Border / Stroke</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">Width ({t.strokeWidth}px)</label>
                <input
                  type="range"
                  min={0}
                  max={20}
                  value={t.strokeWidth}
                  onChange={(e) => updateTextOverlay(t.id, { strokeWidth: Number(e.target.value) })}
                  className="w-full accent-indigo-500"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Border Color</label>
                <input
                  type="color"
                  value={t.strokeColor}
                  onChange={(e) => updateTextOverlay(t.id, { strokeColor: e.target.value })}
                  className="w-full h-7 bg-slate-900 border border-slate-700 rounded cursor-pointer"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-slate-800 pt-3 space-y-2">
            <p className="font-semibold text-slate-300">Background Box</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">Opacity ({t.bgOpacity}%)</label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={t.bgOpacity}
                  onChange={(e) => updateTextOverlay(t.id, { bgOpacity: Number(e.target.value) })}
                  className="w-full accent-indigo-500"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">BG Color</label>
                <input
                  type="color"
                  value={t.bgColor}
                  onChange={(e) => updateTextOverlay(t.id, { bgColor: e.target.value })}
                  className="w-full h-7 bg-slate-900 border border-slate-700 rounded cursor-pointer"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-slate-800 pt-3 space-y-2">
            <p className="font-semibold text-slate-300">Position &amp; Rotation</p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-slate-400 mb-1">X ({t.x}%)</label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={t.x}
                  onChange={(e) => updateTextOverlay(t.id, { x: Number(e.target.value) })}
                  className="w-full accent-indigo-500"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Y ({t.y}%)</label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={t.y}
                  onChange={(e) => updateTextOverlay(t.id, { y: Number(e.target.value) })}
                  className="w-full accent-indigo-500"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 pt-1 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={t.shadow}
                onChange={(e) => updateTextOverlay(t.id, { shadow: e.target.checked })}
                className="accent-indigo-500"
              />
              Drop Shadow
            </label>
          </div>
        </div>
      </aside>
    );
  }

  // AUDIO CLIP INSPECTOR
  if (selection.kind === 'audio') {
    const a = project.audioClips.find((x) => x.id === selection.id);
    if (!a) return null;

    const handleDetectBeats = async () => {
      const blob = mediaBlobs[a.mediaId];
      if (!blob) return;
      setDetectingBeats(true);
      try {
        const markers = await detectBeatsFromBlob(blob, a.startTime, a.sourceStart, a.duration);
        setBeatMarkers(markers);
        setStatusMessage(`Detected ${markers.length} beats on "${a.name}"`);
      } catch (err) {
        console.error(err);
        setStatusMessage('Beat detection failed for this audio.');
      } finally {
        setDetectingBeats(false);
      }
    };

    return (
      <aside className="w-80 border-l border-slate-800 bg-[#0F1521] flex flex-col shrink-0 overflow-y-auto">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-2">
          <Volume2 className="w-4 h-4 text-emerald-400" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 truncate">
            Audio: {a.name}
          </h3>
        </div>
        <div className="p-4 space-y-4 text-xs">
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-slate-400">Volume</span>
              <span className="text-white font-mono">{a.volume}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={200}
              value={a.volume}
              onChange={(e) => updateAudioClip(a.id, { volume: Number(e.target.value) })}
              className="w-full accent-emerald-500"
            />
          </div>

          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={a.muted}
              onChange={(e) => updateAudioClip(a.id, { muted: e.target.checked })}
              className="accent-emerald-500"
            />
            Mute This Audio Clip
          </label>

          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={a.noiseReduction}
              onChange={(e) => updateAudioClip(a.id, { noiseReduction: e.target.checked })}
              className="accent-emerald-500"
            />
            Voice Clarity / Noise Reduction
          </label>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Fade In ({a.fadeIn}s)</label>
              <input
                type="range"
                min={0}
                max={5}
                step={0.1}
                value={a.fadeIn}
                onChange={(e) => updateAudioClip(a.id, { fadeIn: Number(e.target.value) })}
                className="w-full accent-emerald-500"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Fade Out ({a.fadeOut}s)</label>
              <input
                type="range"
                min={0}
                max={5}
                step={0.1}
                value={a.fadeOut}
                onChange={(e) => updateAudioClip(a.id, { fadeOut: Number(e.target.value) })}
                className="w-full accent-emerald-500"
              />
            </div>
          </div>

          <div className="border-t border-slate-800 pt-3">
            <button
              type="button"
              disabled={detectingBeats}
              onClick={() => void handleDetectBeats()}
              className="w-full py-2 px-3 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/50 text-amber-300 font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Activity className="w-4 h-4" />
              {detectingBeats ? 'Analyzing Beats...' : 'Auto-Detect Music Beats'}
            </button>
            <p className="text-[11px] text-slate-500 mt-1.5">
              Places beat markers on the timeline so you can sync cuts or enable Beat Zoom Pulse on video clips.
            </p>
          </div>
        </div>
      </aside>
    );
  }

  // IMAGE OVERLAY (PiP) INSPECTOR
  if (selection.kind === 'image') {
    const ov = project.imageOverlays.find((x) => x.id === selection.id);
    if (!ov) return null;
    return (
      <aside className="w-80 border-l border-slate-800 bg-[#0F1521] p-4 space-y-4 text-xs shrink-0 overflow-y-auto">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 border-b border-slate-800 pb-2">
          Image / PiP Overlay
        </h3>
        <div>
          <label className="block text-slate-400 mb-1">Width ({ov.width}%)</label>
          <input
            type="range"
            min={5}
            max={100}
            value={ov.width}
            onChange={(e) => updateImageOverlay(ov.id, { width: Number(e.target.value) })}
            className="w-full accent-cyan-500"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-slate-400 mb-1">X ({ov.x}%)</label>
            <input
              type="range"
              min={0}
              max={100}
              value={ov.x}
              onChange={(e) => updateImageOverlay(ov.id, { x: Number(e.target.value) })}
              className="w-full accent-cyan-500"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Y ({ov.y}%)</label>
            <input
              type="range"
              min={0}
              max={100}
              value={ov.y}
              onChange={(e) => updateImageOverlay(ov.id, { y: Number(e.target.value) })}
              className="w-full accent-cyan-500"
            />
          </div>
        </div>
        <div>
          <label className="block text-slate-400 mb-1">Opacity ({ov.opacity}%)</label>
          <input
            type="range"
            min={0}
            max={100}
            value={ov.opacity}
            onChange={(e) => updateImageOverlay(ov.id, { opacity: Number(e.target.value) })}
            className="w-full accent-cyan-500"
          />
        </div>
        <div>
          <label className="block text-slate-400 mb-1">Blend Mode</label>
          <select
            value={ov.blendMode}
            onChange={(e) => updateImageOverlay(ov.id, { blendMode: e.target.value as BlendMode })}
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
      </aside>
    );
  }

  // BLUR OVERLAY INSPECTOR
  if (selection.kind === 'blur') {
    const b = (project.blurOverlays || []).find((x) => x.id === selection.id);
    if (!b) return null;
    const shapes: { id: BlurShape; label: string }[] = [
      { id: 'square', label: 'Square' },
      { id: 'rectangle', label: 'Rectangle' },
      { id: 'rounded', label: 'Rounded' },
      { id: 'circle', label: 'Circle' },
      { id: 'oval', label: 'Oval' },
      { id: 'diamond', label: 'Diamond' },
      { id: 'star', label: 'Star' },
      { id: 'heart', label: 'Heart' },
    ];
    return (
      <aside className="w-80 border-l border-slate-800 bg-[#0F1521] p-3 space-y-2.5 text-xs shrink-0 overflow-y-auto">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 border-b border-slate-800 pb-2">
          Blur Overlay
        </h3>
        <div>
          <label className="block text-slate-400 mb-1">Shape</label>
          <div className="grid grid-cols-4 gap-1.5">
            {shapes.map((s) => (
              <button
                key={s.id}
                type="button"
                title={s.label}
                onClick={() => updateBlurOverlay(b.id, { shape: s.id })}
                className={`py-1.5 px-1 rounded border flex items-center justify-center cursor-pointer ${b.shape === s.id
                  ? 'bg-indigo-600 border-indigo-400 text-white'
                  : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
              >
                <BlurShapeIcon shape={s.id} className="w-5 h-5" />
              </button>
            ))}
          </div>
        </div>
        <StepperSlider
          label="Blur Strength"
          valueText={`${b.blurAmount}px`}
          value={b.blurAmount}
          min={2}
          max={50}
          step={1}
          defaultValue={18}
          onChange={(val) => updateBlurOverlay(b.id, { blurAmount: val })}
        />
        <StepperSlider
          label="Width"
          valueText={`${b.width}%`}
          value={b.width}
          min={5}
          max={100}
          step={1}
          defaultValue={28}
          onChange={(val) => updateBlurOverlay(b.id, { width: val })}
        />
        <StepperSlider
          label="Height"
          valueText={`${b.height}%`}
          value={b.height}
          min={5}
          max={100}
          step={1}
          defaultValue={28}
          onChange={(val) => updateBlurOverlay(b.id, { height: val })}
        />
        <StepperSlider
          label="Pos X"
          valueText={`${b.x}%`}
          value={b.x}
          min={0}
          max={100}
          step={1}
          defaultValue={50}
          onChange={(val) => updateBlurOverlay(b.id, { x: val })}
        />
        <StepperSlider
          label="Pos Y"
          valueText={`${b.y}%`}
          value={b.y}
          min={0}
          max={100}
          step={1}
          defaultValue={50}
          onChange={(val) => updateBlurOverlay(b.id, { y: val })}
        />
        <StepperSlider
          label="Rotation"
          valueText={`${b.rotation}°`}
          value={b.rotation}
          min={-180}
          max={180}
          step={1}
          defaultValue={0}
          onChange={(val) => updateBlurOverlay(b.id, { rotation: val })}
        />
      </aside>
    );
  }

  // VIDEO / OVERLAY CLIP INSPECTOR
  const isOverlay = selection.kind === 'overlay';
  const clip = isOverlay
    ? (project.overlayClips || []).find((c) => c.id === selection.id)
    : project.videoClips.find((c) => c.id === selection.id);
  const updateVideoClip = isOverlay ? updateOverlayClip : updateVideoClipAction;
  if (!clip) return null;

  const handleDetectFace = async () => {
    const el =
      clip.mediaType === 'image'
        ? cacheRef.current.images.get(clip.mediaId)
        : cacheRef.current.videos.get(clip.mediaId);
    if (!el) return;
    setDetectingFace(true);
    try {
      const box = await detectPrimaryFaceBox(el);
      updateVideoClip(clip.id, {
        faceLight: {
          ...clip.faceLight,
          enabled: true,
          detectedBox: box,
        },
      });
      setStatusMessage(box ? 'Face detected & brightened!' : 'Using center-portrait face light.');
    } finally {
      setDetectingFace(false);
    }
  };

  const handleStabilize = async () => {
    const url = mediaUrls[clip.mediaId];
    if (!url || clip.mediaType !== 'video') return;
    setStabProgress(0);
    try {
      const frames = await analyzeVideoStabilization(
        url,
        clip.sourceStart,
        clip.duration,
        (pct) => setStabProgress(pct)
      );
      updateVideoClip(clip.id, {
        stabilization: {
          ...clip.stabilization,
          enabled: true,
          frames,
        },
      });
      setStatusMessage(`Stabilization ready (${frames.length} motion points).`);
    } catch (err) {
      console.error(err);
      setStatusMessage('Stabilization failed on this clip.');
    } finally {
      setStabProgress(null);
    }
  };

  return (
    <aside className="w-80 border-l border-slate-800 bg-[#0F1521] flex flex-col shrink-0 min-h-0">
      {/* Sub-tabs */}
      <div className="grid grid-cols-5 border-b border-slate-800 bg-[#0B0F17] shrink-0">
        {[
          { id: 'basic', icon: Sliders, label: 'Basic' },
          { id: 'audio', icon: Volume2, label: 'Audio' },
          { id: 'speed', icon: Gauge, label: 'Speed' },
          { id: 'color', icon: Sparkles, label: 'Color' },
          { id: 'smart', icon: Wand2, label: 'Smart' },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`py-2.5 flex flex-col items-center gap-1 text-[10px] font-medium border-b-2 cursor-pointer ${active
                ? 'border-indigo-500 text-indigo-400 bg-[#0F1521]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className={`flex-1 ${tab === 'basic' || tab === 'speed' ? 'overflow-hidden p-3 space-y-2.5' : 'overflow-y-auto p-4 space-y-4'} text-xs`}>
        {tab === 'basic' && (
          <>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-slate-400">Fit Mode</label>
                <button
                  type="button"
                  onClick={() =>
                    updateVideoClip(clip.id, {
                      fitMode: 'contain',
                      scale: 1,
                      posX: 0,
                      posY: 0,
                      rotation: 0,
                      flipH: false,
                      flipV: false,
                    })
                  }
                  title="Reset zoom, position, rotation, and flip"
                  className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['contain', 'cover', 'blur-bg'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => updateVideoClip(clip.id, { fitMode: m })}
                    className={`py-1.5 rounded border text-[11px] font-medium cursor-pointer ${clip.fitMode === m
                      ? 'bg-indigo-600 text-white border-indigo-500'
                      : 'bg-slate-900 text-slate-300 border-slate-700'
                      }`}
                  >
                    {m === 'contain' ? 'Fit' : m === 'cover' ? 'Fill' : 'Blur BG'}
                  </button>
                ))}
              </div>
            </div>

            <StepperSlider
              label="Scale"
              valueText={`${Math.round(clip.scale * 100)}%`}
              value={clip.scale}
              min={0.2}
              max={3}
              step={0.01}
              defaultValue={1}
              onChange={(val) => {
                const localT = Math.max(0, Math.min(clip.duration, playhead - clip.startTime));
                const kfs = clip.keyframes || [];
                const nearIdx = kfs.findIndex((k) => Math.abs(k.time - localT) < 0.08);
                if (nearIdx !== -1) {
                  const nextKfs = [...kfs];
                  nextKfs[nearIdx] = { ...nextKfs[nearIdx], scale: val };
                  updateVideoClip(clip.id, { scale: val, keyframes: nextKfs });
                } else {
                  updateVideoClip(clip.id, { scale: val });
                }
              }}
            />

            <StepperSlider
              label="Pos X"
              valueText={`${clip.posX}%`}
              value={clip.posX}
              min={-100}
              max={100}
              step={1}
              defaultValue={0}
              onChange={(val) => {
                const localT = Math.max(0, Math.min(clip.duration, playhead - clip.startTime));
                const kfs = clip.keyframes || [];
                const nearIdx = kfs.findIndex((k) => Math.abs(k.time - localT) < 0.08);
                if (nearIdx !== -1) {
                  const nextKfs = [...kfs];
                  nextKfs[nearIdx] = { ...nextKfs[nearIdx], posX: val };
                  updateVideoClip(clip.id, { posX: val, keyframes: nextKfs });
                } else {
                  updateVideoClip(clip.id, { posX: val });
                }
              }}
            />

            <StepperSlider
              label="Pos Y"
              valueText={`${clip.posY}%`}
              value={clip.posY}
              min={-100}
              max={100}
              step={1}
              defaultValue={0}
              onChange={(val) => {
                const localT = Math.max(0, Math.min(clip.duration, playhead - clip.startTime));
                const kfs = clip.keyframes || [];
                const nearIdx = kfs.findIndex((k) => Math.abs(k.time - localT) < 0.08);
                if (nearIdx !== -1) {
                  const nextKfs = [...kfs];
                  nextKfs[nearIdx] = { ...nextKfs[nearIdx], posY: val };
                  updateVideoClip(clip.id, { posY: val, keyframes: nextKfs });
                } else {
                  updateVideoClip(clip.id, { posY: val });
                }
              }}
            />

            <StepperSlider
              label="Rotation"
              valueText={`${clip.rotation}°`}
              value={clip.rotation}
              min={-180}
              max={180}
              step={1}
              defaultValue={0}
              onChange={(val) => {
                const localT = Math.max(0, Math.min(clip.duration, playhead - clip.startTime));
                const kfs = clip.keyframes || [];
                const nearIdx = kfs.findIndex((k) => Math.abs(k.time - localT) < 0.08);
                if (nearIdx !== -1) {
                  const nextKfs = [...kfs];
                  nextKfs[nearIdx] = { ...nextKfs[nearIdx], rotation: val };
                  updateVideoClip(clip.id, { rotation: val, keyframes: nextKfs });
                } else {
                  updateVideoClip(clip.id, { rotation: val });
                }
              }}
            />

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => updateVideoClip(clip.id, { flipH: !clip.flipH })}
                className={`flex-1 py-1.5 rounded border flex items-center justify-center gap-1 cursor-pointer ${clip.flipH
                  ? 'bg-indigo-600/30 border-indigo-500 text-indigo-300'
                  : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
              >
                <FlipHorizontal className="w-3.5 h-3.5" /> Flip H
              </button>
              <button
                type="button"
                onClick={() => updateVideoClip(clip.id, { flipV: !clip.flipV })}
                className={`flex-1 py-1.5 rounded border flex items-center justify-center gap-1 cursor-pointer ${clip.flipV
                  ? 'bg-indigo-600/30 border-indigo-500 text-indigo-300'
                  : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
              >
                <FlipVertical className="w-3.5 h-3.5" /> Flip V
              </button>
              <button
                type="button"
                onClick={() => updateVideoClip(clip.id, { rotation: (clip.rotation + 90) % 360 })}
                className="px-2.5 py-1.5 rounded border bg-slate-900 border-slate-700 text-slate-300 cursor-pointer"
                title="Rotate 90°"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        )}

        {tab === 'audio' && (
          <>
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-400">Clip Volume</span>
                <span className="font-mono text-white">{clip.volume}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={200}
                value={clip.volume}
                onChange={(e) => updateVideoClip(clip.id, { volume: Number(e.target.value) })}
                onDoubleClick={() => updateVideoClip(clip.id, { volume: 100 })}
                title="Double-click to reset to 100%"
                className="w-full accent-emerald-500"
              />
            </div>

            <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={clip.muted}
                onChange={(e) => updateVideoClip(clip.id, { muted: e.target.checked })}
                className="accent-emerald-500"
              />
              Mute This Clip
            </label>

            <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={clip.noiseReduction}
                onChange={(e) => updateVideoClip(clip.id, { noiseReduction: e.target.checked })}
                className="accent-emerald-500"
              />
              Voice Clarity / Noise Reduction
            </label>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">Fade In ({clip.fadeIn}s)</label>
                <input
                  type="range"
                  min={0}
                  max={5}
                  step={0.1}
                  value={clip.fadeIn}
                  onChange={(e) => updateVideoClip(clip.id, { fadeIn: Number(e.target.value) })}
                  onDoubleClick={() => updateVideoClip(clip.id, { fadeIn: 0 })}
                  title="Double-click to reset to 0s"
                  className="w-full accent-emerald-500"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Fade Out ({clip.fadeOut}s)</label>
                <input
                  type="range"
                  min={0}
                  max={5}
                  step={0.1}
                  value={clip.fadeOut}
                  onChange={(e) => updateVideoClip(clip.id, { fadeOut: Number(e.target.value) })}
                  onDoubleClick={() => updateVideoClip(clip.id, { fadeOut: 0 })}
                  title="Double-click to reset to 0s"
                  className="w-full accent-emerald-500"
                />
              </div>
            </div>
          </>
        )}

        {tab === 'speed' && (
          <>
            {/* Normal vs Curve Selector */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setSpeedMode('normal')}
                className={`py-1.5 rounded border text-[11px] font-semibold cursor-pointer ${speedMode === 'normal'
                  ? 'bg-indigo-600 text-white border-indigo-500'
                  : 'bg-slate-900 text-slate-300 border-slate-700'
                  }`}
              >
                Normal
              </button>
              <button
                type="button"
                onClick={() => setSpeedMode('curve')}
                className={`py-1.5 rounded border text-[11px] font-semibold cursor-pointer ${speedMode === 'curve'
                  ? 'bg-indigo-600 text-white border-indigo-500'
                  : 'bg-slate-900 text-slate-300 border-slate-700'
                  }`}
              >
                Curve
              </button>
            </div>

            {speedMode === 'normal' ? (
              <>
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-slate-400">Speed</span>
                    <span className="font-mono text-white">{clip.speed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={4}
                    step={0.05}
                    value={clip.speed}
                    onChange={(e) => {
                      const newSpeed = Number(e.target.value);
                      const ratio = clip.speed / newSpeed;
                      updateVideoClip(clip.id, {
                        speed: newSpeed,
                        speedCurve: [],
                        duration: Math.max(0.2, clip.duration * ratio),
                      });
                    }}
                    onDoubleClick={() => {
                      const ratio = clip.speed / 1;
                      updateVideoClip(clip.id, {
                        speed: 1,
                        speedCurve: [],
                        duration: Math.max(0.2, clip.duration * ratio),
                      });
                    }}
                    title="Double-click to reset to 1.00x"
                    className="w-full accent-indigo-500"
                  />
                  <div className="flex justify-between text-[10px] text-slate-500 mt-1">
                    <span>0.25x Slow</span>
                    <span>1x</span>
                    <span>4x Fast</span>
                  </div>
                </div>

                <div className="border-t border-slate-800 pt-2.5 space-y-2">
                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={clip.reverse}
                      onChange={(e) => updateVideoClip(clip.id, { reverse: e.target.checked })}
                      className="accent-indigo-500"
                    />
                    Reverse Playback
                  </label>
                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={clip.freezeFrame}
                      onChange={(e) => updateVideoClip(clip.id, { freezeFrame: e.target.checked })}
                      className="accent-indigo-500"
                    />
                    Freeze Frame
                  </label>
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-1.5">
                  {SPEED_CURVE_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        const baseSpan = clip.duration * clip.speed;
                        const newDur =
                          preset.points.length >= 2
                            ? computeCurveDuration(preset.points, baseSpan)
                            : Number((baseSpan / clip.speed).toFixed(2));
                        updateVideoClip(clip.id, {
                          speedCurve: preset.points,
                          duration: newDur,
                        });
                      }}
                      className="py-1.5 px-2 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200 cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <SpeedCurveEditor
                  points={clip.speedCurve}
                  clipDuration={clip.duration}
                  baseSourceSpan={Math.max(0.2, clip.duration * clip.speed)}
                  localPlayheadRatio={Math.max(
                    0,
                    Math.min(1, (playhead - clip.startTime) / Math.max(0.01, clip.duration))
                  )}
                  onChange={(nextPts, newDuration) =>
                    updateVideoClip(clip.id, { speedCurve: nextPts, duration: newDuration }, false)
                  }
                  onSeekRatio={(ratio) => setPlayhead(clip.startTime + ratio * clip.duration)}
                />
              </>
            )}

            {/* Smooth Slow-Mo Button (available in Curve mode OR Normal mode when speed < 1x) */}
            {(speedMode === 'curve' || clip.speed < 1) && clip.mediaType === 'video' && (
              <div className="border-t border-slate-800 pt-2">
                {(() => {
                  const isReady = Boolean(clip.smoothSlowMo && hasSmoothSlowMoCache(clip.id));
                  return (
                    <button
                      type="button"
                      disabled={slowMoProgress !== null}
                      onClick={async () => {
                        if (isReady) {
                          updateVideoClip(clip.id, { smoothSlowMo: false });
                          setStatusMessage('Smooth Slow-Mo turned off.');
                          return;
                        }
                        const url = mediaUrls[clip.mediaId];
                        if (!url) return;
                        setSlowMoProgress(0);
                        try {
                          const span = Math.max(0.2, clip.duration * clip.speed);
                          const count = await buildSmoothSlowMoCache(
                            clip.id,
                            url,
                            clip.sourceStart,
                            span,
                            (pct) => setSlowMoProgress(pct)
                          );
                          updateVideoClip(clip.id, { smoothSlowMo: true });
                          setStatusMessage(`Smooth Slow-Mo ready (${count} interpolated frames)!`);
                        } catch {
                          setStatusMessage('Failed to generate smooth slow-mo frames.');
                        } finally {
                          setSlowMoProgress(null);
                        }
                      }}
                      className={`w-full py-1.5 px-3 rounded-lg border text-[11px] font-semibold cursor-pointer disabled:opacity-60 ${isReady
                        ? 'bg-emerald-600/25 border-emerald-500/60 text-emerald-300'
                        : 'bg-amber-600/20 hover:bg-amber-600/35 border-amber-500/50 text-amber-300'
                        }`}
                    >
                      {slowMoProgress !== null
                        ? `Generating Smooth Slow-Mo (${slowMoProgress}%)...`
                        : isReady
                          ? 'Smooth Slow-Mo Active ✓ (Click to Turn Off)'
                          : 'Make Slow-Mo Smooth (Frame Blend)'}
                    </button>
                  );
                })()}
              </div>
            )}
          </>
        )}

        {tab === 'color' && (
          <>
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-slate-400">Filter Preset</span>
                <button
                  type="button"
                  onClick={() => updateVideoClip(clip.id, { colorGrading: { ...DEFAULT_COLOR_GRADING } })}
                  className="text-[11px] text-indigo-400 hover:underline cursor-pointer"
                >
                  Reset
                </button>
              </div>
              <select
                value={clip.colorGrading.preset}
                onChange={(e) =>
                  updateVideoClip(clip.id, {
                    colorGrading: { ...clip.colorGrading, preset: e.target.value },
                  })
                }
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-white"
              >
                <option value="none">None</option>
                <option value="cinematic">Cinematic</option>
                <option value="warm">Warm Golden</option>
                <option value="cool">Cool Crisp</option>
                <option value="vintage">Vintage Film</option>
                <option value="bw">Black &amp; White</option>
                <option value="vivid">Vivid Pop</option>
              </select>
            </div>

            {(
              [
                ['brightness', 'Brightness', -100, 100],
                ['contrast', 'Contrast', -100, 100],
                ['saturation', 'Saturation', -100, 100],
                ['exposure', 'Exposure', -100, 100],
                ['temperature', 'Temperature', -100, 100],
                ['vignette', 'Vignette', 0, 100],
                ['blur', 'Blur', 0, 20],
              ] as const
            ).map(([key, label, min, max]) => (
              <div key={key}>
                <div className="flex justify-between mb-1">
                  <span className="text-slate-400">{label}</span>
                  <span className="font-mono text-white">{clip.colorGrading[key]}</span>
                </div>
                <input
                  type="range"
                  min={min}
                  max={max}
                  value={clip.colorGrading[key]}
                  onChange={(e) =>
                    updateVideoClip(clip.id, {
                      colorGrading: {
                        ...clip.colorGrading,
                        [key]: Number(e.target.value),
                      },
                    })
                  }
                  onDoubleClick={() =>
                    updateVideoClip(clip.id, {
                      colorGrading: {
                        ...clip.colorGrading,
                        [key]: 0,
                      },
                    })
                  }
                  title="Double-click to reset to 0"
                  className="w-full accent-indigo-500"
                />
              </div>
            ))}

            {/* Face Brightness Boost */}
            <div className="border-t border-slate-800 pt-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">Face Brightness Boost</span>
                <input
                  type="checkbox"
                  checked={clip.faceLight.enabled}
                  onChange={(e) =>
                    updateVideoClip(clip.id, {
                      faceLight: { ...clip.faceLight, enabled: e.target.checked },
                    })
                  }
                  className="accent-indigo-500"
                />
              </div>
              <button
                type="button"
                disabled={detectingFace}
                onClick={() => void handleDetectFace()}
                className="w-full py-1.5 px-2.5 rounded bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/50 text-indigo-300 font-medium cursor-pointer"
              >
                {detectingFace ? 'Detecting Face...' : 'Auto-Detect Face & Brighten'}
              </button>
              {clip.faceLight.enabled && (
                <>
                  <div>
                    <label className="block text-slate-400 mb-1">
                      Face Brightness ({clip.faceLight.intensity}%)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={clip.faceLight.intensity}
                      onChange={(e) =>
                        updateVideoClip(clip.id, {
                          faceLight: { ...clip.faceLight, intensity: Number(e.target.value) },
                        })
                      }
                      className="w-full accent-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">
                      Feather Softness ({clip.faceLight.softness}%)
                    </label>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={clip.faceLight.softness}
                      onChange={(e) =>
                        updateVideoClip(clip.id, {
                          faceLight: { ...clip.faceLight, softness: Number(e.target.value) },
                        })
                      }
                      className="w-full accent-indigo-500"
                    />
                  </div>
                </>
              )}
            </div>
          </>
        )}

        {tab === 'smart' && (
          <>
            {/* Chroma Key */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">Chroma Key (Green Screen)</span>
                <input
                  type="checkbox"
                  checked={clip.chromaKey.enabled}
                  onChange={(e) =>
                    updateVideoClip(clip.id, {
                      chromaKey: { ...clip.chromaKey, enabled: e.target.checked },
                    })
                  }
                  className="accent-emerald-500"
                />
              </div>
              {clip.chromaKey.enabled && (
                <div className="space-y-2 pl-1">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Key Color</span>
                    <input
                      type="color"
                      value={clip.chromaKey.color}
                      onChange={(e) =>
                        updateVideoClip(clip.id, {
                          chromaKey: { ...clip.chromaKey, color: e.target.value },
                        })
                      }
                      className="w-16 h-6 bg-slate-900 border border-slate-700 rounded cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">
                      Similarity ({clip.chromaKey.similarity}%)
                    </label>
                    <input
                      type="range"
                      min={5}
                      max={95}
                      value={clip.chromaKey.similarity}
                      onChange={(e) =>
                        updateVideoClip(clip.id, {
                          chromaKey: { ...clip.chromaKey, similarity: Number(e.target.value) },
                        })
                      }
                      className="w-full accent-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">
                      Smoothness ({clip.chromaKey.smoothness}%)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      value={clip.chromaKey.smoothness}
                      onChange={(e) =>
                        updateVideoClip(clip.id, {
                          chromaKey: { ...clip.chromaKey, smoothness: Number(e.target.value) },
                        })
                      }
                      className="w-full accent-emerald-500"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Auto Background Removal */}
            <div className="border-t border-slate-800 pt-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">Auto Remove Background (AI)</span>
                <input
                  type="checkbox"
                  checked={clip.bgRemoval.enabled}
                  onChange={(e) =>
                    updateVideoClip(clip.id, {
                      bgRemoval: { ...clip.bgRemoval, enabled: e.target.checked },
                    })
                  }
                  className="accent-cyan-500"
                />
              </div>
              {clip.bgRemoval.enabled && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateVideoClip(clip.id, {
                          bgRemoval: { ...clip.bgRemoval, mode: 'transparent' },
                        })
                      }
                      className={`py-1.5 rounded border text-[11px] cursor-pointer ${clip.bgRemoval.mode === 'transparent'
                        ? 'bg-cyan-600 text-white border-cyan-500'
                        : 'bg-slate-900 text-slate-300 border-slate-700'
                        }`}
                    >
                      Transparent
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateVideoClip(clip.id, {
                          bgRemoval: { ...clip.bgRemoval, mode: 'color' },
                        })
                      }
                      className={`py-1.5 rounded border text-[11px] cursor-pointer ${clip.bgRemoval.mode === 'color'
                        ? 'bg-cyan-600 text-white border-cyan-500'
                        : 'bg-slate-900 text-slate-300 border-slate-700'
                        }`}
                    >
                      Solid Color
                    </button>
                  </div>
                  {clip.bgRemoval.mode === 'color' && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Replace Color</span>
                      <input
                        type="color"
                        value={clip.bgRemoval.bgColor}
                        onChange={(e) =>
                          updateVideoClip(clip.id, {
                            bgRemoval: { ...clip.bgRemoval, bgColor: e.target.value },
                          })
                        }
                        className="w-16 h-6 bg-slate-900 border border-slate-700 rounded cursor-pointer"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Video Stabilization */}
            <div className="border-t border-slate-800 pt-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">Video Stabilization</span>
                <input
                  type="checkbox"
                  checked={clip.stabilization.enabled}
                  onChange={(e) =>
                    updateVideoClip(clip.id, {
                      stabilization: { ...clip.stabilization, enabled: e.target.checked },
                    })
                  }
                  className="accent-indigo-500"
                />
              </div>
              <button
                type="button"
                disabled={stabProgress !== null || clip.mediaType !== 'video'}
                onClick={() => void handleStabilize()}
                className="w-full py-2 px-3 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/50 text-indigo-300 font-medium cursor-pointer disabled:opacity-50"
              >
                {stabProgress !== null
                  ? `Analyzing Motion (${stabProgress}%)...`
                  : 'Analyze & Stabilize Video'}
              </button>
              {clip.stabilization.frames.length > 0 && (
                <div>
                  <label className="block text-slate-400 mb-1">
                    Stabilization Strength ({clip.stabilization.strength}%)
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={clip.stabilization.strength}
                    onChange={(e) =>
                      updateVideoClip(clip.id, {
                        stabilization: {
                          ...clip.stabilization,
                          strength: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full accent-indigo-500"
                  />
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
