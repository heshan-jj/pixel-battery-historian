import { Fragment, useMemo, useState } from 'react';
import type { JSX } from 'react';
import { formatUid } from '../parsers/textUtils';
import type { ParsedBundle, UidPowerComponents, UidPowerRow } from '../types/battery';
import { formatBytes, formatDuration } from './format';

export interface AppsTabProps {
  bundle: ParsedBundle;
}

type PowerMode = 'screenOff' | 'total';
type SortKey =
  | 'app'
  | 'mah'
  | 'mobile_radio'
  | 'cpu'
  | 'wakelock'
  | 'media'
  | 'mobileBytes'
  | 'wifiBytes';

function activeComponents(row: UidPowerRow, mode: PowerMode): UidPowerComponents {
  return mode === 'screenOff' ? row.screenOffComponents : row.components;
}

function mediaSum(c: UidPowerComponents): number {
  return c.screen + c.camera + c.audio + c.gpu;
}

function resolveSensorsForUid(
  uid: string,
  bundle: ParsedBundle,
): string[] {
  if (!bundle.sensors) return [];
  const uidSet = new Set([uid]);
  if (/^u0a\d+$/.test(uid)) uidSet.add(String(10000 + Number(uid.slice(3))));
  const seenIds = new Set<number>();
  const re = /state=([^:\s=]+):"sensor:(0x[0-9a-fA-F]+|\d+)"/g;

  for (const line of bundle.batteryStats.history.traceLines) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line.text)) !== null) {
      if (!uidSet.has(m[1])) continue;
      const id = m[2].startsWith('0x') ? Number.parseInt(m[2], 16) : Number(m[2]);
      if (Number.isFinite(id)) seenIds.add(id);
    }
  }

  return [...seenIds]
    .map((id) => bundle.sensors?.[id] ?? `0x${id.toString(16)}`)
    .sort((a, b) => a.localeCompare(b));
}

