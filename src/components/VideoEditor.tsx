import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Save,
  Undo2,
  Redo2,
  Download,
  Upload,
  Music,
  Type,
  Sparkles,
  Activity,
  Plus,
  Film,
  Image as ImageIcon,
  FileAudio,
  Trash2,
  Sliders,
  X,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { type TransitionType } from '../types/editor';
import type { MediaElementCache } from '../engine/compositor';
import { VideoPreview } from './VideoPreview';
import { Timeline } from './Timeline';
import { InspectorPanel } from './InspectorPanel';
import { ExportModal } from './ExportModal';
import { detectBeatsFromBlob } from '../engine/beatDetector';

interface VideoEditorProps {
  onBackHome: () => void;
}

const TRANSITION_LIST: { id: TransitionType; label: string }[] = [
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

export const VideoEditor: React.FC<VideoEditorProps> = ({ onBackHome }) => {
  const project = useEditorStore((s) => s.project);
  const mediaBlobs = useEditorStore((s) => s.mediaBlobs);
  const past = useEditorStore((s) => s.past);
  const future = useEditorStore((s) => s.future);
  const isSaving = useEditorStore((s) => s.isSaving);
  const lastSavedAt = useEditorStore((s) => s.lastSavedAt);
  const selection = useEditorStore((s) => s.selection);
  const statusMessage = useEditorStore((s) => s.statusMessage);
  const pickedUpClip = useEditorStore((s) => s.pickedUpClip);

  const closeProject = useEditorStore((s) => s.closeProject);
  const persistProject = useEditorStore((s) => s.persistProject);
  const renameProject = useEditorStore((s) => s.renameProject);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const importMedia = useEditorStore((s) => s.importMedia);
  const clearMediaBin = useEditorStore((s) => s.clearMediaBin);
  const addVideoClipFromAsset = useEditorStore((s) => s.addVideoClipFromAsset);
  const addAudioClipFromAsset = useEditorStore((s) => s.addAudioClipFromAsset);
  const addImageOverlayFromAsset = useEditorStore((s) => s.addImageOverlayFromAsset);
  const addTextOverlay = useEditorStore((s) => s.addTextOverlay);
  const updateVideoClip = useEditorStore((s) => s.updateVideoClip);
  const setBeatMarkers = useEditorStore((s) => s.setBeatMarkers);
  const applyBeatPulseToClips = useEditorStore((s) => s.applyBeatPulseToClips);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);

  const cacheRef = useRef<MediaElementCache>({
    videos: new Map(),
    images: new Map(),
  });

  const [leftTab, setLeftTab] = useState<'media' | 'text' | 'transitions' | 'beats'>('media');
  const [exportModal, setExportModal] = useState<'video' | 'audio' | 'photo' | null>(null);
  const [detectingBeats, setDetectingBeats] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);

  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const videoToAudioInputRef = useRef<HTMLInputElement | null>(null);

  // Auto-save project to IndexedDB (debounced 2s)
  useEffect(() => {
    if (!project) return;
    const timer = setTimeout(() => {
      const firstThumb = project.mediaAssets.find((a) => a.thumbnailUrl)?.thumbnailUrl;
      void persistProject(firstThumb);
    }, 2000);
    return () => clearTimeout(timer);
  }, [project, persistProject]);

  // Clear status toast after 4s
  useEffect(() => {
    if (!statusMessage) return;
    const t = setTimeout(() => setStatusMessage(null), 4000);
    return () => clearTimeout(t);
  }, [statusMessage, setStatusMessage]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        const st = useEditorStore.getState();
        st.setIsPlaying(!st.isPlaying);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const st = useEditorStore.getState();
        st.setIsPlaying(false);
        st.setPlayhead(Math.max(0, st.playhead - 5));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const st = useEditorStore.getState();
        const maxDur = st.getTotalDuration();
        st.setIsPlaying(false);
        st.setPlayhead(Math.min(maxDur, st.playhead + 5));
      } else if (
        e.key === 'Enter' ||
        (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey)
      ) {
        e.preventDefault();
        useEditorStore.getState().splitAtPlayhead();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        useEditorStore.getState().deleteSelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        useEditorStore.getState().undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        useEditorStore.getState().redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        const p = useEditorStore.getState().project;
        const firstThumb = p?.mediaAssets.find((a) => a.thumbnailUrl)?.thumbnailUrl;
        void useEditorStore.getState().persistProject(firstThumb);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!project) return null;

  const handleBack = async () => {
    const firstThumb = project.mediaAssets.find((a) => a.thumbnailUrl)?.thumbnailUrl;
    await persistProject(firstThumb);
    closeProject();
    onBackHome();
  };

  const handleDetectBeatsFirstAudio = async () => {
    const targetAudio = project.audioClips[0];
    if (!targetAudio) {
      setStatusMessage('Add an audio/music clip to the Audio track first.');
      return;
    }
    const blob = mediaBlobs[targetAudio.mediaId];
    if (!blob) return;
    setDetectingBeats(true);
    try {
      const markers = await detectBeatsFromBlob(
        blob,
        targetAudio.startTime,
        targetAudio.sourceStart,
        targetAudio.duration
      );
      setBeatMarkers(markers);
      setStatusMessage(`Detected ${markers.length} music beats!`);
    } catch {
      setStatusMessage('Could not detect beats on this audio.');
    } finally {
      setDetectingBeats(false);
    }
  };

  return (
    <div className="h-screen w-screen bg-[#0B0F17] text-slate-100 flex flex-col overflow-hidden">
      {/* Top Bar */}
      <header className="h-12 border-b border-slate-800 bg-[#0F1521] px-2 md:px-3 flex items-center justify-between gap-2 md:gap-3 shrink-0">
        <div className="flex items-center gap-1.5 md:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => void handleBack()}
            className="inline-flex items-center gap-1.5 px-2 md:px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Projects</span>
          </button>

          <input
            type="text"
            value={project.name}
            onChange={(e) => renameProject(e.target.value)}
            className="bg-transparent hover:bg-slate-900 focus:bg-slate-900 border border-transparent focus:border-indigo-500 rounded px-1.5 md:px-2 py-1 text-xs md:text-sm font-semibold text-white focus:outline-none w-24 sm:w-36 md:w-44 truncate"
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
              const firstThumb = project.mediaAssets.find((a) => a.thumbnailUrl)?.thumbnailUrl;
              void persistProject(firstThumb);
            }}
            title="Save now (Ctrl+S)"
            className="hidden md:inline-flex p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
          >
            <Save className="w-4 h-4" />
          </button>

          <div className="hidden md:block h-4 w-px bg-slate-700 mx-0.5" />

          <button
            type="button"
            onClick={undo}
            disabled={past.length === 0}
            title="Undo (Ctrl+Z)"
            className="hidden md:inline-flex p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded disabled:opacity-35 cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={future.length === 0}
            title="Redo (Ctrl+Y)"
            className="hidden md:inline-flex p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded disabled:opacity-35 cursor-pointer"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        {/* Export */}
        <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
          {selection && (
            <button
              type="button"
              onClick={() => setMobileInspectorOpen(true)}
              className="md:hidden inline-flex items-center gap-1 px-2 py-1.5 rounded-md bg-slate-800 text-xs font-medium text-cyan-300 border border-slate-700 cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5" /> Edit
            </button>
          )}
          <button
            type="button"
            onClick={() => setExportModal('audio')}
            className="inline-flex items-center gap-1 px-2 md:px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-emerald-300 border border-slate-700 cursor-pointer"
          >
            <Music className="w-3.5 h-3.5" /> MP3
          </button>

          <button
            type="button"
            onClick={() => setExportModal('video')}
            className="inline-flex items-center gap-1.5 px-2.5 md:px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export</span>
            <span className="hidden sm:inline">Video</span>
          </button>
        </div>
      </header>

      {/* Main Middle Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Sidebar (Desktop only; on mobile use timeline + buttons) */}
        <aside
          data-media-dropzone="true"
          className={`hidden md:flex w-72 border-r bg-[#0F1521] flex-col shrink-0 min-h-0 ${
            pickedUpClip ? 'border-indigo-400 ring-2 ring-inset ring-indigo-500/60' : 'border-slate-800'
          }`}
        >
          <div className="grid grid-cols-4 border-b border-slate-800 bg-[#0B0F17] shrink-0">
            {[
              { id: 'media', icon: Upload, label: 'Media' },
              { id: 'text', icon: Type, label: 'Text' },
              { id: 'transitions', icon: Sparkles, label: 'Trans' },
              { id: 'beats', icon: Activity, label: 'Beats' },
            ].map((t) => {
              const Icon = t.icon;
              const active = leftTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLeftTab(t.id as typeof leftTab)}
                  className={`py-2.5 flex flex-col items-center gap-1 text-[10px] font-medium border-b-2 cursor-pointer ${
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

          <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
            {leftTab === 'media' && (
              <>
                <input
                  ref={mediaInputRef}
                  type="file"
                  multiple
                  accept="video/*,image/*"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) void importMedia(e.target.files, false);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={audioInputRef}
                  type="file"
                  multiple
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) void importMedia(e.target.files, true);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={videoToAudioInputRef}
                  type="file"
                  multiple
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) void importMedia(e.target.files, true);
                    e.target.value = '';
                  }}
                />

                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => mediaInputRef.current?.click()}
                    className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" /> Import Video / Photo
                  </button>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => audioInputRef.current?.click()}
                      className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-medium flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Music className="w-3.5 h-3.5" /> Add MP3
                    </button>
                    <button
                      type="button"
                      onClick={() => videoToAudioInputRef.current?.click()}
                      title="Import a video file and extract its audio only as background music"
                      className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-medium flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <FileAudio className="w-3.5 h-3.5" /> Video → BGM
                    </button>
                  </div>
                </div>

                <div className="border-t border-slate-800 pt-2">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[11px] font-semibold text-slate-400">
                      Project Media ({project.mediaAssets.length})
                    </p>
                    {project.mediaAssets.length > 0 && (
                      <button
                        type="button"
                        onClick={clearMediaBin}
                        title="Remove all items from Project Media list (keeps clips on timeline)"
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" /> Delete All
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {project.mediaAssets.map((asset) => (
                      <div
                        key={asset.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData(
                            'application/x-clipcraft-asset',
                            JSON.stringify({ id: asset.id, type: asset.type })
                          );
                          e.dataTransfer.effectAllowed = 'copy';
                        }}
                        title="Drag onto timeline or click + Track"
                        className="bg-slate-900 hover:border-slate-600 border border-slate-800 rounded-lg p-2 flex items-center gap-2 cursor-grab active:cursor-grabbing"
                      >
                        <div className="w-12 h-9 rounded bg-slate-800 flex items-center justify-center overflow-hidden shrink-0">
                          {asset.thumbnailUrl ? (
                            <img
                              src={asset.thumbnailUrl}
                              alt={asset.name}
                              className="w-full h-full object-cover"
                            />
                          ) : asset.type === 'audio' ? (
                            <Music className="w-4 h-4 text-emerald-400" />
                          ) : asset.type === 'image' ? (
                            <ImageIcon className="w-4 h-4 text-cyan-400" />
                          ) : (
                            <Film className="w-4 h-4 text-indigo-400" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] font-medium text-slate-200 truncate">
                            {asset.name}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            {asset.type.toUpperCase()} · {asset.duration.toFixed(1)}s
                          </p>
                        </div>
                        <div className="flex flex-col gap-1 shrink-0">
                          {asset.type === 'audio' ? (
                            <button
                              type="button"
                              onClick={() => addAudioClipFromAsset(asset.id)}
                              className="px-2 py-1 rounded bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-300 text-[10px] font-semibold cursor-pointer"
                            >
                              + Audio
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => addVideoClipFromAsset(asset.id)}
                                className="px-2 py-0.5 rounded bg-indigo-600/25 hover:bg-indigo-600/40 text-indigo-300 text-[10px] font-semibold cursor-pointer"
                              >
                                + Track
                              </button>
                              {asset.type === 'image' && (
                                <button
                                  type="button"
                                  onClick={() => addImageOverlayFromAsset(asset.id)}
                                  className="px-2 py-0.5 rounded bg-cyan-600/25 hover:bg-cyan-600/40 text-cyan-300 text-[10px] font-semibold cursor-pointer"
                                >
                                  + PiP
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {leftTab === 'text' && (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => addTextOverlay()}
                  className="w-full py-2 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Add Text Overlay
                </button>
                <p className="text-[11px] font-semibold text-slate-400">Quick Styles</p>
                <div className="space-y-2">
                  {[
                    {
                      label: 'Bold Title',
                      patch: {
                        text: 'BOLD TITLE',
                        fontFamily: 'Bebas Neue',
                        fontSize: 82,
                        color: '#FFFFFF',
                        strokeWidth: 6,
                        animation: 'pop' as const,
                      },
                    },
                    {
                      label: 'Yellow Subtitle Pill',
                      patch: {
                        text: 'Caption text here',
                        fontFamily: 'Poppins',
                        fontSize: 44,
                        color: '#FEF08A',
                        bgColor: '#000000',
                        bgOpacity: 75,
                        strokeWidth: 0,
                        y: 82,
                        animation: 'fade' as const,
                      },
                    },
                    {
                      label: 'Typewriter Story',
                      patch: {
                        text: 'Once upon a time...',
                        fontFamily: 'JetBrains Mono',
                        fontSize: 40,
                        color: '#E2E8F0',
                        bgColor: '#0F172A',
                        bgOpacity: 80,
                        animation: 'typewriter' as const,
                        animationDuration: 1.5,
                      },
                    },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => addTextOverlay(preset.patch)}
                      className="w-full text-left p-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {leftTab === 'transitions' && (
              <div className="space-y-2">
                <p className="text-[11px] text-slate-400">
                  Select a video clip on the timeline, then click a transition to apply it to the clip&apos;s start:
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {TRANSITION_LIST.map((tr) => (
                    <button
                      key={tr.id}
                      type="button"
                      disabled={selection?.kind !== 'video'}
                      onClick={() => {
                        if (selection?.kind === 'video') {
                          updateVideoClip(selection.id, {
                            transitionIn: { type: tr.id, duration: 0.6 },
                          });
                          setStatusMessage(`Applied "${tr.label}" transition`);
                        }
                      }}
                      className="py-2 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-[11px] font-medium text-slate-200 cursor-pointer"
                    >
                      {tr.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {leftTab === 'beats' && (
              <div className="space-y-3">
                <p className="text-[11px] text-slate-400">
                  Automatically analyze your music track to place beat markers on the timeline and sync zoom pulses.
                </p>
                <button
                  type="button"
                  disabled={detectingBeats}
                  onClick={() => void handleDetectBeatsFirstAudio()}
                  className="w-full py-2 px-3 rounded-lg bg-amber-600/25 hover:bg-amber-600/35 border border-amber-500/50 text-amber-300 font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Activity className="w-4 h-4" />
                  {detectingBeats ? 'Analyzing Music...' : 'Detect Beats on Music'}
                </button>

                {project.beatMarkers.length > 0 && (
                  <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 space-y-2">
                    <p className="text-emerald-400 font-semibold">
                      {project.beatMarkers.length} Beat Markers Active
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        applyBeatPulseToClips(true);
                        setStatusMessage('Beat Zoom Pulse enabled on all video clips!');
                      }}
                      className="w-full py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium cursor-pointer"
                    >
                      Sync Zoom Pulse to All Clips
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        applyBeatPulseToClips(false);
                        setBeatMarkers([]);
                      }}
                      className="w-full py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                    >
                      Clear Beat Markers
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Center Video Preview */}
        <VideoPreview
          cacheRef={cacheRef}
          onExportFrame={() => setExportModal('photo')}
        />

        {/* Right Inspector (Desktop side panel) */}
        <div className="hidden md:flex shrink-0 min-h-0">
          <InspectorPanel cacheRef={cacheRef} />
        </div>
      </div>

      {/* Mobile Inspector Bottom Drawer */}
      {mobileInspectorOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 md:hidden flex flex-col justify-end">
          <div className="bg-[#0F1521] border-t border-slate-700 rounded-t-xl max-h-[75vh] flex flex-col overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                Edit Selected Clip
              </span>
              <button
                type="button"
                onClick={() => setMobileInspectorOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto [&>aside]:w-full [&>aside]:border-l-0">
              <InspectorPanel cacheRef={cacheRef} />
            </div>
          </div>
        </div>
      )}

      {/* Bottom Timeline */}
      <Timeline />

      {/* Floating Picked-Up Clip Indicator */}
      {pickedUpClip && (
        <div
          style={{ left: pickedUpClip.x + 12, top: pickedUpClip.y - 20 }}
          className="fixed z-50 pointer-events-none w-36 bg-indigo-950/95 border-2 border-indigo-400 rounded-md px-2.5 py-1.5 shadow-xl"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-300">
            Picked Up
          </p>
          <p className="text-[11px] font-semibold text-white truncate">{pickedUpClip.name}</p>
          <p className="text-[10px] font-mono text-indigo-200">{pickedUpClip.duration.toFixed(1)}s</p>
        </div>
      )}

      {/* Status Toast */}
      {statusMessage && (
        <div className="fixed bottom-76 left-1/2 -translate-x-1/2 bg-slate-900 border border-indigo-500/60 text-slate-100 text-xs font-medium px-4 py-2 rounded-lg shadow-lg z-40">
          {statusMessage}
        </div>
      )}

      {/* Export Modal */}
      {exportModal && (
        <ExportModal
          cacheRef={cacheRef}
          initialMode={exportModal}
          onClose={() => setExportModal(null)}
        />
      )}
    </div>
  );
};
