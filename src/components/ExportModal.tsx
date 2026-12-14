import React, { useState } from 'react';
import { Download, Film, Music, Camera, X } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import {
  exportAudioOnlyMp3,
  exportFrameAsPhoto,
  exportVideoProject,
  type ExportQuality,
  type ExportResolution,
} from '../engine/exporter';
import type { MediaElementCache } from '../engine/compositor';

interface ExportModalProps {
  cacheRef: React.MutableRefObject<MediaElementCache>;
  initialMode?: 'video' | 'audio' | 'photo';
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  cacheRef,
  initialMode = 'video',
  onClose,
}) => {
  const project = useEditorStore((s) => s.project);
  const mediaBlobs = useEditorStore((s) => s.mediaBlobs);
  const playhead = useEditorStore((s) => s.playhead);
  const getTotalDuration = useEditorStore((s) => s.getTotalDuration);

  const [mode, setMode] = useState<'video' | 'audio' | 'photo'>(initialMode);
  const [resolution, setResolution] = useState<ExportResolution>('1080p');
  const [fps, setFps] = useState<30 | 60>(30);
  const [quality, setQuality] = useState<ExportQuality>('high');
  const [photoFormat, setPhotoFormat] = useState<'png' | 'jpeg'>('png');

  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!project) return null;
  const totalDuration = getTotalDuration();

  const handleStartExport = async () => {
    setError(null);
    setIsExporting(true);
    setProgress(0);
    try {
      if (mode === 'video') {
        await exportVideoProject(project, cacheRef.current, mediaBlobs, totalDuration, {
          resolution,
          fps,
          quality,
          onProgress: (pct, msg) => {
            setProgress(pct);
            setStage(msg);
          },
        });
      } else if (mode === 'audio') {
        setStage('Mixing & encoding MP3...');
        await exportAudioOnlyMp3(project, mediaBlobs, totalDuration, (pct) => {
          setProgress(pct);
        });
        setStage('MP3 exported!');
      } else {
        setStage('Capturing high-quality frame...');
        await exportFrameAsPhoto(project, cacheRef.current, playhead, photoFormat);
        setProgress(100);
        setStage('Photo saved!');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4">
      <div className="bg-[#111827] border border-slate-700 rounded-xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Download className="w-4 h-4 text-indigo-400" /> Export Project
          </h3>
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="text-slate-400 hover:text-white cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Export Mode Tabs */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={isExporting}
              onClick={() => setMode('video')}
              className={`py-2 px-2 rounded-lg border flex items-center justify-center gap-1.5 font-medium cursor-pointer ${
                mode === 'video'
                  ? 'bg-indigo-600 text-white border-indigo-500'
                  : 'bg-slate-900 text-slate-300 border-slate-700'
              }`}
            >
              <Film className="w-3.5 h-3.5" /> Video MP4
            </button>
            <button
              type="button"
              disabled={isExporting}
              onClick={() => setMode('audio')}
              className={`py-2 px-2 rounded-lg border flex items-center justify-center gap-1.5 font-medium cursor-pointer ${
                mode === 'audio'
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-slate-900 text-slate-300 border-slate-700'
              }`}
            >
              <Music className="w-3.5 h-3.5" /> Audio MP3
            </button>
            <button
              type="button"
              disabled={isExporting}
              onClick={() => setMode('photo')}
              className={`py-2 px-2 rounded-lg border flex items-center justify-center gap-1.5 font-medium cursor-pointer ${
                mode === 'photo'
                  ? 'bg-cyan-600 text-white border-cyan-500'
                  : 'bg-slate-900 text-slate-300 border-slate-700'
              }`}
            >
              <Camera className="w-3.5 h-3.5" /> Frame Photo
            </button>
          </div>

          {mode === 'video' && (
            <div className="space-y-3">
              <div>
                <label className="block text-slate-400 mb-1">Resolution</label>
                <select
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value as ExportResolution)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white"
                >
                  <option value="1080p">1080p Full HD (Recommended)</option>
                  <option value="4k">4K Ultra HD</option>
                  <option value="720p">720p HD (Faster)</option>
                  <option value="project">
                    Project Native ({project.aspectRatio.width}×{project.aspectRatio.height})
                  </option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Frame Rate</label>
                  <select
                    value={fps}
                    onChange={(e) => setFps(Number(e.target.value) as 30 | 60)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white"
                  >
                    <option value={30}>30 FPS</option>
                    <option value={60}>60 FPS</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Quality</label>
                  <select
                    value={quality}
                    onChange={(e) => setQuality(e.target.value as ExportQuality)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white"
                  >
                    <option value="high">High (10 Mbps)</option>
                    <option value="ultra">Ultra (22 Mbps)</option>
                    <option value="medium">Medium (4 Mbps)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {mode === 'audio' && (
            <p className="text-slate-300 bg-slate-900 border border-slate-800 rounded-lg p-3">
              Exports all unmuted video &amp; background audio tracks mixed together as a{' '}
              <strong className="text-white">192kbps Stereo MP3</strong> file.
            </p>
          )}

          {mode === 'photo' && (
            <div className="space-y-2">
              <p className="text-slate-300">
                Exports the exact frame at <strong className="text-white">{playhead.toFixed(2)}s</strong>{' '}
                at full canvas resolution ({project.aspectRatio.width}×{project.aspectRatio.height}).
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPhotoFormat('png')}
                  className={`py-1.5 rounded border cursor-pointer ${
                    photoFormat === 'png'
                      ? 'bg-cyan-600 text-white border-cyan-500'
                      : 'bg-slate-900 text-slate-300 border-slate-700'
                  }`}
                >
                  PNG (Lossless)
                </button>
                <button
                  type="button"
                  onClick={() => setPhotoFormat('jpeg')}
                  className={`py-1.5 rounded border cursor-pointer ${
                    photoFormat === 'jpeg'
                      ? 'bg-cyan-600 text-white border-cyan-500'
                      : 'bg-slate-900 text-slate-300 border-slate-700'
                  }`}
                >
                  JPEG (High Quality)
                </button>
              </div>
            </div>
          )}

          {isExporting && (
            <div className="space-y-1.5 pt-1">
              <div className="flex justify-between text-[11px] text-slate-300">
                <span>{stage || 'Exporting...'}</span>
                <span className="font-mono">{progress}%</span>
              </div>
              <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-500"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-500/50 text-rose-200">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isExporting}
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-slate-300 hover:bg-slate-800 cursor-pointer disabled:opacity-40"
            >
              Close
            </button>
            <button
              type="button"
              disabled={isExporting}
              onClick={() => void handleStartExport()}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              {isExporting ? 'Exporting...' : 'Start Export'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