export function AppsTab({ bundle }: AppsTabProps): JSX.Element {
  const [mode, setMode] = useState<PowerMode>('screenOff');
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('mah');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [expandedUid, setExpandedUid] = useState<string | null>(null);

  const toggleSort = (key: SortKey): void => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'app' ? 'asc' : 'desc');
    }
  };

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = bundle.batteryStats.uids.filter((row) => {
      if (!q) return true;
      const label = formatUid(row.uid, bundle.uidPackages).toLowerCase();
      const pkgs = bundle.uidPackages[row.uid] ?? [];
      const numericPkgs = /^u0a\d+$/.test(row.uid)
        ? (bundle.uidPackages[String(10000 + Number(row.uid.slice(3)))] ?? [])
        : [];
      return (
        label.includes(q) ||
        row.uid.toLowerCase().includes(q) ||
        pkgs.some((p) => p.toLowerCase().includes(q)) ||
        numericPkgs.some((p) => p.toLowerCase().includes(q))
      );
    });

    const getVal = (row: UidPowerRow): number | string => {
      const c = activeComponents(row, mode);
      switch (sortKey) {
        case 'app':
          return formatUid(row.uid, bundle.uidPackages).toLowerCase();
        case 'mah':
          return mode === 'screenOff' ? row.screenOffMah : row.totalMah;
        case 'mobile_radio':
          return c.mobile_radio;
        case 'cpu':
          return c.cpu;
        case 'wakelock':
          return c.wakelock;
        case 'media':
          return mediaSum(c);
        case 'mobileBytes':
          return row.mobileRxBytes + row.mobileTxBytes;
        case 'wifiBytes':
          return row.wifiRxBytes + row.wifiTxBytes;
      }
    };

    const mult = sortDir === 'asc' ? 1 : -1;
    return filtered.sort((a, b) => {
      const av = getVal(a);
      const bv = getVal(b);
      if (typeof av === 'string' && typeof bv === 'string') {
        return av.localeCompare(bv) * mult;
      }
      return ((av as number) - (bv as number)) * mult;
    });
  }, [bundle.batteryStats.uids, bundle.uidPackages, mode, query, sortDir, sortKey]);

  const arrow = (key: SortKey): string =>
    sortKey === key ? (sortDir === 'desc' ? ' ↓' : ' ↑') : '';

  const sortAria = (key: SortKey): 'ascending' | 'descending' | 'none' =>
    sortKey === key ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none';

  const columns: ReadonlyArray<{ key: SortKey; label: string; numeric?: boolean }> = [
    { key: 'app', label: 'App / Package' },
    { key: 'mah', label: 'mAh', numeric: true },
    { key: 'mobile_radio', label: 'Mobile Radio', numeric: true },
    { key: 'cpu', label: 'CPU', numeric: true },
    { key: 'wakelock', label: 'Wakelock', numeric: true },
    { key: 'media', label: 'Screen / Cam / Audio / GPU', numeric: true },
    { key: 'mobileBytes', label: 'Mobile RX+TX', numeric: true },
    { key: 'wifiBytes', label: 'Wi-Fi RX+TX', numeric: true },
  ];

  const expandedSensors = useMemo(
    () => (expandedUid && bundle.sensors ? resolveSensorsForUid(expandedUid, bundle) : []),
    [bundle, expandedUid],
  );

  return (
    <div className="tab-content">
      <section className="panel">
        <div className="table-controls">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm${mode === 'screenOff' ? ' active' : ''}`}
              onClick={() => setMode('screenOff')}
            >
              Screen-Off / Doze
            </button>
            <button
              type="button"
              className={`btn btn-sm${mode === 'total' ? ' active' : ''}`}
              onClick={() => setMode('total')}
            >
              Total
            </button>
          </div>
          <input
            type="search"
            className="search-input"
            aria-label="Filter apps by package or UID"
            placeholder="Filter by package or UID..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {rows.length === 0 ? (
          <p className="finding-rec">No matching UID power entries.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  {columns.map((col) => (
                    <th
                      key={col.key}
                      className={`sortable-th${col.numeric ? ' num' : ''}`}
                      aria-sort={sortAria(col.key)}
                    >
                      <button
                        type="button"
                        className="sort-btn"
                        onClick={() => toggleSort(col.key)}
                      >
                        {col.label}
                        {arrow(col.key)}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const c = activeComponents(row, mode);
                  const expanded = expandedUid === row.uid;
                  const mah = mode === 'screenOff' ? row.screenOffMah : row.totalMah;
                  return (
                    <Fragment key={row.uid}>
                      <tr
                        className="expandable-row"
                        tabIndex={0}
                        aria-expanded={expanded}
                        onClick={() => setExpandedUid(expanded ? null : row.uid)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setExpandedUid(expanded ? null : row.uid);
                          }
                        }}
                      >
                        <td className="mono">{formatUid(row.uid, bundle.uidPackages)}</td>
                        <td className="num">{mah.toFixed(1)}</td>
                        <td className="num">{c.mobile_radio.toFixed(1)}</td>
                        <td className="num">{c.cpu.toFixed(1)}</td>
                        <td className="num">{c.wakelock.toFixed(1)}</td>
                        <td className="num">
                          {c.screen.toFixed(1)} / {c.camera.toFixed(1)} / {c.audio.toFixed(1)} /{' '}
                          {c.gpu.toFixed(1)}
                        </td>
                        <td className="num">{formatBytes(row.mobileRxBytes + row.mobileTxBytes)}</td>
                        <td className="num">{formatBytes(row.wifiRxBytes + row.wifiTxBytes)}</td>
                      </tr>
                      {expanded ? (
                        <tr className="row-detail">
                          <td colSpan={8}>
                            <div className="two-col">
                              <div>
                                <h4 className="capture-section-title">Per-UID Wakelocks</h4>
                                {row.wakeLocks.length === 0 ? (
                                  <p className="finding-rec">None reported.</p>
                                ) : (
                                  <ul className="stat-list">
                                    {row.wakeLocks.map((wl) => (
                                      <li key={wl.name}>
                                        <span className="mono">{wl.name}</span>
                                        <span className="mono">
                                          {formatDuration(wl.durationMs)} ({wl.count}x)
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                                <h4 className="capture-section-title" style={{ marginTop: 12 }}>
                                  Jobs
                                </h4>
                                {row.jobs.length === 0 ? (
                                  <p className="finding-rec">None reported.</p>
                                ) : (
                                  <ul className="stat-list">
                                    {row.jobs.map((job) => (
                                      <li key={job.name}>
                                        <span className="mono">{job.name}</span>
                                        <span className="mono">
                                          {formatDuration(job.durationMs)} ({job.count}x)
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                              <div>
                                <h4 className="capture-section-title">Network Traffic &amp; Packets</h4>
                                <ul className="stat-list">
                                  <li>
                                    <span>Mobile RX / TX</span>
                                    <span className="mono">
                                      {formatBytes(row.mobileRxBytes)} ({row.mobileRxPackets} pkt) /{' '}
                                      {formatBytes(row.mobileTxBytes)} ({row.mobileTxPackets} pkt)
                                    </span>
                                  </li>
                                  <li>
                                    <span>Wi-Fi RX / TX</span>
                                    <span className="mono">
                                      {formatBytes(row.wifiRxBytes)} / {formatBytes(row.wifiTxBytes)}
                                    </span>
                                  </li>
                                </ul>
                                {bundle.sensors ? (
                                  <>
                                    <h4 className="capture-section-title" style={{ marginTop: 12 }}>
                                      Sensors Referenced in History
                                    </h4>
                                    {expandedSensors.length === 0 ? (
                                      <p className="finding-rec">
                                        No sensor state transitions attributed to this UID.
                                      </p>
                                    ) : (
                                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                        {expandedSensors.map((name) => (
                                          <span key={name} className="badge mono">
                                            {name}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </>
                                ) : null}
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
