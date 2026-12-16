import { create } from 'zustand';
import { ASPECT_RATIO_PRESETS, type ProjectData } from '../types/editor';
import {
  DEFAULT_PHOTO_ADJUSTMENTS,
  type PhotoBlurLayer,
  type PhotoDrawStroke,
  type PhotoImageLayer,
  type PhotoProjectState,
  type PhotoSelection,
  type PhotoTextLayer,
} from '../types/photo';
import {
  getProject,
  getProjectMediaBlobs,
  saveMediaBlob,
  saveProject,
} from '../storage/indexedDb';
import { probeMediaFile, uid } from '../utils/mediaUtils';

const MAX_HISTORY = 35;

export function createInitialPhotoState(): PhotoProjectState {
  return {
    baseMediaId: null,
    baseWidth: 1080,
    baseHeight: 1080,
    frameWidth: 1080,
    frameHeight: 1080,
    fitMode: 'contain',
    frameBgColor: '#000000',
    crop: { x: 0, y: 0, w: 1, h: 1 },
    rotation: 0,
    flipH: false,
    flipV: false,
    adjustments: { ...DEFAULT_PHOTO_ADJUSTMENTS },
    faceLight: {
      enabled: false,
      intensity: 40,
      softness: 60,
      detectedBox: null,
    },
    bgRemoval: {
      enabled: false,
      mode: 'transparent',
      bgColor: '#0F172A',
      gradientStart: '#4F46E5',
      gradientEnd: '#06B6D4',
      bgMediaId: null,
    },
    blurLayers: [],
    imageLayers: [],
    textLayers: [],
    drawStrokes: [],
  };
}

function cloneProject(p: ProjectData): ProjectData {
  return JSON.parse(JSON.stringify(p)) as ProjectData;
}

interface PhotoStore {
  project: ProjectData | null;
  mediaUrls: Record<string, string>;
  selection: PhotoSelection;
  past: ProjectData[];
  future: ProjectData[];
  isSaving: boolean;
  lastSavedAt: number | null;
  statusMessage: string | null;

  createPhotoProject: (name: string) => Promise<ProjectData>;
  openPhotoProjectById: (id: string) => Promise<boolean>;
  closePhotoProject: () => void;
  persistPhotoProject: (thumbnail?: string) => Promise<void>;
  renamePhotoProject: (name: string) => void;
  setSelection: (sel: PhotoSelection) => void;
  setStatusMessage: (msg: string | null) => void;
  undo: () => void;
  redo: () => void;

  importBasePhoto: (file: File) => Promise<void>;
  importLayerPhoto: (file: File) => Promise<void>;
  importBgPhoto: (file: File) => Promise<void>;

  updatePhotoState: (
    patch: Partial<PhotoProjectState>,
    recordHistory?: boolean
  ) => void;
  addBlurLayer: (shape?: PhotoBlurLayer['shape']) => void;
  updateBlurLayer: (id: string, patch: Partial<PhotoBlurLayer>, recordHistory?: boolean) => void;
  addTextLayer: () => void;
  updateTextLayer: (id: string, patch: Partial<PhotoTextLayer>, recordHistory?: boolean) => void;
  updateImageLayer: (id: string, patch: Partial<PhotoImageLayer>, recordHistory?: boolean) => void;
  addDrawStroke: (stroke: PhotoDrawStroke) => void;
  undoDrawStroke: () => void;
  clearDrawStrokes: () => void;
  deleteSelectedLayer: () => void;
}

