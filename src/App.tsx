import { useEffect, useMemo, useRef, useState } from 'react';
import type { JSX } from 'react';
import type { AdvancedTabKey } from './analysis/plainSummary';
import { computeWindowForensics } from './analysis/windowForensics';
import { AppsTab } from './components/AppsTab';
import { DropZone } from './components/DropZone';
import { formatDuration, formatTs } from './components/format';
import { GcmSystemTab } from './components/GcmSystemTab';
import { OverviewTab } from './components/OverviewTab';
import { StatisticalView } from './components/StatisticalView';
import { TimelineCanvas } from './components/TimelineCanvas';
import { WakelocksTab } from './components/WakelocksTab';
import { WindowForensicsTab } from './components/WindowForensicsTab';
import { getDemoFiles } from './data/demoCapture';
import { parseBundle } from './parsers/index';
import type { Interval, ParsedBundle } from './types/battery';
import type { ParseWorkerRequest, ParseWorkerResponse } from './worker/parseWorker';

export interface AppProps {
  initialBundle?: ParsedBundle;
  parseFilesOverride?: (files: Array<{ name: string; file: File }>) => Promise<ParsedBundle>;
}

type ViewMode = 'statistical' | 'advanced';
type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'pbh-theme';

const TABS: readonly { id: AdvancedTabKey; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'window', label: 'Window Forensics' },
  { id: 'apps', label: 'Apps' },
  { id: 'wakelocks', label: 'Wakelocks' },
  { id: 'gcm', label: 'GCM & System' },
];

function getInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage?.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  } catch {
    // Ignore matchMedia errors.
  }
  return 'light';
}

function BatteryBrandIcon(): JSX.Element {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="6" y="4" width="12" height="18" rx="2.5" stroke="currentColor" strokeWidth="2" />
      <path d="M10 2h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M12.5 9 10 13.5h4L11.5 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ThemeIcon({ theme }: { theme: ThemeMode }): JSX.Element {
  if (theme === 'dark') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="2" />
        <path
          d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function App({ initialBundle, parseFilesOverride }: AppProps): JSX.Element {
  const [bundle, setBundle] = useState<ParsedBundle | null>(initialBundle ?? null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; stage: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [brush, setBrush] = useState<Interval | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('statistical');
  const [activeTab, setActiveTab] = useState<AdvancedTabKey>('overview');
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  const workerRef = useRef<Worker | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage?.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write failures.
    }
  }, [theme]);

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
    setViewMode('statistical');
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

  const handleLoadDemo = (): void => {
    try {
      handleParsed(parseBundle(getDemoFiles()));
    } catch (err) {
      handleParseError(err);
    }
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
      try {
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
      } catch (err) {
        handleParseError(err);
        return;
      }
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
    setViewMode('statistical');
    setActiveTab('overview');
  };

  const handleOpenAdvanced = (tab: AdvancedTabKey): void => {
    setViewMode('advanced');
    setActiveTab(tab);
  };

  const toggleTheme = (): void => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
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

  const appBar = (
    <header className="m3-app-bar">
      <div className="m3-brand">
        <span className="m3-brand-icon">
          <BatteryBrandIcon />
        </span>
        <div>
          <div className="m3-brand-title">Battery Insights</div>
          <div className="m3-brand-sub">Pixel Battery Historian · Client-side</div>
        </div>
      </div>

      <div className="m3-bar-actions">
        {bundle ? (
          <div className="m3-segmented" role="group" aria-label="View mode">
            <button
              type="button"
              className={`m3-seg-btn${viewMode === 'statistical' ? ' active' : ''}`}
              aria-pressed={viewMode === 'statistical'}
              onClick={() => setViewMode('statistical')}
            >
              Statistical
            </button>
            <button
              type="button"
              className={`m3-seg-btn${viewMode === 'advanced' ? ' active' : ''}`}
              aria-pressed={viewMode === 'advanced'}
              onClick={() => setViewMode('advanced')}
            >
              Advanced
            </button>
          </div>
        ) : null}

        <button
          type="button"
          className="m3-icon-btn"
          aria-label="Toggle color theme"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={toggleTheme}
        >
          <ThemeIcon theme={theme} />
        </button>

        {bundle ? (
          <button type="button" className="m3-btn m3-btn-tonal" onClick={handleReset}>
            Load new capture
          </button>
        ) : null}
      </div>
    </header>
  );

  if (!bundle) {
    return (
      <div className="app-shell">
        {appBar}
        <DropZone
          onFilesSelected={handleFilesSelected}
          onLoadDemo={handleLoadDemo}
          loading={loading}
          progress={progress}
          error={error}
        />
      </div>
    );
  }

  return (
    <div className="app-shell">
      {appBar}

      <main className="app-main">
        {viewMode === 'statistical' ? (
          <StatisticalView
            bundle={bundle}
            overnight={overnightForensics}
            onOpenAdvanced={handleOpenAdvanced}
          />
        ) : (
          <>
            <div className="adv-subbar">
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
            </div>

            <TimelineCanvas
              history={bundle.batteryStats.history}
              overnightWindow={bundle.overnightWindow}
              brush={brush}
              onBrushChange={setBrush}
              theme={theme}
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
          </>
        )}
      </main>
    </div>
  );
}
