import { useEffect, useMemo, useRef, useState } from 'react';
import type { JSX } from 'react';
import { computeWindowForensics } from './analysis/windowForensics';
import { AppsTab } from './components/AppsTab';
import { DropZone } from './components/DropZone';
import { formatDuration, formatTs } from './components/format';
import { GcmSystemTab } from './components/GcmSystemTab';
import { OverviewTab } from './components/OverviewTab';
import { TimelineCanvas } from './components/TimelineCanvas';
import { WakelocksTab } from './components/WakelocksTab';
import { WindowForensicsTab } from './components/WindowForensicsTab';
import { parseBundle } from './parsers/index';
import type { Interval, ParsedBundle } from './types/battery';
import type { ParseWorkerRequest, ParseWorkerResponse } from './worker/parseWorker';

export interface AppProps {
  initialBundle?: ParsedBundle;
  parseFilesOverride?: (files: Array<{ name: string; file: File }>) => Promise<ParsedBundle>;
}

type TabId = 'overview' | 'window' | 'apps' | 'wakelocks' | 'gcm';

const TABS: readonly { id: TabId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'window', label: 'Window Forensics' },
  { id: 'apps', label: 'Apps' },
  { id: 'wakelocks', label: 'Wakelocks' },
  { id: 'gcm', label: 'GCM & System' },
];

export function App({ initialBundle, parseFilesOverride }: AppProps): JSX.Element {
  const [bundle, setBundle] = useState<ParsedBundle | null>(initialBundle ?? null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; stage: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [brush, setBrush] = useState<Interval | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('overview');

  const workerRef = useRef<Worker | null>(null);

  const terminateWorker = (): void => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
  };

  useEffect(() => terminateWorker, []);

  const handleParsed = (parsed: ParsedBundle): void => {
    terminateWorker();
    setBundle(parsed);
    setBrush(null);
    setActiveTab('overview');
    setLoading(false);
    setProgress(null);
    setError(null);
  };

  const handleParseError = (err: unknown): void => {
    terminateWorker();
    setError(err instanceof Error ? err.message : String(err));
    setLoading(false);
    setProgress(null);
  };

  const handleFilesSelected = async (files: Array<{ name: string; file: File }>): Promise<void> => {
    terminateWorker();
    setLoading(true);
    setError(null);
    setProgress({ pct: 0, stage: 'Reading files...' });

    if (parseFilesOverride) {
      try {
        handleParsed(await parseFilesOverride(files));
      } catch (err) {
        handleParseError(err);
      }
      return;
    }

    if (typeof Worker !== 'undefined') {
      const worker = new Worker(new URL('./worker/parseWorker.ts', import.meta.url), {
        type: 'module',
      });
      workerRef.current = worker;

      worker.onmessage = (event: MessageEvent<ParseWorkerResponse>) => {
        const msg = event.data;
        if (!msg) return;
        if (msg.type === 'progress') {
          setProgress({ pct: msg.pct, stage: msg.stage });
        } else if (msg.type === 'done') {
          handleParsed(msg.bundle);
        } else if (msg.type === 'error') {
          handleParseError(msg.message);
        }
      };

      worker.onerror = (event: ErrorEvent) => {
        handleParseError(event.message || 'Worker failed while parsing battery capture.');
      };

      const request: ParseWorkerRequest = { type: 'parse', files };
      worker.postMessage(request);
      return;
    }

    try {
      const loaded: Array<{ name: string; text: string }> = [];
      for (let i = 0; i < files.length; i++) {
        setProgress({
          pct: Math.round((i / Math.max(1, files.length)) * 25),
          stage: 'Reading files...',
        });
        loaded.push({ name: files[i].name, text: await files[i].file.text() });
      }
      const parsed = parseBundle(loaded, (pct) => {
        setProgress({
          pct: Math.min(100, Math.max(25, 25 + Math.round(pct * 0.75))),
          stage: 'Parsing battery stats...',
        });
      });
      handleParsed(parsed);
    } catch (err) {
      handleParseError(err);
    }
  };

  const handleReset = (): void => {
    terminateWorker();
    setBundle(null);
    setBrush(null);
    setError(null);
    setProgress(null);
    setLoading(false);
    setActiveTab('overview');
  };

  const overnightForensics = useMemo(() => {
    if (!bundle || !bundle.overnightWindow) return null;
    return computeWindowForensics(bundle, bundle.overnightWindow.start, bundle.overnightWindow.end);
  }, [bundle]);

  const activeWindow = useMemo(() => {
    if (!bundle) return null;
    if (brush) {
      return {
        source: 'brush' as const,
        forensics: computeWindowForensics(bundle, brush.start, brush.end),
      };
    }
    if (overnightForensics) {
      return {
        source: 'overnight' as const,
        forensics: overnightForensics,
      };
    }
    const { startTs, endTs } = bundle.batteryStats.history;
    return {
      source: 'full' as const,
      forensics: computeWindowForensics(bundle, startTs, endTs),
    };
  }, [brush, bundle, overnightForensics]);

  if (!bundle) {
    return (
      <div className="app-shell">
        <DropZone
          onFilesSelected={handleFilesSelected}
          loading={loading}
          progress={progress}
          error={error}
        />
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span>Pixel Battery Historian</span>
          <span className="brand-badge">Client-side</span>
        </div>

        <div className="header-meta">
          <div className="loaded-files" aria-label="Loaded files">
            {bundle.loadedFiles.map((f, idx) => (
              <span
                key={`${f.name}-${f.kind}-${f.sizeBytes}-${idx}`}
                className={`file-pill${f.kind === 'unknown' ? ' unknown' : ''}`}
                title={`${f.kind} (${f.sizeBytes} bytes)`}
              >
                {f.name}
              </span>
            ))}
          </div>

          {brush ? (
            <span className="brush-badge">
              <span>
                {formatTs(brush.start, false)} &rarr; {formatTs(brush.end, false)} (
                {formatDuration(brush.end - brush.start)})
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setBrush(null)}
              >
                Clear selection
              </button>
            </span>
          ) : null}

          <button type="button" className="btn btn-sm btn-secondary" onClick={handleReset}>
            Load new capture
          </button>
        </div>
      </header>

      <main className="app-main">
        <TimelineCanvas
          history={bundle.batteryStats.history}
          overnightWindow={bundle.overnightWindow}
          brush={brush}
          onBrushChange={setBrush}
        />

        <nav className="tab-bar" role="tablist" aria-label="Forensics tabs">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`tab-btn${activeTab === tab.id ? ' active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <div role="tabpanel">
          {activeTab === 'overview' ? (
            <OverviewTab bundle={bundle} overnightForensics={overnightForensics} />
          ) : activeTab === 'window' && activeWindow ? (
            <WindowForensicsTab
              bundle={bundle}
              forensics={activeWindow.forensics}
              source={activeWindow.source}
            />
          ) : activeTab === 'apps' ? (
            <AppsTab bundle={bundle} />
          ) : activeTab === 'wakelocks' ? (
            <WakelocksTab bundle={bundle} overnightForensics={overnightForensics} />
          ) : (
            <GcmSystemTab bundle={bundle} />
          )}
        </div>
      </main>
    </div>
  );
}