export const usePhotoStore = create<PhotoStore>((set, get) => {
  const commit = (
    mutator: (draft: ProjectData, ps: PhotoProjectState) => void,
    recordHistory = true
  ) => {
    const current = get().project;
    if (!current) return;
    const prevSnapshot = recordHistory ? cloneProject(current) : null;
    const next = cloneProject(current);
    if (!next.photoState) next.photoState = createInitialPhotoState();
    mutator(next, next.photoState);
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
    selection: null,
    past: [],
    future: [],
    isSaving: false,
    lastSavedAt: null,
    statusMessage: null,

    createPhotoProject: async (name) => {
      Object.values(get().mediaUrls).forEach((u) => URL.revokeObjectURL(u));
      const project: ProjectData = {
        id: uid('photo'),
        name: name.trim() || 'Photo Project 1',
        type: 'photo',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        aspectRatio: ASPECT_RATIO_PRESETS[2], // 1:1 default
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
        photoState: createInitialPhotoState(),
      };
      await saveProject(project);
      set({
        project,
        mediaUrls: {},
        selection: null,
        past: [],
        future: [],
        lastSavedAt: Date.now(),
      });
      return project;
    },

    openPhotoProjectById: async (id) => {
      const proj = await getProject(id);
      if (!proj) return false;
      Object.values(get().mediaUrls).forEach((u) => URL.revokeObjectURL(u));
      const blobs = await getProjectMediaBlobs(id);
      const urls: Record<string, string> = {};
      for (const [mId, blob] of Object.entries(blobs)) {
        urls[mId] = URL.createObjectURL(blob);
      }
      if (!proj.photoState) proj.photoState = createInitialPhotoState();
      set({
        project: proj,
        mediaUrls: urls,
        selection: null,
        past: [],
        future: [],
        lastSavedAt: proj.updatedAt,
      });
      return true;
    },

    closePhotoProject: () => {
      Object.values(get().mediaUrls).forEach((u) => URL.revokeObjectURL(u));
      set({
        project: null,
        mediaUrls: {},
        selection: null,
        past: [],
        future: [],
      });
    },

    persistPhotoProject: async (thumbnail) => {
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

    renamePhotoProject: (name) => {
      commit((d) => {
        d.name = name.trim() || d.name;
      });
    },

    setSelection: (sel) => set({ selection: sel }),
    setStatusMessage: (msg) => set({ statusMessage: msg }),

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

    importBasePhoto: async (file) => {
      const proj = get().project;
      if (!proj) return;
      const { asset, url } = await probeMediaFile(file, file.name, 'image');
      await saveMediaBlob(asset.id, proj.id, file);
      set((s) => ({ mediaUrls: { ...s.mediaUrls, [asset.id]: url } }));
      const w = asset.width || 1080;
      const h = asset.height || 1080;
      commit((d, ps) => {
        d.mediaAssets.push(asset);
        ps.baseMediaId = asset.id;
        ps.baseWidth = w;
        ps.baseHeight = h;
        ps.frameWidth = w;
        ps.frameHeight = h;
        ps.crop = { x: 0, y: 0, w: 1, h: 1 };
        d.thumbnail = asset.thumbnailUrl;
      });
    },

    importLayerPhoto: async (file) => {
      const proj = get().project;
      if (!proj) return;
      const { asset, url } = await probeMediaFile(file, file.name, 'image');
      await saveMediaBlob(asset.id, proj.id, file);
      set((s) => ({ mediaUrls: { ...s.mediaUrls, [asset.id]: url } }));
      const layerId = uid('pimg');
      commit((d, ps) => {
        d.mediaAssets.push(asset);
        ps.imageLayers.push({
          id: layerId,
          mediaId: asset.id,
          name: asset.name,
          x: 50,
          y: 50,
          width: 35,
          opacity: 100,
          rotation: 0,
          blendMode: 'source-over',
        });
      });
      set({ selection: { kind: 'image', id: layerId } });
    },

    importBgPhoto: async (file) => {
      const proj = get().project;
      if (!proj) return;
      const { asset, url } = await probeMediaFile(file, file.name, 'image');
      await saveMediaBlob(asset.id, proj.id, file);
      set((s) => ({ mediaUrls: { ...s.mediaUrls, [asset.id]: url } }));
      commit((d, ps) => {
        d.mediaAssets.push(asset);
        ps.bgRemoval.enabled = true;
        ps.bgRemoval.mode = 'image';
        ps.bgRemoval.bgMediaId = asset.id;
      });
    },

    updatePhotoState: (patch, recordHistory = true) => {
      commit((_, ps) => {
        Object.assign(ps, patch);
      }, recordHistory);
    },

    addBlurLayer: (shape = 'square') => {
      const id = uid('pblur');
      commit((_, ps) => {
        ps.blurLayers.push({
          id,
          shape,
          x: 50,
          y: 50,
          width: 28,
          height: 28,
          blurAmount: 20,
          rotation: 0,
        });
      });
      set({ selection: { kind: 'blur', id } });
    },

    updateBlurLayer: (id, patch, recordHistory = true) => {
      commit((_, ps) => {
        const idx = ps.blurLayers.findIndex((b) => b.id === id);
        if (idx !== -1) ps.blurLayers[idx] = { ...ps.blurLayers[idx], ...patch };
      }, recordHistory);
    },

    addTextLayer: () => {
      const id = uid('ptxt');
      commit((_, ps) => {
        ps.textLayers.push({
          id,
          text: 'Your Text Here',
          x: 50,
          y: 50,
          fontFamily: 'Montserrat',
          fontSize: 64,
          fontWeight: 700,
          color: '#FFFFFF',
          strokeColor: '#000000',
          strokeWidth: 4,
          bgColor: '#000000',
          bgOpacity: 0,
          bgPadding: 14,
          bgRadius: 12,
          shadow: true,
          opacity: 100,
          rotation: 0,
        });
      });
      set({ selection: { kind: 'text', id } });
    },

    updateTextLayer: (id, patch, recordHistory = true) => {
      commit((_, ps) => {
        const idx = ps.textLayers.findIndex((t) => t.id === id);
        if (idx !== -1) ps.textLayers[idx] = { ...ps.textLayers[idx], ...patch };
      }, recordHistory);
    },

    updateImageLayer: (id, patch, recordHistory = true) => {
      commit((_, ps) => {
        const idx = ps.imageLayers.findIndex((i) => i.id === id);
        if (idx !== -1) ps.imageLayers[idx] = { ...ps.imageLayers[idx], ...patch };
      }, recordHistory);
    },

    addDrawStroke: (stroke) => {
      commit((_, ps) => {
        ps.drawStrokes.push(stroke);
      });
    },

    undoDrawStroke: () => {
      commit((_, ps) => {
        ps.drawStrokes.pop();
      });
    },

    clearDrawStrokes: () => {
      commit((_, ps) => {
        ps.drawStrokes = [];
      });
    },

    deleteSelectedLayer: () => {
      const sel = get().selection;
      if (!sel) return;
      commit((_, ps) => {
        if (sel.kind === 'blur') ps.blurLayers = ps.blurLayers.filter((x) => x.id !== sel.id);
        if (sel.kind === 'image') ps.imageLayers = ps.imageLayers.filter((x) => x.id !== sel.id);
        if (sel.kind === 'text') ps.textLayers = ps.textLayers.filter((x) => x.id !== sel.id);
      });
      set({ selection: null });
    },
  };
});
