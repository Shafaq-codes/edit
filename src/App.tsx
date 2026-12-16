import { useState } from 'react';
import type { EditorMode } from './types/editor';
import { HomeDashboard } from './components/HomeDashboard';
import { VideoEditor } from './components/VideoEditor';
import { PhotoEditor } from './components/PhotoEditor';
import { useEditorStore } from './store/useEditorStore';
import { usePhotoStore } from './store/usePhotoStore';

export function App() {
  const [mode, setMode] = useState<EditorMode>('home');
  const project = useEditorStore((s) => s.project);
  const photoProject = usePhotoStore((s) => s.project);

  if (mode === 'video' && project) {
    return <VideoEditor onBackHome={() => setMode('home')} />;
  }

  if (mode === 'photo' && photoProject) {
    return <PhotoEditor onBackHome={() => setMode('home')} />;
  }

  return (
    <HomeDashboard
      onOpenVideoEditor={() => setMode('video')}
      onOpenPhotoEditor={() => setMode('photo')}
    />
  );
}

export default App;
