import type { JSX } from 'react';
import type { ParsedBundle } from '../types/battery';

export interface GcmSystemTabProps {
  bundle: ParsedBundle;
}

function MissingCompanion({ filename }: { filename: string }): JSX.Element {
  return (
    <div className="companion-prompt">
      Drop <code>{filename}</code> to unlock this section.
    </div>
  );
}

function boolLabel(value: boolean | undefined): string {
  if (value === undefined) return 'n/a';
  return value ? 'On' : 'Off';
}

export function GcmSystemTab({ bundle }: GcmSystemTabProps): JSX.Element {
  const { gcm, deviceIdle, power, deviceConfig, battery, sensors } = bundle;
  const sensorNames = sensors ? Object.values(sensors) : [];

  return (
    <div className="tab-content">
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">GCM Service (gcm.txt)</h2>
        </div>
        {!gcm ? (
          <MissingCompanion filename="gcm.txt" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <ul className="stat-list">
              <li>
                <span>Connected endpoint</span>
                <span className="mono">{gcm.connectedEndpoint || 'n/a'}</span>
              </li>
              <li>
                <span>Heartbeat alarm</span>
                <span className="mono">{gcm.heartbeatAlarmText || 'n/a'}</span>
              </li>
              <li>
                <span>Adaptive heartbeat (Mobile / Wi-Fi)</span>
                <span className="mono">
                  {boolLabel(gcm.mobileAdaptiveEnabled)} / {boolLabel(gcm.wifiAdaptiveEnabled)}
                </span>
              </li>
              <li>
                <span>Wi-Fi heartbeat intervals</span>
                <span className="mono">
                  {gcm.wifiIntervalsMs.length > 0
                    ? gcm.wifiIntervalsMs.map((ms) => `${Math.round(ms / 1000)}s`).join(', ')
                    : 'n/a'}
                </span>
              </li>
              <li>
                <span>Server HB median spacing</span>
                <span className="mono">
                  {gcm.serverHbMedianIntervalSec !== undefined
                    ? `${gcm.serverHbMedianIntervalSec.toFixed(1)}s (${gcm.serverHbTimestamps.length} samples)`
                    : 'n/a'}
                </span>
              </li>
            </ul>

            <div>
              <h3 className="capture-section-title">Stopped-app HIGH-priority push spam</h3>
              {gcm.stoppedAppHighPriSpam.length === 0 ? (
                <p className="finding-rec">No stopped-app HIGH-priority failures.</p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Package</th>
                        <th className="num">Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {gcm.stoppedAppHighPriSpam.map((row) => (
                        <tr key={row.pkg}>
                          <td className="mono">{row.pkg}</td>
                          <td className="num">{row.count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div>
              <h3 className="capture-section-title">24h Hourly Drops &amp; Latency</h3>
              {gcm.hourlySummary.length === 0 ? (
                <p className="finding-rec">No hourly summary rows.</p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Hour (UTC)</th>
                        <th className="num">Conns</th>
                        <th className="num">Drops</th>
                        <th>Primary Error</th>
                        <th className="num">HiPri</th>
                        <th className="num">Delay</th>
                        <th className="num">MaxLat</th>
                        <th className="num">HB&gt;2s</th>
                      </tr>
                    </thead>
                    <tbody>
                      {gcm.hourlySummary.map((row) => (
                        <tr key={row.hourUtc}>
                          <td className="mono">{row.hourUtc}</td>
                          <td className="num">{row.conns}</td>
                          <td className="num">{row.drops}</td>
                          <td className="mono">{row.primaryError}</td>
                          <td className="num">{row.hiPri}</td>
                          <td className="num">{row.delay}</td>
                          <td className="num">{row.maxLatSec}s</td>
                          <td className="num">{row.hbOver2s}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div>
              <h3 className="capture-section-title">Outage Incidents</h3>
              {gcm.incidents.length === 0 ? (
                <p className="finding-rec">No outage incidents logged.</p>
              ) : (
                <ul className="stat-list">
                  {gcm.incidents.map((inc) => (
                    <li key={inc.id}>
                      <span>
                        <strong className="mono">#{inc.id}</strong>{' '}
                        <span className="mono">{inc.timestampUtc}</span>
                        {inc.durationSec !== undefined ? ` (${inc.durationSec}s)` : ''}
                      </span>
                      <span className="mono">
                        {inc.rootFailure || 'Unknown'} · {inc.networkPath || '—'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </section>

      <div className="two-col">
        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">Doze &amp; Whitelist (deviceidle.txt)</h2>
          </div>
          {!deviceIdle ? (
            <MissingCompanion filename="deviceidle.txt" />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <ul className="stat-list">
                <li>
                  <span>inactive_to</span>
                  <span className="mono">{deviceIdle.inactiveTimeout || 'n/a'}</span>
                </li>
              </ul>
              <div>
                <h3 className="capture-section-title">User-whitelisted apps</h3>
                {deviceIdle.userWhitelist.length === 0 ? (
                  <p className="finding-rec">None.</p>
                ) : (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {deviceIdle.userWhitelist.map((pkg) => (
                      <span key={pkg} className="badge mono">
                        {pkg}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <h3 className="capture-section-title">Recent idling history</h3>
                {deviceIdle.idlingHistory.length === 0 ? (
                  <p className="finding-rec">None.</p>
                ) : (
                  <ul className="stat-list">
                    {deviceIdle.idlingHistory.map((item, idx) => (
                      <li key={`${item.state}-${item.offset}-${idx}`}>
                        <span className="mono">{item.state}</span>
                        <span className="mono">
                          {item.offset}
                          {item.reason ? ` (${item.reason})` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">Power Manager (power.txt)</h2>
          </div>
          {!power ? (
            <MissingCompanion filename="power.txt" />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <ul className="stat-list">
                <li>
                  <span>mWakefulness</span>
                  <span className="mono">{power.wakefulness || 'n/a'}</span>
                </li>
              </ul>
              <div>
                <h3 className="capture-section-title">Active wake locks ({power.wakeLocks.length})</h3>
                {power.wakeLocks.length === 0 ? (
                  <p className="finding-rec">None active.</p>
                ) : (
                  <ul className="stat-list">
                    {power.wakeLocks.map((wl, idx) => (
                      <li key={`${wl}-${idx}`}>
                        <span className="mono" style={{ wordBreak: 'break-all' }}>
                          {wl}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3 className="capture-section-title">Suspend Blockers</h3>
                {power.suspendBlockers.length === 0 ? (
                  <p className="finding-rec">None reported.</p>
                ) : (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th className="num">Ref Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {power.suspendBlockers.map((blocker) => (
                        <tr key={blocker.name}>
                          <td className="mono">{blocker.name}</td>
                          <td className="num">
                            <span
                              className={`badge${blocker.refCount > 0 ? ' badge-stale' : ''}`}
                            >
                              {blocker.refCount}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Radio &amp; Device Config</h2>
        </div>
        <div className="two-col">
          <div>
            <h3 className="capture-section-title">Device Config (device_config.txt)</h3>
            {!deviceConfig ? (
              <MissingCompanion filename="device_config.txt" />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {deviceConfig.has5gNr ? <span className="badge badge-stale">5G NR</span> : null}
                  {deviceConfig.hasEmptyDsdsSlot ? (
                    <span className="badge badge-stale">DSDS empty slot</span>
                  ) : null}
                  {deviceConfig.multisimConfig ? (
                    <span className="badge mono">{deviceConfig.multisimConfig.toUpperCase()}</span>
                  ) : null}
                </div>
                <ul className="stat-list">
                  <li>
                    <span>Build fingerprint</span>
                    <span className="mono" style={{ wordBreak: 'break-all', textAlign: 'right' }}>
                      {deviceConfig.buildFingerprint || 'n/a'}
                    </span>
                  </li>
                  <li>
                    <span>Carrier</span>
                    <span className="mono">{deviceConfig.operatorAlpha || 'n/a'}</span>
                  </li>
                  <li>
                    <span>Network type</span>
                    <span className="mono">{deviceConfig.networkType || 'n/a'}</span>
                  </li>
                  <li>
                    <span>Wi-Fi / BLE scan always</span>
                    <span className="mono">
                      {boolLabel(deviceConfig.wifiScanAlwaysEnabled)} /{' '}
                      {boolLabel(deviceConfig.bleScanAlwaysEnabled)}
                    </span>
                  </li>
                  <li>
                    <span>Mobile data always on</span>
                    <span className="mono">{boolLabel(deviceConfig.mobileDataAlwaysOn)}</span>
                  </li>
                  <li>
                    <span>Private DNS</span>
                    <span className="mono">{deviceConfig.privateDnsMode || 'n/a'}</span>
                  </li>
                  <li>
                    <span>AOD / Pickup / Tap</span>
                    <span className="mono">
                      {boolLabel(deviceConfig.dozeAlwaysOn)} /{' '}
                      {boolLabel(deviceConfig.dozePulseOnPickUp)} /{' '}
                      {boolLabel(deviceConfig.dozeTapGesture)}
                    </span>
                  </li>
                  <li>
                    <span>Adaptive connectivity</span>
                    <span className="mono">{boolLabel(deviceConfig.adaptiveConnectivityEnabled)}</span>
                  </li>
                </ul>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <h3 className="capture-section-title">Battery Service (battery.txt)</h3>
              {!battery ? (
                <MissingCompanion filename="battery.txt" />
              ) : (
                <ul className="stat-list">
                  <li>
                    <span>Level / Status</span>
                    <span className="mono">
                      {battery.level ?? 'n/a'}% · {battery.status || 'n/a'}
                    </span>
                  </li>
                  <li>
                    <span>Charge counter</span>
                    <span className="mono">
                      {battery.chargeCounterMah !== undefined
                        ? `${battery.chargeCounterMah} mAh`
                        : 'n/a'}
                    </span>
                  </li>
                  <li>
                    <span>Voltage / Temp</span>
                    <span className="mono">
                      {battery.voltageMv ?? 'n/a'} mV ·{' '}
                      {battery.tempC !== undefined ? `${battery.tempC.toFixed(1)}°C` : 'n/a'}
                    </span>
                  </li>
                  <li>
                    <span>Health / Plugged</span>
                    <span className="mono">
                      {battery.health || 'n/a'} · {battery.plugged || 'n/a'}
                    </span>
                  </li>
                </ul>
              )}
            </div>

            <div>
              <h3 className="capture-section-title">Sensors (sensors.txt)</h3>
              {!sensors ? (
                <MissingCompanion filename="sensors.txt" />
              ) : (
                <ul className="stat-list">
                  <li>
                    <span>Registered sensors</span>
                    <span className="mono">{sensorNames.length}</span>
                  </li>
                </ul>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
