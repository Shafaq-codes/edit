import { create } from 'zustand';
import {
  ASPECT_RATIO_PRESETS,
  DEFAULT_COLOR_GRADING,
  type AspectRatioConfig,
  type AudioClip,
  type BeatMarker,
  type BlurOverlay,
  type BlurShape,
  type ImageOverlay,
  type MediaAsset,
  type ProjectData,
  type SelectionTarget,
  type TextOverlay,
  type VideoClip,
} from '../types/editor';
import {
  getProject,
  getProjectMediaBlobs,
  saveMediaBlob,
  saveProject,
} from '../storage/indexedDb';
import { probeMediaFile, uid } from '../utils/mediaUtils';

const MAX_HISTORY = 35;

interface EditorState {
  project: ProjectData | null;
  mediaUrls: Record<string, string>; // mediaId -> objectURL
  mediaBlobs: Record<string, Blob>; // mediaId -> Blob
  playhead: number;
  isPlaying: boolean;
  zoom: number; // pixels per second (20..200)
  snapEnabled: boolean;
  selection: SelectionTarget;
  past: ProjectData[];
  future: ProjectData[];
  isSaving: boolean;
  lastSavedAt: number | null;
  statusMessage: string | null;

  // Project lifecycle
  createProject: (name: string, type?: 'video' | 'photo') => Promise<ProjectData>;
  openProjectById: (id: string) => Promise<boolean>;
  closeProject: () => void;
  persistProject: (thumbnail?: string) => Promise<void>;
  renameProject: (name: string) => void;

