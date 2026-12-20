import { useEffect, useMemo, useState } from 'react';
import type { JSX } from 'react';
import { formatUid } from '../parsers/textUtils';
import type { ParsedBundle, StateKey, WindowForensicsResult } from '../types/battery';
import { formatDuration, formatTs } from './format';

export interface WindowForensicsTabProps {
  bundle: ParsedBundle;
  forensics: WindowForensicsResult;
  source: 'brush' | 'overnight' | 'full';
}

const TRACE_PAGE_SIZE = 500;
const TOP_LIMIT = 15;

const SOURCE_LABELS: Record<WindowForensicsTabProps['source'], string> = {
  brush: 'Brushed selection',
  overnight: 'Auto-detected overnight idle',
  full: 'Full timeline',
};

const STATE_BAR_DEFS: readonly { key: StateKey; label: string; color: string }[] = [
  { key: 'screen', label: 'Screen ON', color: '#facc15' },
  { key: 'running', label: 'CPU Awake', color: '#f97316' },
  { key: 'doze', label: 'Deep Doze', color: '#22c55e' },
  { key: 'power_save', label: 'Power Save', color: '#a855f7' },
  { key: 'mobile_radio', label: 'Mobile Radio', color: '#ef4444' },
  { key: 'cellular_high_tx_power', label: 'High-TX Power', color: '#fb7185' },
  { key: 'wifi_connected', label: 'Wi-Fi Connected', color: '#38bdf8' },
  { key: 'sensor', label: 'Sensor', color: '#14b8a6' },
  { key: 'audio', label: 'Audio', color: '#ec4899' },
];

