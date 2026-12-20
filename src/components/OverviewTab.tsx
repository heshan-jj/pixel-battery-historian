import type { JSX } from 'react';
import type { ParsedBundle, WindowForensicsResult } from '../types/battery';
import { formatDuration, formatMah } from './format';

export interface OverviewTabProps {
  bundle: ParsedBundle;
  overnightForensics: WindowForensicsResult | null;
}

function shortDateLabel(stamp: string): string {
  const match = stamp.match(/^\d{4}-(\d{2}-\d{2})/);
  return match ? match[1] : stamp.slice(0, 10);
}

export function OverviewTab({ bundle, overnightForensics }: OverviewTabProps): JSX.Element {
  const { summary, dailyIdle } = bundle.batteryStats;
  const { battery, deviceConfig, findings } = bundle;

  const capacityMah = summary.learnedCapacityMah ?? summary.estimatedCapacityMah;
  const healthSubParts: string[] = [];
  if (battery?.level !== undefined) healthSubParts.push(`${battery.level}%`);
  if (battery?.tempC !== undefined) healthSubParts.push(`${battery.tempC.toFixed(1)}°C`);
  if (battery?.health) healthSubParts.push(battery.health);

  const maxDailyRate = Math.max(1, ...dailyIdle.map((d) => d.idlePctPerHour));

  return (
    <div className="tab-content">
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">Battery Health</span>
          <span className="kpi-value">{formatMah(capacityMah)}</span>
          <span className="kpi-sub">
            {healthSubParts.length > 0
              ? healthSubParts.join(' · ')
              : 'Drop battery.txt for live telemetry'}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Total Discharge</span>
          <span className="kpi-value">{formatMah(summary.dischargeMah)}</span>
          <span className="kpi-sub">
            Screen-off {formatMah(summary.screenOffDischargeMah)} · Deep doze{' '}
            {formatMah(summary.deepDozeDischargeMah)}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Overnight Idle Rate</span>
          {overnightForensics && overnightForensics.pctPerHour !== undefined ? (
            <>
              <span className="kpi-value">{overnightForensics.pctPerHour.toFixed(2)}%/hr</span>
              <span className="kpi-sub">
                {overnightForensics.avgMa !== undefined
                  ? `${overnightForensics.avgMa.toFixed(1)} mA avg · `
                  : ''}
                {formatDuration(overnightForensics.durationMs)}
              </span>
            </>
          ) : (
            <>
              <span className="kpi-value">No ≥2h idle span detected</span>
              <span className="kpi-sub">Brush any span on the timeline to inspect</span>
            </>
          )}
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Cellular vs Wi-Fi Drain</span>
          <span className="kpi-value">
            {formatMah(summary.cellularDrainMah)} / {formatMah(summary.wifiDrainMah)}
          </span>
          <span className="kpi-sub">
            Cell OOS {summary.cellularOosPct.toFixed(1)}% · Wi-Fi disconn{' '}
            {summary.wifiDisconnPct.toFixed(1)}%
          </span>
        </div>

        {deviceConfig ? (
          <div className="kpi-card">
            <span className="kpi-label">Device / Carrier</span>
            <span className="kpi-value" style={{ fontSize: 16 }}>
              {deviceConfig.operatorAlpha || 'Unknown carrier'}
            </span>
            <span className="kpi-sub mono" title={deviceConfig.buildFingerprint}>
              {deviceConfig.networkType || 'Unknown net'}
              {deviceConfig.buildFingerprint
                ? ` · ${deviceConfig.buildFingerprint.split('/')[2]?.split(':')[0] ?? deviceConfig.buildFingerprint}`
                : ''}
            </span>
          </div>
        ) : null}
      </div>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Automated Findings</h2>
          <span className="badge">{findings.length}</span>
        </div>
        {findings.length === 0 ? (
          <p className="finding-rec">No major anomalies detected.</p>
        ) : (
          <div className="findings-list">
            {findings.map((finding) => (
              <article key={finding.id} className={`finding-card finding-${finding.severity}`}>
                <div className="finding-head">
                  <span className={`severity-badge severity-${finding.severity}`}>
                    {finding.severity}
                  </span>
                  <h3 className="finding-title">{finding.title}</h3>
                </div>
                <p className="finding-evidence">{finding.evidence}</p>
                <p className="finding-rec">{finding.recommendation}</p>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Daily Idle Trend (%/hr)</h2>
          <span className="badge">{dailyIdle.length} day(s)</span>
        </div>
        {dailyIdle.length === 0 ? (
          <p className="finding-rec">No daily screen-off device idle stats in this dump.</p>
        ) : (
          <div className="daily-chart">
            <div className="daily-bars">
              {dailyIdle.map((day, idx) => {
                const heightPct = Math.max(4, Math.min(100, (day.idlePctPerHour / maxDailyRate) * 100));
                const high = day.idlePctPerHour > 1.0;
                return (
                  <div
                    key={`${day.from}-${day.to}-${idx}`}
                    className="daily-bar-col"
                    title={`${day.from} → ${day.to}: ${day.idlePctPerHour.toFixed(2)}%/hr (${formatDuration(day.idleDurationMs)})`}
                  >
                    <span className="daily-bar-val">{day.idlePctPerHour.toFixed(2)}</span>
                    <div className="daily-bar-track">
                      <div
                        className={`daily-bar${high ? ' high' : ''}`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="daily-bar-labels">
              {dailyIdle.map((day, idx) => (
                <span key={`${day.from}-${day.to}-lbl-${idx}`} className="daily-bar-label">
                  {shortDateLabel(day.to)}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
