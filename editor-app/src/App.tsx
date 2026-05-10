import { useEffect, useState } from 'react';
import './App.css';
import EditorMode from './EditorMode';
import ViewerMode from './ViewerMode';

export interface PackageEntry {
  name: string;
  slug: string;
  indexPath: string;
}

function App() {
  const [mode, setMode] = useState<'viewer' | 'editor'>('viewer');
  const [packages, setPackages] = useState<PackageEntry[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>('');
  const [manifestError, setManifestError] = useState<string>('');
  const [editorTarget, setEditorTarget] = useState<PackageEntry | null>(null);
  const [editorSessionToken, setEditorSessionToken] = useState<number>(Date.now());

  useEffect(() => {
    let isCurrent = true;

    async function loadManifest(): Promise<void> {
      try {
        const response = await fetch('/packages/manifest.json');
        if (!response.ok) {
          throw new Error('Kon package-manifest niet laden');
        }

        const payload = (await response.json()) as { packages?: PackageEntry[] };
        const nextPackages = Array.isArray(payload.packages)
          ? payload.packages.filter(
              (item) =>
                typeof item?.name === 'string' &&
                typeof item?.slug === 'string' &&
                typeof item?.indexPath === 'string',
            )
          : [];

        if (!isCurrent) {
          return;
        }

        setPackages(nextPackages);
        if (nextPackages.length > 0) {
          setSelectedSlug(nextPackages[0].slug);
        }
      } catch {
        if (!isCurrent) {
          return;
        }
        setManifestError('Manifest kon niet worden geladen. Draai eerst npm run extract:examples.');
      }
    }

    void loadManifest();

    return () => {
      isCurrent = false;
    };
  }, []);

  function handleStartEditing(target: PackageEntry): void {
    setEditorTarget(target);
    setEditorSessionToken(Date.now());
    setMode('editor');
  }

  return (
    <div className="app-shell">
      <header className="mode-switch-bar panel">
        <div>
          <p className="eyebrow">Modus</p>
          <h1>Viewer en editor</h1>
        </div>
        <div className="mode-switch-buttons">
          <button
            type="button"
            className={mode === 'viewer' ? 'active-tab' : 'ghost-button'}
            onClick={() => setMode('viewer')}
          >
            Viewer
          </button>
          <button
            type="button"
            className={mode === 'editor' ? 'active-tab' : 'ghost-button'}
            onClick={() => setMode('editor')}
            disabled={!editorTarget}
          >
            Editor
          </button>
        </div>
      </header>

      {manifestError ? <p className="error-line">{manifestError}</p> : null}

      {mode === 'viewer' ? (
        <ViewerMode
          packages={packages}
          selectedSlug={selectedSlug}
          onSelectSlug={setSelectedSlug}
          onStartEditing={handleStartEditing}
        />
      ) : (
        <EditorMode
          selectedPackage={editorTarget}
          sessionToken={editorSessionToken}
          onBackToViewer={() => setMode('viewer')}
        />
      )}
    </div>
  );
}

export default App;