  // Playback & UI
  setPlayhead: (t: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setZoom: (z: number) => void;
  setSnapEnabled: (s: boolean) => void;
  setSelection: (sel: SelectionTarget) => void;
  setStatusMessage: (msg: string | null) => void;
  pickedUpClip: { kind: 'video' | 'overlay' | 'audio'; id: string; name: string; duration: number; x: number; y: number } | null;
  setPickedUpClip: (
    item: { kind: 'video' | 'overlay' | 'audio'; id: string; name: string; duration: number; x: number; y: number } | null
  ) => void;
  moveClipToMediaBin: (kind: 'video' | 'overlay' | 'audio', clipId: string) => void;

  // Undo / Redo
  undo: () => void;
  redo: () => void;

  // Media & Timeline
  importMedia: (files: FileList | File[], asAudioOnly?: boolean) => Promise<void>;
  clearMediaBin: () => void;
  addVideoClipFromAsset: (assetId: string, atTime?: number) => void;
  addAudioClipFromAsset: (assetId: string, atTime?: number) => void;
  addImageOverlayFromAsset: (assetId: string, atTime?: number) => void;

  updateVideoClip: (id: string, patch: Partial<VideoClip>, recordHistory?: boolean) => void;
  updateOverlayClip: (id: string, patch: Partial<VideoClip>, recordHistory?: boolean) => void;
  duplicateClipToOverlay: () => void;
  toggleLinkOverlayToMain: () => void;
  updateAudioClip: (id: string, patch: Partial<AudioClip>, recordHistory?: boolean) => void;
  addTextOverlay: (partial?: Partial<TextOverlay>) => void;
  updateTextOverlay: (id: string, patch: Partial<TextOverlay>, recordHistory?: boolean) => void;
  updateImageOverlay: (id: string, patch: Partial<ImageOverlay>, recordHistory?: boolean) => void;
  addBlurOverlay: (shape?: BlurShape) => void;
  updateBlurOverlay: (id: string, patch: Partial<BlurOverlay>, recordHistory?: boolean) => void;

  splitAtPlayhead: () => void;
  deleteSelected: () => void;
  duplicateSelected: () => void;
  joinClipsSequentially: () => void;
  reorderVideoClipToTime: (id: string, targetCenterTime: number) => void;
  detachAudioFromSelected: () => void;
  freezeFrameAtPlayhead: () => void;
  toggleMasterMute: () => void;
  toggleMuteAllVideoClips: () => void;
  setAspectRatio: (ar: AspectRatioConfig) => void;
  setBeatMarkers: (markers: BeatMarker[]) => void;
  applyBeatPulseToClips: (enabled: boolean) => void;
  applyTransitionToAllClips: (transition: VideoClip['transitionIn']) => void;
  getTotalDuration: () => number;
}

function createDefaultVideoClip(asset: MediaAsset, startTime: number): VideoClip {
  return {
    id: uid('vclip'),
    mediaId: asset.id,
    name: asset.name,
    mediaType: asset.type === 'image' ? 'image' : 'video',
    startTime,
    duration: asset.type === 'image' ? 5 : asset.duration,
    sourceStart: 0,
    sourceDuration: asset.type === 'image' ? 5 : asset.duration,
    volume: 100,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    noiseReduction: false,
    speed: 1,
    speedCurve: [],
    reverse: false,
    freezeFrame: false,
    fitMode: 'contain',
    scale: 1,
    posX: 0,
    posY: 0,
    rotation: 0,
    flipH: false,
    flipV: false,
    opacity: 100,
    blendMode: 'source-over',
    colorGrading: { ...DEFAULT_COLOR_GRADING },
    chromaKey: {
      enabled: false,
      color: '#00ff00',
      similarity: 35,
      smoothness: 15,
      spillReduction: 30,
    },
    bgRemoval: {
      enabled: false,
      mode: 'transparent',
      bgColor: '#0B0F17',
      blurAmount: 12,
    },
    faceLight: {
      enabled: false,
      intensity: 40,
      softness: 60,
      detectedBox: null,
    },
    stabilization: {
      enabled: false,
      strength: 70,
      frames: [],
    },
    transitionIn: {
      type: 'none',
      duration: 0.6,
    },
    beatPulse: false,
    keyframes: [],
  };
}

function cloneProject(p: ProjectData): ProjectData {
  return JSON.parse(JSON.stringify(p)) as ProjectData;
}

function packVideoClipsInOrder(clips: VideoClip[], overlayClips?: VideoClip[]): void {
  let cursor = 0;
  for (const clip of clips) {
    clip.startTime = Number(cursor.toFixed(4));
    cursor += clip.duration;
  }
  if (overlayClips && overlayClips.length > 0) {
    for (const ov of overlayClips) {
      if (!ov.linkedMainClipId) continue;
      const parent = clips.find((c) => c.id === ov.linkedMainClipId);
      if (parent) {
        ov.startTime = Number(Math.max(0, parent.startTime + (ov.linkedOffset ?? 0)).toFixed(4));
      }
    }
  }
}

function insertVideoClipAtTime(
  d: ProjectData,
  asset: MediaAsset,
  targetTime: number
): VideoClip {
  d.videoClips.sort((a, b) => a.startTime - b.startTime);
  const newClip = createDefaultVideoClip(asset, targetTime);
  newClip.muted = d.masterMuted;

  // Never cut existing clips: insert to the left or right based on each clip's midpoint
  let insertIdx = 0;
  for (const c of d.videoClips) {
    const mid = c.startTime + c.duration / 2;
    if (targetTime >= mid) {
      insertIdx++;
    }
  }
  d.videoClips.splice(insertIdx, 0, newClip);
  packVideoClipsInOrder(d.videoClips, d.overlayClips);
  return newClip;
}

export const useEditorStore = create<EditorState>((set, get) => {
  const commit = (mutator: (draft: ProjectData) => void, recordHistory = true) => {
    const current = get().project;
    if (!current) return;
    const prevSnapshot = recordHistory ? cloneProject(current) : null;
    const next = cloneProject(current);
    mutator(next);
    next.updatedAt = Date.now();
    set((state) => ({
      project: next,
      past: prevSnapshot
        ? [...state.past.slice(-(MAX_HISTORY - 1)), prevSnapshot]
        : state.past,
      future: recordHistory ? [] : state.future,
    }));
  };

  return {
    project: null,
    mediaUrls: {},
    mediaBlobs: {},
    playhead: 0,
    isPlaying: false,
    zoom: 70,
    snapEnabled: true,
    selection: null,
    past: [],
    future: [],
    isSaving: false,
    lastSavedAt: null,
    statusMessage: null,
    pickedUpClip: null,

    createProject: async (name, type = 'video') => {
      // Revoke any previous URLs
      const oldUrls = get().mediaUrls;
      Object.values(oldUrls).forEach((u) => URL.revokeObjectURL(u));

      const project: ProjectData = {
        id: uid('proj'),
        name: name.trim() || 'Untitled Project',
        type,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        aspectRatio: ASPECT_RATIO_PRESETS[0],
        fps: 30,
        masterMuted: false,
        mediaAssets: [],
        videoClips: [],
        overlayClips: [],
        audioClips: [],
        textOverlays: [],
        imageOverlays: [],
        blurOverlays: [],
        beatMarkers: [],
      };
      await saveProject(project);
      set({
        project,
        mediaUrls: {},
        mediaBlobs: {},
        playhead: 0,
        isPlaying: false,
        selection: null,
        past: [],
        future: [],
        lastSavedAt: Date.now(),
      });
      return project;
    },

    openProjectById: async (id) => {
      const proj = await getProject(id);
      if (!proj) return false;
      const oldUrls = get().mediaUrls;
      Object.values(oldUrls).forEach((u) => URL.revokeObjectURL(u));

      const blobs = await getProjectMediaBlobs(id);
      const urls: Record<string, string> = {};
      for (const [mId, blob] of Object.entries(blobs)) {
        urls[mId] = URL.createObjectURL(blob);
      }
      set({
        project: proj,
        mediaUrls: urls,
        mediaBlobs: blobs,
        playhead: 0,
        isPlaying: false,
        selection: null,
        past: [],
        future: [],
        lastSavedAt: proj.updatedAt,
      });
      return true;
    },

    closeProject: () => {
      const oldUrls = get().mediaUrls;
      Object.values(oldUrls).forEach((u) => URL.revokeObjectURL(u));
      set({
        project: null,
        mediaUrls: {},
        mediaBlobs: {},
        playhead: 0,
        isPlaying: false,
        selection: null,
        past: [],
        future: [],
      });
    },

    persistProject: async (thumbnail) => {
      const proj = get().project;
      if (!proj) return;
      set({ isSaving: true });
      const toSave = thumbnail ? { ...proj, thumbnail } : proj;
      await saveProject(toSave);
      set({
        project: toSave,
        isSaving: false,
        lastSavedAt: Date.now(),
      });
    },

    renameProject: (name) => {
      commit((d) => {
        d.name = name.trim() || d.name;
      });
    },

    setPlayhead: (t) => set({ playhead: Math.max(0, t) }),
    setIsPlaying: (playing) => set({ isPlaying: playing }),
    setZoom: (z) => set({ zoom: Math.max(4, Math.min(800, Math.round(z))) }),
    setSnapEnabled: (s) => set({ snapEnabled: s }),
    setSelection: (sel) => set({ selection: sel }),
    setStatusMessage: (msg) => set({ statusMessage: msg }),
    setPickedUpClip: (item) => set({ pickedUpClip: item }),

    moveClipToMediaBin: (kind, clipId) => {
      const { project, mediaBlobs } = get();
      if (!project) return;
      commit((d) => {
        let targetClip: VideoClip | AudioClip | undefined;
        if (kind === 'video') {
          targetClip = d.videoClips.find((c) => c.id === clipId);
          d.videoClips = d.videoClips.filter((c) => c.id !== clipId);
          packVideoClipsInOrder(d.videoClips, d.overlayClips);
        } else if (kind === 'overlay') {
          targetClip = (d.overlayClips || []).find((c) => c.id === clipId);
          d.overlayClips = (d.overlayClips || []).filter((c) => c.id !== clipId);
        } else if (kind === 'audio') {
          targetClip = d.audioClips.find((c) => c.id === clipId);
          d.audioClips = d.audioClips.filter((c) => c.id !== clipId);
        }
        if (!targetClip) return;

        const alreadyInBin = d.mediaAssets.some((a) => a.id === targetClip!.mediaId);
        if (!alreadyInBin) {
          const blob = mediaBlobs[targetClip.mediaId];
          const isAudio = kind === 'audio';
          const mediaType = isAudio
            ? 'audio'
            : (targetClip as VideoClip).mediaType === 'image'
            ? 'image'
            : 'video';
          d.mediaAssets.push({
            id: targetClip.mediaId,
            name: targetClip.name,
            type: mediaType,
            mimeType: blob?.type || (isAudio ? 'audio/mp3' : 'video/mp4'),
            size: blob?.size || 0,
            duration: targetClip.sourceDuration || targetClip.duration,
          });
        }
      });
      set({
        selection: null,
        statusMessage: 'Moved clip to Project Media!',
      });
    },

    undo: () => {
      const { past, future, project } = get();
      if (past.length === 0 || !project) return;
      const previous = past[past.length - 1];
      set({
        project: previous,
        past: past.slice(0, -1),
        future: [cloneProject(project), ...future],
      });
    },

    redo: () => {
      const { past, future, project } = get();
      if (future.length === 0 || !project) return;
      const next = future[0];
      set({
        project: next,
        past: [...past, cloneProject(project)],
        future: future.slice(1),
      });
    },

    importMedia: async (files, asAudioOnly = false) => {
      const proj = get().project;
      if (!proj) return;
      const fileArr = Array.from(files);
      let audioCursor = get().playhead;
      let videoCursor = get().playhead;

      for (const file of fileArr) {
        try {
          const forcedType = asAudioOnly ? 'audio' : undefined;
          const { asset, url } = await probeMediaFile(file, file.name, forcedType);
          await saveMediaBlob(asset.id, proj.id, file);
          set((state) => ({
            mediaUrls: { ...state.mediaUrls, [asset.id]: url },
            mediaBlobs: { ...state.mediaBlobs, [asset.id]: file },
          }));
          commit((d) => {
            d.mediaAssets.push(asset);
            if (asAudioOnly || asset.type === 'audio') {
              const clipStart = audioCursor;
              d.audioClips.push({
                id: uid('aclip'),
                mediaId: asset.id,
                name: asset.name,
                startTime: clipStart,
                duration: asset.duration,
                sourceStart: 0,
                sourceDuration: asset.duration,
                volume: 100,
                muted: d.masterMuted,
                fadeIn: 0,
                fadeOut: 0,
                noiseReduction: false,
                speed: 1,
              });
              audioCursor += asset.duration;
            } else {
              const inserted = insertVideoClipAtTime(d, asset, videoCursor);
              videoCursor = inserted.startTime + inserted.duration;
              set({ selection: { kind: 'video', id: inserted.id } });
            }
          });
        } catch (err) {
          console.error('Failed to import media:', err);
          set({ statusMessage: `Failed to import ${file.name}` });
        }
      }
    },

    clearMediaBin: () => {
      commit((d) => {
        d.mediaAssets = [];
      });
      set({ statusMessage: 'Cleared Project Media list (timeline clips kept).' });
    },

    addVideoClipFromAsset: (assetId, atTime) => {
      const proj = get().project;
      if (!proj) return;
      const asset = proj.mediaAssets.find((a) => a.id === assetId);
      if (!asset || asset.type === 'audio') return;
      const targetTime = atTime !== undefined ? atTime : get().playhead;
      commit((d) => {
        const clip = insertVideoClipAtTime(d, asset, targetTime);
        set({ selection: { kind: 'video', id: clip.id } });
      });
    },

    addAudioClipFromAsset: (assetId, atTime) => {
      const proj = get().project;
      if (!proj) return;
      const asset = proj.mediaAssets.find((a) => a.id === assetId);
      if (!asset) return;
      commit((d) => {
        const startAudio = atTime !== undefined ? atTime : get().playhead;
        const clip: AudioClip = {
          id: uid('aclip'),
          mediaId: asset.id,
          name: asset.name,
          startTime: startAudio,
          duration: asset.duration || 5,
          sourceStart: 0,
          sourceDuration: asset.duration || 5,
          volume: 100,
          muted: d.masterMuted,
          fadeIn: 0,
          fadeOut: 0,
          noiseReduction: false,
          speed: 1,
        };
        d.audioClips.push(clip);
        set({ selection: { kind: 'audio', id: clip.id } });
      });
    },

    addImageOverlayFromAsset: (assetId, atTime) => {
      const proj = get().project;
      if (!proj) return;
      const asset = proj.mediaAssets.find((a) => a.id === assetId);
      if (!asset || asset.type !== 'image') return;
      commit((d) => {
        const overlay: ImageOverlay = {
          id: uid('imgov'),
          mediaId: asset.id,
          name: asset.name,
          startTime: atTime ?? get().playhead,
          duration: 4,
          x: 50,
          y: 50,
          width: 30,
          opacity: 100,
          rotation: 0,
          blendMode: 'source-over',
        };
        d.imageOverlays.push(overlay);
        set({ selection: { kind: 'image', id: overlay.id } });
      });
    },

    updateVideoClip: (id, patch, recordHistory = true) => {
      commit((d) => {
        d.videoClips.sort((a, b) => a.startTime - b.startTime);
        const idx = d.videoClips.findIndex((c) => c.id === id);
        if (idx !== -1) {
          d.videoClips[idx] = { ...d.videoClips[idx], ...patch };
          if (patch.duration !== undefined || patch.startTime !== undefined) {
            packVideoClipsInOrder(d.videoClips, d.overlayClips);
          }
        }
      }, recordHistory);
    },

    updateOverlayClip: (id, patch, recordHistory = true) => {
      commit((d) => {
        if (!d.overlayClips) d.overlayClips = [];
        const idx = d.overlayClips.findIndex((c) => c.id === id);
        if (idx !== -1) {
          d.overlayClips[idx] = { ...d.overlayClips[idx], ...patch };
        }
      }, recordHistory);
    },

    duplicateClipToOverlay: () => {
      const { selection, project } = get();
      if (!project || selection?.kind !== 'video') return;
      const srcClip = project.videoClips.find((c) => c.id === selection.id);
      if (!srcClip) return;
      let newOverlayId = '';
      commit((d) => {
        if (!d.overlayClips) d.overlayClips = [];
        const copy = cloneProject({ ...d, videoClips: [srcClip] }).videoClips[0];
        copy.id = uid('ovclip');
        newOverlayId = copy.id;
        d.overlayClips.push(copy);
      });
      if (newOverlayId) {
        set({
          selection: { kind: 'overlay', id: newOverlayId },
          statusMessage: 'Added copy to Overlay track!',
        });
      }
    },

    toggleLinkOverlayToMain: () => {
      const { selection, project } = get();
      if (!project || selection?.kind !== 'overlay') return;
      const ov = (project.overlayClips || []).find((c) => c.id === selection.id);
      if (!ov) return;

      if (ov.linkedMainClipId) {
        commit((d) => {
          const target = (d.overlayClips || []).find((c) => c.id === ov.id);
          if (target) {
            target.linkedMainClipId = undefined;
            target.linkedOffset = undefined;
          }
        });
        set({ statusMessage: 'Unlinked overlay from main clip.' });
        return;
      }

      // Find the main video clip under the overlay's center (or startTime)
      const ovCenter = ov.startTime + ov.duration / 2;
      const sortedMain = [...project.videoClips].sort((a, b) => a.startTime - b.startTime);
      const mainClip =
        sortedMain.find((c) => ovCenter >= c.startTime && ovCenter <= c.startTime + c.duration) ||
        sortedMain.find((c) => ov.startTime >= c.startTime && ov.startTime <= c.startTime + c.duration) ||
        sortedMain[0];

      if (!mainClip) {
        set({ statusMessage: 'No main video clip found to link with.' });
        return;
      }

      commit((d) => {
        const target = (d.overlayClips || []).find((c) => c.id === ov.id);
        if (target) {
          target.linkedMainClipId = mainClip.id;
          target.linkedOffset = Number((ov.startTime - mainClip.startTime).toFixed(4));
        }
      });
      set({ statusMessage: `Linked overlay to "${mainClip.name}"!` });
    },

    updateAudioClip: (id, patch, recordHistory = true) => {
      commit((d) => {
        const idx = d.audioClips.findIndex((c) => c.id === id);
        if (idx !== -1) {
          d.audioClips[idx] = { ...d.audioClips[idx], ...patch };
        }
      }, recordHistory);
    },

    addTextOverlay: (partial) => {
      const start = get().playhead;
      const id = uid('txt');
      commit((d) => {
        d.textOverlays.push({
          id,
          text: 'Double click or edit text',
          startTime: start,
          duration: 4,
          x: 50,
          y: 50,
          fontFamily: 'Montserrat',
          fontSize: 56,
          fontWeight: 700,
          color: '#FFFFFF',
          strokeColor: '#000000',
          strokeWidth: 4,
          bgColor: '#000000',
          bgOpacity: 0,
          bgPadding: 14,
          bgRadius: 10,
          shadow: true,
          align: 'center',
          opacity: 100,
          rotation: 0,
          animation: 'none',
          animationDuration: 0.4,
          ...partial,
        });
      });
      set({ selection: { kind: 'text', id } });
    },

    updateTextOverlay: (id, patch, recordHistory = true) => {
      commit((d) => {
        const idx = d.textOverlays.findIndex((t) => t.id === id);
        if (idx !== -1) {
          d.textOverlays[idx] = { ...d.textOverlays[idx], ...patch };
        }
      }, recordHistory);
    },

    updateImageOverlay: (id, patch, recordHistory = true) => {
      commit((d) => {
        const idx = d.imageOverlays.findIndex((o) => o.id === id);
        if (idx !== -1) {
          d.imageOverlays[idx] = { ...d.imageOverlays[idx], ...patch };
        }
      }, recordHistory);
    },

    addBlurOverlay: (shape = 'square') => {
      const start = get().playhead;
      const id = uid('blur');
      const isSquareLike = shape === 'square' || shape === 'circle' || shape === 'diamond' || shape === 'star' || shape === 'heart';
      commit((d) => {
        if (!d.blurOverlays) d.blurOverlays = [];
        d.blurOverlays.push({
          id,
          shape,
          startTime: start,
          duration: 4,
          x: 50,
          y: 50,
          width: 28,
          height: isSquareLike ? 28 : 20,
          blurAmount: 18,
          rotation: 0,
          opacity: 100,
        });
      });
      set({ selection: { kind: 'blur', id } });
    },

    updateBlurOverlay: (id, patch, recordHistory = true) => {
      commit((d) => {
        if (!d.blurOverlays) d.blurOverlays = [];
        const idx = d.blurOverlays.findIndex((b) => b.id === id);
        if (idx !== -1) {
          d.blurOverlays[idx] = { ...d.blurOverlays[idx], ...patch };
        }
      }, recordHistory);
    },

    splitAtPlayhead: () => {
      const { project, playhead, selection } = get();
      if (!project) return;

      commit((d) => {
        // Try selected target first, otherwise any video clip under playhead
        if (selection?.kind === 'audio') {
          const idx = d.audioClips.findIndex((c) => c.id === selection.id);
          if (idx !== -1) {
            const c = d.audioClips[idx];
            if (playhead > c.startTime + 0.05 && playhead < c.startTime + c.duration - 0.05) {
              const leftDur = playhead - c.startTime;
              const rightDur = c.duration - leftDur;
              const rightClip: AudioClip = {
                ...c,
                id: uid('aclip'),
                startTime: playhead,
                duration: rightDur,
                sourceStart: c.sourceStart + leftDur * c.speed,
              };
              c.duration = leftDur;
              d.audioClips.splice(idx + 1, 0, rightClip);
              return;
            }
          }
        }

        if (selection?.kind === 'text') {
          const idx = d.textOverlays.findIndex((t) => t.id === selection.id);
          if (idx !== -1) {
            const t = d.textOverlays[idx];
            if (playhead > t.startTime + 0.05 && playhead < t.startTime + t.duration - 0.05) {
              const leftDur = playhead - t.startTime;
              const rightText: TextOverlay = {
                ...t,
                id: uid('txt'),
                startTime: playhead,
                duration: t.duration - leftDur,
              };
              t.duration = leftDur;
              d.textOverlays.splice(idx + 1, 0, rightText);
              return;
            }
          }
        }

        if (selection?.kind === 'overlay' && d.overlayClips) {
          const idx = d.overlayClips.findIndex((c) => c.id === selection.id);
          if (idx !== -1) {
            const c = d.overlayClips[idx];
            if (playhead > c.startTime + 0.05 && playhead < c.startTime + c.duration - 0.05) {
              const leftDur = playhead - c.startTime;
              const rightDur = c.duration - leftDur;
              const rightClip: VideoClip = {
                ...cloneProject({ ...d, videoClips: [c] }).videoClips[0],
                id: uid('ovclip'),
                startTime: playhead,
                duration: rightDur,
                sourceStart: c.sourceStart + leftDur * c.speed,
              };
              c.duration = leftDur;
              d.overlayClips.splice(idx + 1, 0, rightClip);
              set({ selection: { kind: 'overlay', id: rightClip.id } });
              return;
            }
          }
        }

        // Video clip split
        const targetId = selection?.kind === 'video' ? selection.id : null;
        const vIdx = d.videoClips.findIndex((c) =>
          targetId
            ? c.id === targetId && playhead > c.startTime + 0.05 && playhead < c.startTime + c.duration - 0.05
            : playhead > c.startTime + 0.05 && playhead < c.startTime + c.duration - 0.05
        );
        if (vIdx !== -1) {
          const c = d.videoClips[vIdx];
          const leftDur = playhead - c.startTime;
          const rightDur = c.duration - leftDur;
          const rightClip: VideoClip = {
            ...cloneProject({ ...d, videoClips: [c] }).videoClips[0],
            id: uid('vclip'),
            startTime: playhead,
            duration: rightDur,
            sourceStart: c.sourceStart + leftDur * c.speed,
          };
          c.duration = leftDur;
          d.videoClips.splice(vIdx + 1, 0, rightClip);
          set({ selection: { kind: 'video', id: rightClip.id } });
        }
      });
    },

    deleteSelected: () => {
      const sel = get().selection;
      if (!sel) return;
      let nextSelection: SelectionTarget = null;
      commit((d) => {
        if (sel.kind === 'video') {
          d.videoClips.sort((a, b) => a.startTime - b.startTime);
          const idx = d.videoClips.findIndex((c) => c.id === sel.id);
          d.videoClips = d.videoClips.filter((c) => c.id !== sel.id);
          packVideoClipsInOrder(d.videoClips, d.overlayClips);
          if (d.videoClips.length > 0) {
            const nextClip = d.videoClips[Math.min(idx, d.videoClips.length - 1)];
            nextSelection = { kind: 'video', id: nextClip.id };
          }
        } else if (sel.kind === 'overlay') {
          const list = d.overlayClips || [];
          list.sort((a, b) => a.startTime - b.startTime);
          const idx = list.findIndex((c) => c.id === sel.id);
          d.overlayClips = list.filter((c) => c.id !== sel.id);
          if (d.overlayClips.length > 0) {
            const nextItem = d.overlayClips[Math.min(idx, d.overlayClips.length - 1)];
            nextSelection = { kind: 'overlay', id: nextItem.id };
          }
        } else if (sel.kind === 'audio') {
          d.audioClips.sort((a, b) => a.startTime - b.startTime);
          const idx = d.audioClips.findIndex((c) => c.id === sel.id);
          d.audioClips = d.audioClips.filter((c) => c.id !== sel.id);
          if (d.audioClips.length > 0) {
            const nextClip = d.audioClips[Math.min(idx, d.audioClips.length - 1)];
            nextSelection = { kind: 'audio', id: nextClip.id };
          }
        } else if (sel.kind === 'blur' && d.blurOverlays) {
          const orig = d.blurOverlays.find((b) => b.id === sel.id);
          if (orig) {
            const copy = { ...orig, id: uid('blur'), startTime: orig.startTime + orig.duration };
            d.blurOverlays.push(copy);
          }
        } else if (sel.kind === 'text') {
          d.textOverlays.sort((a, b) => a.startTime - b.startTime);
          const idx = d.textOverlays.findIndex((t) => t.id === sel.id);
          d.textOverlays = d.textOverlays.filter((t) => t.id !== sel.id);
          if (d.textOverlays.length > 0) {
            const nextItem = d.textOverlays[Math.min(idx, d.textOverlays.length - 1)];
            nextSelection = { kind: 'text', id: nextItem.id };
          }
        } else if (sel.kind === 'image') {
          d.imageOverlays.sort((a, b) => a.startTime - b.startTime);
          const idx = d.imageOverlays.findIndex((o) => o.id === sel.id);
          d.imageOverlays = d.imageOverlays.filter((o) => o.id !== sel.id);
          if (d.imageOverlays.length > 0) {
            const nextItem = d.imageOverlays[Math.min(idx, d.imageOverlays.length - 1)];
            nextSelection = { kind: 'image', id: nextItem.id };
          }
        } else if (sel.kind === 'blur') {
          const list = d.blurOverlays || [];
          list.sort((a, b) => a.startTime - b.startTime);
          const idx = list.findIndex((b) => b.id === sel.id);
          d.blurOverlays = list.filter((b) => b.id !== sel.id);
          if (d.blurOverlays.length > 0) {
            const nextItem = d.blurOverlays[Math.min(idx, d.blurOverlays.length - 1)];
            nextSelection = { kind: 'blur', id: nextItem.id };
          }
        }
      });
      set({ selection: nextSelection });
    },

    duplicateSelected: () => {
      const sel = get().selection;
      if (!sel) return;
      commit((d) => {
        if (sel.kind === 'video') {
          d.videoClips.sort((a, b) => a.startTime - b.startTime);
          const idx = d.videoClips.findIndex((c) => c.id === sel.id);
          if (idx !== -1) {
            const orig = d.videoClips[idx];
            const copy = cloneProject({ ...d, videoClips: [orig] }).videoClips[0];
            copy.id = uid('vclip');
            d.videoClips.splice(idx + 1, 0, copy);
            packVideoClipsInOrder(d.videoClips, d.overlayClips);
          }
        } else if (sel.kind === 'overlay' && d.overlayClips) {
          const orig = d.overlayClips.find((c) => c.id === sel.id);
          if (orig) {
            const copy = cloneProject({ ...d, videoClips: [orig] }).videoClips[0];
            copy.id = uid('ovclip');
            copy.startTime = orig.startTime + orig.duration;
            d.overlayClips.push(copy);
          }
        } else if (sel.kind === 'audio') {
          const orig = d.audioClips.find((c) => c.id === sel.id);
          if (orig) {
            const copy = { ...orig, id: uid('aclip'), startTime: orig.startTime + orig.duration };
            d.audioClips.push(copy);
          }
        } else if (sel.kind === 'blur' && d.blurOverlays) {
          const orig = d.blurOverlays.find((b) => b.id === sel.id);
          if (orig) {
            const copy = { ...orig, id: uid('blur'), startTime: orig.startTime + orig.duration };
            d.blurOverlays.push(copy);
          }
        } else if (sel.kind === 'text') {
          const orig = d.textOverlays.find((t) => t.id === sel.id);
          if (orig) {
            const copy = { ...orig, id: uid('txt'), startTime: orig.startTime + orig.duration };
            d.textOverlays.push(copy);
          }
        }
      });
    },

    joinClipsSequentially: () => {
      commit((d) => {
        d.videoClips.sort((a, b) => a.startTime - b.startTime);
        packVideoClipsInOrder(d.videoClips, d.overlayClips);
      });
    },

    reorderVideoClipToTime: (id, targetCenterTime) => {
      commit((d) => {
        d.videoClips.sort((a, b) => a.startTime - b.startTime);
        const currentIdx = d.videoClips.findIndex((c) => c.id === id);
        if (currentIdx === -1) return;
        const [dragged] = d.videoClips.splice(currentIdx, 1);

        // Find insertion index based on midpoints of remaining clips
        let insertIdx = 0;
        let cursor = 0;
        for (const other of d.videoClips) {
          const mid = cursor + other.duration / 2;
          if (targetCenterTime > mid) {
            insertIdx++;
          }
          cursor += other.duration;
        }
        d.videoClips.splice(insertIdx, 0, dragged);
        packVideoClipsInOrder(d.videoClips, d.overlayClips);
      }, false);
    },

    detachAudioFromSelected: () => {
      const { selection, project } = get();
      if (!project || selection?.kind !== 'video') return;
      const vClip = project.videoClips.find((c) => c.id === selection.id);
      if (!vClip || vClip.mediaType !== 'video') return;
      commit((d) => {
        const target = d.videoClips.find((c) => c.id === vClip.id);
        if (!target) return;
        target.muted = true;
        const audioClip: AudioClip = {
          id: uid('aclip'),
          mediaId: target.mediaId,
          name: `${target.name} (Audio)`,
          startTime: target.startTime,
          duration: target.duration,
          sourceStart: target.sourceStart,
          sourceDuration: target.sourceDuration,
          volume: target.volume,
          muted: false,
          fadeIn: target.fadeIn,
          fadeOut: target.fadeOut,
          noiseReduction: target.noiseReduction,
          speed: target.speed,
        };
        d.audioClips.push(audioClip);
      });
    },

    freezeFrameAtPlayhead: () => {
      const { project, playhead } = get();
      if (!project) return;
      const vClip = project.videoClips.find(
        (c) => playhead >= c.startTime && playhead <= c.startTime + c.duration
      );
      if (!vClip) return;
      commit((d) => {
        const idx = d.videoClips.findIndex((c) => c.id === vClip.id);
        if (idx === -1) return;
        const c = d.videoClips[idx];
        const freezeOffset = c.sourceStart + (playhead - c.startTime) * c.speed;
        const freezeDur = 2.0;

        // If in middle of clip, split and insert freeze frame
        if (playhead > c.startTime + 0.05 && playhead < c.startTime + c.duration - 0.05) {
          const leftDur = playhead - c.startTime;
          const rightDur = c.duration - leftDur;
          const rightClip: VideoClip = {
            ...cloneProject({ ...d, videoClips: [c] }).videoClips[0],
            id: uid('vclip'),
            startTime: playhead + freezeDur,
            duration: rightDur,
            sourceStart: freezeOffset,
          };
          c.duration = leftDur;
          const freezeClip: VideoClip = {
            ...cloneProject({ ...d, videoClips: [c] }).videoClips[0],
            id: uid('vclip'),
            name: `${c.name} (Freeze)`,
            startTime: playhead,
            duration: freezeDur,
            sourceStart: freezeOffset,
            freezeFrame: true,
            muted: true,
          };
          // Shift subsequent clips by freezeDur
          for (let i = idx + 1; i < d.videoClips.length; i++) {
            d.videoClips[i].startTime += freezeDur;
          }
          d.videoClips.splice(idx + 1, 0, freezeClip, rightClip);
        }
      });
    },

    toggleMasterMute: () => {
      commit((d) => {
        d.masterMuted = !d.masterMuted;
        for (const c of d.videoClips) c.muted = d.masterMuted;
        for (const ov of d.overlayClips || []) ov.muted = d.masterMuted;
        for (const a of d.audioClips) a.muted = d.masterMuted;
      });
    },

    toggleMuteAllVideoClips: () => {
      commit((d) => {
        const allMuted = d.videoClips.length > 0 && d.videoClips.every((c) => c.muted);
        for (const c of d.videoClips) {
          c.muted = !allMuted;
        }
      });
    },

    setAspectRatio: (ar) => {
      commit((d) => {
        d.aspectRatio = ar;
      });
    },

    setBeatMarkers: (markers) => {
      commit((d) => {
        d.beatMarkers = markers;
      });
    },

    applyBeatPulseToClips: (enabled) => {
      commit((d) => {
        for (const c of d.videoClips) {
          c.beatPulse = enabled;
        }
      });
    },

    applyTransitionToAllClips: (transition) => {
      commit((d) => {
        const sorted = [...d.videoClips].sort((a, b) => a.startTime - b.startTime);
        // Apply to every clip after the first (or all clips with a preceding clip)
        for (let i = 1; i < sorted.length; i++) {
          const target = d.videoClips.find((c) => c.id === sorted[i].id);
          if (target) {
            target.transitionIn = { ...transition };
          }
        }
      });
    },

    getTotalDuration: () => {
      const p = get().project;
      if (!p) return 0;
      const vMax = p.videoClips.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
      const ovMax = (p.overlayClips || []).reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
      const aMax = p.audioClips.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
      const tMax = p.textOverlays.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
      const iMax = p.imageOverlays.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
      const bMax = (p.blurOverlays || []).reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
      return Math.max(vMax, ovMax, aMax, tMax, iMax, bMax, 0);
    },
  };
});
