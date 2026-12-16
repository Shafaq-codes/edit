import React, { useEffect, useState } from 'react';
import {
  Film,
  Image as ImageIcon,
  Plus,
  Trash2,
  FolderOpen,
  Clock,
  HardDrive,
  Edit3,
  Check,
  X,
  Search,
} from 'lucide-react';
import { deleteProject, listProjects, saveProject } from '../storage/indexedDb';
import type { ProjectData } from '../types/editor';
import { useEditorStore } from '../store/useEditorStore';
import { usePhotoStore } from '../store/usePhotoStore';

interface HomeDashboardProps {
  onOpenVideoEditor: () => void;
  onOpenPhotoEditor: () => void;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  onOpenVideoEditor,
  onOpenPhotoEditor,
}) => {
  const [projects, setProjects] = useState<ProjectData[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const createProject = useEditorStore((s) => s.createProject);
  const openProjectById = useEditorStore((s) => s.openProjectById);
  const createPhotoProject = usePhotoStore((s) => s.createPhotoProject);
  const openPhotoProjectById = usePhotoStore((s) => s.openPhotoProjectById);

  const refresh = async () => {
    setLoading(true);
    try {
      const list = await listProjects();
      setProjects(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const handleCreateVideoProject = async () => {
    const existingNames = new Set(projects.map((p) => p.name.toLowerCase()));
    let num = projects.length + 1;
    while (existingNames.has(`project ${num}`)) {
      num += 1;
    }
    const title = `Project ${num}`;
    await createProject(title, 'video');
    onOpenVideoEditor();
  };

  const handleCreatePhotoProject = async () => {
    const existingNames = new Set(projects.map((p) => p.name.toLowerCase()));
    let num = projects.length + 1;
    while (existingNames.has(`photo project ${num}`)) {
      num += 1;
    }
    const title = `Photo Project ${num}`;
    await createPhotoProject(title);
    onOpenPhotoEditor();
  };

  const handleOpenProject = async (proj: ProjectData) => {
    if (proj.type === 'photo') {
      const ok = await openPhotoProjectById(proj.id);
      if (ok) onOpenPhotoEditor();
      return;
    }
    const ok = await openProjectById(proj.id);
    if (ok) onOpenVideoEditor();
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm('Delete this project and its saved media from browser storage?')) return;
    await deleteProject(id);
    await refresh();
  };

  const handleRenameSave = async (proj: ProjectData, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!editingName.trim()) {
      setEditingId(null);
      return;
    }
    await saveProject({ ...proj, name: editingName.trim() });
    setEditingId(null);
    await refresh();
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
      {/* Simple Header */}
      <header className="border-b border-slate-800 bg-[#0F1521] px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-indigo-600 flex items-center justify-center">
            <Film className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-white">Video &amp; Photo Editor</h1>
            <p className="text-xs text-slate-400">
              Local Browser Editor (100% Free &amp; Private)
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-400 bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-md">
          <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
          <span>Saved locally in IndexedDB</span>
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto px-6 py-8 flex-1 space-y-8">
        {/* Two Main Editor Choices */}
        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400 mb-4">
            Choose Editor Mode
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Video Editor Card */}
            <button
              type="button"
              onClick={() => void handleCreateVideoProject()}
              className="text-left bg-[#111827] hover:bg-[#161F33] border border-slate-800 hover:border-indigo-500/70 rounded-xl p-6 flex items-start gap-4 cursor-pointer"
            >
              <div className="w-12 h-12 rounded-lg bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center shrink-0">
                <Film className="w-6 h-6 text-indigo-400" />
              </div>
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-bold text-white">Video Editor</h3>
                  <span className="inline-flex items-center gap-1 text-xs font-medium bg-indigo-600 text-white px-2.5 py-1 rounded-md">
                    <Plus className="w-3.5 h-3.5" /> New Project
                  </span>
                </div>
                <p className="text-sm text-slate-400 mt-1.5">
                  Multi-track timeline, trim/join, speed curves, beat keyframes, transitions, face
                  brightness, color grading, chroma key, background removal, stabilization &amp; MP4/MP3 export.
                </p>
              </div>
            </button>

            {/* Photo Editor Card */}
            <button
              type="button"
              onClick={handleCreatePhotoProject}
              className="text-left bg-[#111827] hover:bg-[#161F33] border border-slate-800 hover:border-cyan-500/60 rounded-xl p-6 flex items-start gap-4 cursor-pointer"
            >
              <div className="w-12 h-12 rounded-lg bg-cyan-600/20 border border-cyan-500/30 flex items-center justify-center shrink-0">
                <ImageIcon className="w-6 h-6 text-cyan-400" />
              </div>
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-bold text-white">Photo Editor</h3>
                  <span className="text-xs font-medium bg-cyan-600/20 text-cyan-300 border border-cyan-500/30 px-2.5 py-1 rounded-md flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5" /> New Project
                  </span>
                </div>
                <p className="text-sm text-slate-400 mt-1.5">
                  Crop, rotate &amp; flip, color/light adjustments, filters, AI background removal,
                  face brightness, shape blur, layers, rich text &amp; freehand drawing.
                </p>
              </div>
            </button>
          </div>
        </section>

        {/* Saved Projects */}
        <section>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
              Your Saved Projects ({projects.length})
            </h2>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search projects..."
                  className="bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-md pl-8 pr-7 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none w-48 sm:w-56"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleCreateVideoProject()}
                className="inline-flex items-center gap-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-1.5 rounded-md border border-slate-700 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" /> Create Video Project
              </button>
            </div>
          </div>

          {loading ? (
            <div className="text-sm text-slate-400 py-8 text-center border border-slate-800 rounded-xl bg-[#111827]">
              Loading saved projects...
            </div>
          ) : projects.length === 0 ? (
            <div className="text-center py-12 border border-dashed border-slate-800 rounded-xl bg-[#0F1521]">
              <FolderOpen className="w-10 h-10 text-slate-600 mx-auto mb-3" />
              <p className="text-sm font-medium text-slate-300">No saved projects yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Click &ldquo;Video Editor&rdquo; above to start your first project. It will auto-save here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {projects
                .filter((p) =>
                  p.name.toLowerCase().includes(searchQuery.trim().toLowerCase())
                )
                .map((proj) => {
                const clipCount = proj.videoClips.length;
                const dur = proj.videoClips.reduce(
                  (m, c) => Math.max(m, c.startTime + c.duration),
                  0
                );
                return (
                  <div
                    key={proj.id}
                    onClick={() => void handleOpenProject(proj)}
                    className="bg-[#111827] hover:bg-[#161F33] border border-slate-800 hover:border-indigo-500/60 rounded-xl overflow-hidden cursor-pointer flex flex-col"
                  >
                    <div className="h-32 bg-slate-900 relative flex items-center justify-center border-b border-slate-800">
                      {proj.thumbnail ? (
                        <img
                          src={proj.thumbnail}
                          alt={proj.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Film className="w-8 h-8 text-slate-700" />
                      )}
                      <span className="absolute top-2 left-2 text-[10px] font-semibold uppercase bg-black/70 text-slate-200 px-2 py-0.5 rounded">
                        {proj.aspectRatio.id}
                      </span>
                      <span className="absolute bottom-2 right-2 text-[10px] font-mono bg-black/75 text-slate-200 px-1.5 py-0.5 rounded">
                        {dur.toFixed(1)}s
                      </span>
                    </div>

                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                      {editingId === proj.id ? (
                        <div
                          className="flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            className="flex-1 bg-slate-900 border border-indigo-500 rounded px-2 py-1 text-xs text-white focus:outline-none"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={(e) => void handleRenameSave(proj, e)}
                            className="p-1 text-emerald-400 hover:bg-slate-800 rounded"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingId(null);
                            }}
                            className="p-1 text-slate-400 hover:bg-slate-800 rounded"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-semibold text-white truncate">
                            {proj.name}
                          </h3>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              title="Rename"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingId(proj.id);
                                setEditingName(proj.name);
                              }}
                              className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete"
                              onClick={(e) => void handleDelete(proj.id, e)}
                              className="p-1 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(proj.updatedAt).toLocaleDateString()}
                        </span>
                        <span>{clipCount} clip{clipCount === 1 ? '' : 's'}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
