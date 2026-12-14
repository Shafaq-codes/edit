import { useState } from 'react';
import { ArrowLeft, Image as ImageIcon } from 'lucide-react';
import type { EditorMode } from './types/editor';
import { HomeDashboard } from './components/HomeDashboard';
import { VideoEditor } from './components/VideoEditor';
import { useEditorStore } from './store/useEditorStore';

export function App() {
  const [mode, setMode] = useState<EditorMode>('home');
  const project = useEditorStore((s) => s.project);

  if (mode === 'video' && project) {
    return <VideoEditor onBackHome={() => setMode('home')} />;
  }

  if (mode === 'photo') {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
        <header className="border-b border-slate-800 bg-[#0F1521] px-6 py-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMode('home')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Home
          </button>
          <h1 className="text-base font-bold text-white">Photo Editor</h1>
        </header>
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
          <div className="w-16 h-16 rounded-2xl bg-cyan-600/20 border border-cyan-500/30 flex items-center justify-center mb-4">
            <ImageIcon className="w-8 h-8 text-cyan-400" />
          </div>
          <h2 className="text-xl font-bold text-white">Photo Editor Ready for Your Feature List</h2>
          <p className="text-sm text-slate-400 max-w-md mt-2">
            Share the photo editing features you want (layers, filters, retouching, background removal,
            text, crop, etc.) whenever you&apos;re ready and we&apos;ll build this workspace next!
          </p>
          <button
            type="button"
            onClick={() => setMode('home')}
            className="mt-6 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white cursor-pointer"
          >
            Go Back to Video Projects
          </button>
        </div>
      </div>
    );
  }

  return (
    <HomeDashboard
      onOpenVideoEditor={() => setMode('video')}
      onOpenPhotoComingSoon={() => setMode('photo')}
    />
  );
}

export default App;
