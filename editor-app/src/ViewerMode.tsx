import { useEffect, useMemo, useState } from 'react';
import type { PackageEntry } from './App';

interface ViewerModeProps {
  packages: PackageEntry[];
  selectedSlug: string;
  onSelectSlug: (slug: string) => void;
  onStartEditing: (selectedPackage: PackageEntry) => void;
}

function ViewerMode({
  packages,
  selectedSlug,
  onSelectSlug,
  onStartEditing,
}: ViewerModeProps) {
  const [statusMessage, setStatusMessage] = useState<string>('Voorbeelden laden...');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [reloadToken, setReloadToken] = useState<number>(Date.now());

  const selectedPackage = useMemo(
    () => packages.find((entry) => entry.slug === selectedSlug) ?? packages[0] ?? null,
    [packages, selectedSlug],
  );

  const iframeSrc = useMemo(() => {
    if (!selectedPackage) {
      return '';
    }

    const separator = selectedPackage.indexPath.includes('?') ? '&' : '?';
    return `${selectedPackage.indexPath}${separator}t=${reloadToken}`;
  }, [reloadToken, selectedPackage]);

  useEffect(() => {
    if (packages.length === 0) {
      setStatusMessage('Geen e-learning pakketten gevonden.');
      return;
    }

    setStatusMessage('Kies een e-learning en klik op "Open e-learning".');
  }, [packages.length]);

  function handleOpenElearning(): void {
    if (!selectedPackage) {
      return;
    }

    setErrorMessage('');
    setReloadToken(Date.now());
    setStatusMessage(`E-learning geladen: ${selectedPackage.name}`);
  }

  function handleOpenInNewTab(): void {
    if (!selectedPackage) {
      return;
    }

    window.open(selectedPackage.indexPath, '_blank', 'noopener,noreferrer');
  }

  function handleStartEditingFromViewer(): void {
    if (!selectedPackage) {
      return;
    }

    onStartEditing(selectedPackage);
  }

  return (
    <>
      <section className="workspace-intro viewer-intro">
        <div>
          <p className="section-kicker">Viewer</p>
          <h2 className="workspace-intro-title">Adapt player</h2>
        </div>
        <div className="status-stack">
          <p className="status-line">{statusMessage}</p>
          {errorMessage ? <p className="error-line">{errorMessage}</p> : null}
        </div>
      </section>

      <main className="viewer-layout">
        <aside className="panel panel-nav">
          <section className="panel-section">
            <h3>Kies e-learning</h3>
            <label className="field-label" htmlFor="packageSelect">
              Voorbeeldpakket
            </label>
            <select
              id="packageSelect"
              value={selectedPackage?.slug ?? ''}
              onChange={(event) => onSelectSlug(event.target.value)}
              disabled={packages.length === 0}
            >
              {packages.length === 0 ? <option value="">Geen pakketten</option> : null}
              {packages.map((entry) => (
                <option key={entry.slug} value={entry.slug}>
                  {entry.name}
                </option>
              ))}
            </select>

            <div className="control-row">
              <button type="button" onClick={handleOpenElearning} disabled={!selectedPackage}>
                Open e-learning
              </button>
              <button
                type="button"
                className="ghost-button"
                onClick={handleOpenInNewTab}
                disabled={!selectedPackage}
              >
                Open in nieuw tabblad
              </button>
              <button
                type="button"
                onClick={handleStartEditingFromViewer}
                disabled={!selectedPackage}
              >
                Ga bewerken (tijdelijke clone)
              </button>
            </div>
          </section>
        </aside>

        <section className="panel player-panel">
          <section className="panel-section player-shell">
            {selectedPackage ? (
              <iframe
                key={iframeSrc}
                title={selectedPackage.name}
                src={iframeSrc}
                className="player-frame"
                allow="autoplay; fullscreen"
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
              />
            ) : (
              <p className="muted">Geen pakket beschikbaar.</p>
            )}
          </section>
        </section>
      </main>
    </>
  );
}

export default ViewerMode;
