import { useMemo, useState } from 'react';
import type { JSX } from 'react';
import { formatUid } from '../parsers/textUtils';
import type { ParsedBundle, WindowForensicsResult } from '../types/battery';
import { formatDuration, isStalePartialWakeLock } from './format';

export interface WakelocksTabProps {
  bundle: ParsedBundle;
  overnightForensics: WindowForensicsResult | null;
}

export function WakelocksTab({ bundle, overnightForensics }: WakelocksTabProps): JSX.Element {
  const [query, setQuery] = useState('');
  const { kernelWakeLocks, partialWakeLocks, wakeupReasons } = bundle.batteryStats;

  const q = query.trim().toLowerCase();

  const filteredKernel = useMemo(
    () => (q ? kernelWakeLocks.filter((r) => r.name.toLowerCase().includes(q)) : kernelWakeLocks),
    [kernelWakeLocks, q],
  );

  const filteredPartial = useMemo(
    () =>
      q
        ? partialWakeLocks.filter((r) => {
            const owner = r.uid ? formatUid(r.uid, bundle.uidPackages).toLowerCase() : '';
            return r.name.toLowerCase().includes(q) || owner.includes(q);
          })
        : partialWakeLocks,
    [bundle.uidPackages, partialWakeLocks, q],
  );

  const filteredReasons = useMemo(
    () => (q ? wakeupReasons.filter((r) => r.name.toLowerCase().includes(q)) : wakeupReasons),
    [q, wakeupReasons],
  );

  return (
    <div className="tab-content">
      <div className="table-controls">
        <span className="finding-rec">Filter kernel wakelocks, partial wakelocks, and wakeup reasons</span>
        <input
          type="search"
          className="search-input"
          aria-label="Filter wakelocks"
          placeholder="Search name, package, or UID..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Kernel Wake Locks</h2>
          <span className="badge">{filteredKernel.length}</span>
        </div>
        {filteredKernel.length === 0 ? (
          <p className="finding-rec">No matching kernel wake locks.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th className="num">Duration</th>
                  <th className="num">Count</th>
                </tr>
              </thead>
              <tbody>
                {filteredKernel.map((wl) => (
                  <tr key={wl.name}>
                    <td className="mono">{wl.name}</td>
                    <td className="num">{formatDuration(wl.durationMs)}</td>
                    <td className="num">{wl.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Partial Wake Locks</h2>
          <span className="badge">{filteredPartial.length}</span>
        </div>
        {filteredPartial.length === 0 ? (
          <p className="finding-rec">No matching partial wake locks.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>App / UID</th>
                  <th>Name</th>
                  <th className="num">Duration</th>
                  <th className="num">Count</th>
                  <th className="num">Max</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredPartial.map((wl) => {
                  const stale = isStalePartialWakeLock(wl, bundle, overnightForensics);
                  return (
                    <tr key={`${wl.uid ?? ''}\0${wl.name}`}>
                      <td className="mono">
                        {wl.uid ? formatUid(wl.uid, bundle.uidPackages) : '—'}
                      </td>
                      <td className="mono">{wl.name}</td>
                      <td className="num">{formatDuration(wl.durationMs)}</td>
                      <td className="num">{wl.count}</td>
                      <td className="num">
                        {wl.maxMs !== undefined ? formatDuration(wl.maxMs) : '—'}
                      </td>
                      <td>
                        {stale ? (
                          <span className="badge badge-stale">Stale stats timer</span>
                        ) : (
                          <span className="finding-rec">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Wakeup Reasons</h2>
          <span className="badge">{filteredReasons.length}</span>
        </div>
        {filteredReasons.length === 0 ? (
          <p className="finding-rec">No matching wakeup reasons.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th className="num">Duration</th>
                  <th className="num">Count</th>
                </tr>
              </thead>
              <tbody>
                {filteredReasons.map((wr) => (
                  <tr key={wr.name}>
                    <td className="mono">{wr.name}</td>
                    <td className="num">{formatDuration(wr.durationMs)}</td>
                    <td className="num">{wr.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