function RankedUidTable({
  title,
  rows,
  uidPackages,
}: {
  title: string;
  rows: Array<{ uid: string; name: string; count: number }>;
  uidPackages: Record<string, string[]>;
}): JSX.Element {
  const sliced = rows.slice(0, TOP_LIMIT);
  return (
    <section className="panel">
      <div className="panel-header">
        <h3 className="panel-title">{title}</h3>
        <span className="badge">{rows.length}</span>
      </div>
      {sliced.length === 0 ? (
        <p className="finding-rec">None recorded in this window.</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>App / UID</th>
                <th>Tag</th>
                <th className="num">Count</th>
              </tr>
            </thead>
            <tbody>
              {sliced.map((row) => (
                <tr key={`${row.uid}\0${row.name}`}>
                  <td className="mono">{formatUid(row.uid, uidPackages)}</td>
                  <td className="mono">{row.name || '—'}</td>
                  <td className="num">{row.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function WindowForensicsTab({
  bundle,
  forensics,
  source,
}: WindowForensicsTabProps): JSX.Element {
  const [traceQuery, setTraceQuery] = useState('');
  const [page, setPage] = useState(0);

  useEffect(() => {
    setPage(0);
  }, [forensics.startTs, forensics.endTs]);

  const filteredTrace = useMemo(() => {
    const q = traceQuery.trim().toLowerCase();
    if (!q) return forensics.traceLines;
    return forensics.traceLines.filter(
      (line) =>
        line.text.toLowerCase().includes(q) || formatTs(line.ts, true).toLowerCase().includes(q),
    );
  }, [forensics.traceLines, traceQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredTrace.length / TRACE_PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const startIdx = safePage * TRACE_PAGE_SIZE;
  const pageLines = filteredTrace.slice(startIdx, startIdx + TRACE_PAGE_SIZE);

  const windowMs = Math.max(0, forensics.durationMs);

  return (
    <div className="tab-content">
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Window Summary</h2>
          <span className="brush-badge">{SOURCE_LABELS[source]}</span>
        </div>
        <p className="finding-rec mono" style={{ marginBottom: 12 }}>
          {formatTs(forensics.startTs, true)} &rarr; {formatTs(forensics.endTs, true)} UTC
        </p>
        <div className="kpi-grid">
          <div className="kpi-card">
            <span className="kpi-label">Duration</span>
            <span className="kpi-value">{formatDuration(windowMs)}</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Battery Delta</span>
            <span className="kpi-value">
              {forensics.levelDelta !== undefined ? `${forensics.levelDelta}%` : 'n/a'}
            </span>
            <span className="kpi-sub">
              {forensics.levelStart !== undefined && forensics.levelEnd !== undefined
                ? `${forensics.levelStart}% → ${forensics.levelEnd}%`
                : 'No level samples'}
              {forensics.chargeDeltaMah !== undefined ? ` · ${forensics.chargeDeltaMah} mAh` : ''}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Drain Rate</span>
            <span className="kpi-value">
              {forensics.pctPerHour !== undefined ? `${forensics.pctPerHour.toFixed(2)}%/hr` : 'n/a'}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Avg Current</span>
            <span className="kpi-value">
              {forensics.avgMa !== undefined ? `${forensics.avgMa.toFixed(1)} mA` : 'n/a'}
            </span>
          </div>
        </div>
      </section>

      <div className="two-col">
        <section className="panel">
          <div className="panel-header">
            <h3 className="panel-title">State Durations</h3>
          </div>
          <div className="state-bars">
            {STATE_BAR_DEFS.map((st) => {
              const durMs = forensics.stateDurationsMs[st.key] ?? 0;
              const pct = windowMs > 0 ? Math.min(100, (durMs / windowMs) * 100) : 0;
              return (
                <div key={st.key} className="state-bar-row">
                  <span>{st.label}</span>
                  <div className="state-bar-track">
                    <div
                      className="state-bar-fill"
                      style={{ width: `${pct}%`, background: st.color }}
                    />
                  </div>
                  <span className="state-bar-meta">
                    {(durMs / 60_000).toFixed(1)}m ({pct.toFixed(1)}%)
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h3 className="panel-title">Modem &amp; Heartbeat Summary</h3>
          </div>
          <ul className="stat-list">
            <li>
              <span className="mono">cp2ap_wakeup</span>
              <span className="mono">
                {forensics.cp2apCount} wakes
                {forensics.cp2apMedianSec !== undefined
                  ? ` · median ${forensics.cp2apMedianSec.toFixed(1)}s`
                  : ''}
              </span>
            </li>
            <li>
              <span className="mono">GCM_READ</span>
              <span className="mono">
                {forensics.gcmReadCount} locks
                {forensics.gcmReadMedianSec !== undefined
                  ? ` · median ${forensics.gcmReadMedianSec.toFixed(1)}s`
                  : ''}
              </span>
            </li>
          </ul>
        </section>
      </div>

      <div className="two-col">
        <section className="panel">
          <div className="panel-header">
            <h3 className="panel-title">Wakeup Reasons</h3>
            <span className="badge">{forensics.wakeReasons.length}</span>
          </div>
          {forensics.wakeReasons.length === 0 ? (
            <p className="finding-rec">None recorded in this window.</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Reason</th>
                    <th className="num">Count</th>
                  </tr>
                </thead>
                <tbody>
                  {forensics.wakeReasons.slice(0, TOP_LIMIT).map((row) => (
                    <tr key={row.name}>
                      <td className="mono">{row.name}</td>
                      <td className="num">{row.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h3 className="panel-title">Foreground Apps</h3>
            <span className="badge">{forensics.topApps.length}</span>
          </div>
          {forensics.topApps.length === 0 ? (
            <p className="finding-rec">None recorded in this window.</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Package</th>
                    <th className="num">Duration</th>
                  </tr>
                </thead>
                <tbody>
                  {forensics.topApps.slice(0, TOP_LIMIT).map((row) => (
                    <tr key={row.app}>
                      <td className="mono">{row.app}</td>
                      <td className="num">{formatDuration(row.durationMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <RankedUidTable
          title="+wake_lock Events"
          rows={forensics.wakeLocks}
          uidPackages={bundle.uidPackages}
        />
        <RankedUidTable
          title="+job Events"
          rows={forensics.jobs}
          uidPackages={bundle.uidPackages}
        />
        <RankedUidTable
          title="+fg Events"
          rows={forensics.fgs}
          uidPackages={bundle.uidPackages}
        />
        <RankedUidTable
          title="+tmpwhitelist Events"
          rows={forensics.tmpWhitelists}
          uidPackages={bundle.uidPackages}
        />
        <RankedUidTable
          title="Screen Wake Reasons"
          rows={forensics.screenWakes}
          uidPackages={bundle.uidPackages}
        />
      </div>

      <section className="panel">
        <div className="table-controls">
          <h3 className="panel-title">Raw Event Trace ({filteredTrace.length})</h3>
          <input
            type="search"
            className="search-input"
            aria-label="Search raw event trace"
            placeholder="Filter trace events..."
            value={traceQuery}
            onChange={(e) => {
              setTraceQuery(e.target.value);
              setPage(0);
            }}
          />
        </div>
        {pageLines.length === 0 ? (
          <p className="finding-rec">No matching trace lines in this window.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>UTC Time</th>
                  <th className="num">Lvl</th>
                  <th>Event</th>
                </tr>
              </thead>
              <tbody>
                {pageLines.map((line, idx) => (
                  <tr key={`${line.ts}-${startIdx + idx}`}>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                      {formatTs(line.ts, true)}
                    </td>
                    <td className="num">{line.level}%</td>
                    <td className="mono" style={{ wordBreak: 'break-word' }}>
                      {line.text}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="pagination">
          <span>
            Showing {filteredTrace.length === 0 ? 0 : startIdx + 1}–
            {Math.min(startIdx + TRACE_PAGE_SIZE, filteredTrace.length)} of {filteredTrace.length}
          </span>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={safePage === 0}
              onClick={() => setPage(Math.max(0, safePage - 1))}
            >
              Prev
            </button>
            <span className="mono">
              Page {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage(Math.min(totalPages - 1, safePage + 1))}
            >
              Next
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
