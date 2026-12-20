import { useMemo, useState } from 'react';
import type { JSX } from 'react';
import {
  buildBatteryStory,
  buildCategoryBreakdown,
  buildTopAppsStats,
  toPlainActionCards,
} from '../analysis/plainSummary';
import type { AdvancedTabKey } from '../analysis/plainSummary';
import type { ParsedBundle, WindowForensicsResult } from '../types/battery';

export interface StatisticalViewProps {
  bundle: ParsedBundle;
  overnight: WindowForensicsResult | null;
  onOpenAdvanced: (tab: AdvancedTabKey) => void;
}

const DONUT_RADIUS = 68;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

function formatShortDay(from: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(from);
  return m ? `${m[2]}-${m[3]}` : from.slice(0, 10);
}

function StatusIcon({ tone }: { tone: 'ok' | 'warn' | 'critical' }): JSX.Element {
  if (tone === 'ok') {
    return (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function StatisticalView({
  bundle,
  overnight,
  onOpenAdvanced,
}: StatisticalViewProps): JSX.Element {
  const [appMode, setAppMode] = useState<'all' | 'background'>('all');
  const [showAllApps, setShowAllApps] = useState(false);

  const story = useMemo(() => buildBatteryStory(bundle, overnight), [bundle, overnight]);
  const categories = useMemo(() => buildCategoryBreakdown(bundle), [bundle]);
  const apps = useMemo(() => buildTopAppsStats(bundle, appMode), [bundle, appMode]);
  const actionCards = useMemo(() => toPlainActionCards(bundle, overnight), [bundle, overnight]);

  const visibleApps = showAllApps ? apps : apps.slice(0, 8);
  const maxAppMah = apps.length > 0 ? apps[0].displayMah : 1;
  const totalCategoryMah = categories.reduce((sum, c) => sum + c.mah, 0);

  // Precompute SVG donut arc offsets
  const donutSegments = useMemo(() => {
    let offset = 0;
    return categories.map((cat) => {
      const length = (cat.pct / 100) * DONUT_CIRCUMFERENCE;
      const seg = {
        ...cat,
        dashArray: `${Math.max(0, length - (categories.length > 1 ? 2 : 0))} ${DONUT_CIRCUMFERENCE}`,
        dashOffset: -offset,
      };
      offset += length;
      return seg;
    });
  }, [categories]);

  const dailyIdle = bundle.batteryStats.dailyIdle;
  const maxDailyRate = Math.max(2.5, ...dailyIdle.map((d) => d.idlePctPerHour));

  return (
    <div className="stat-view">
      {/* 1. Plain-English Battery Story Hero Card */}
      <section className={`story-hero tone-${story.tone}`} aria-label="Battery summary">
        <div className="story-hero-top">
          <span className="story-hero-icon">
            <StatusIcon tone={story.tone} />
          </span>
          <div>
            <h2>{story.headline}</h2>
            <p>{story.subtext}</p>
          </div>
        </div>
        <div className="story-chips">
          <div className="story-chip">
            <span className="story-chip-label">Battery Health</span>
            <span className="story-chip-val">{story.metrics.healthLabel}</span>
          </div>
          <div className="story-chip">
            <span className="story-chip-label">Overnight Sleep</span>
            <span className="story-chip-val">{story.metrics.overnightLabel}</span>
          </div>
          <div className="story-chip">
            <span className="story-chip-label">Screen Time</span>
            <span className="story-chip-val">{story.metrics.screenTimeLabel}</span>
          </div>
          <div className="story-chip">
            <span className="story-chip-label">Active vs Asleep</span>
            <span className="story-chip-val">{story.metrics.sleepShareLabel}</span>
          </div>
        </div>
      </section>

      {/* 2. Two-Column Visual Breakdown */}
      <div className="stat-grid">
        {/* Left: What Used Your Battery Most */}
        <section className="m3-card" aria-label="Top battery drainers">
          <div className="m3-card-header">
            <div>
              <h3 className="m3-card-title">What Used Your Battery Most</h3>
              <p className="m3-card-subtitle">
                Share of measured app power, split by active vs background usage
              </p>
            </div>
            <div className="m3-segmented compact" role="group" aria-label="Usage filter">
              <button
                type="button"
                className={`m3-seg-btn${appMode === 'all' ? ' active' : ''}`}
                aria-pressed={appMode === 'all'}
                onClick={() => setAppMode('all')}
              >
                All Usage
              </button>
              <button
                type="button"
                className={`m3-seg-btn${appMode === 'background' ? ' active' : ''}`}
                aria-pressed={appMode === 'background'}
                onClick={() => setAppMode('background')}
              >
                While Asleep
              </button>
            </div>
          </div>

          {visibleApps.length === 0 ? (
            <p className="m3-card-subtitle">
              No per-app battery breakdown found in this capture.
            </p>
          ) : (
            <>
              <div className="drainer-list">
                {visibleApps.map((app, index) => {
                  const totalBarPct = maxAppMah > 0 ? Math.min(100, (app.displayMah / maxAppMah) * 100) : 0;
                  const activeWidthPct =
                    appMode === 'all'
                      ? totalBarPct * (1 - app.backgroundRatio)
                      : 0;
                  const bgWidthPct =
                    appMode === 'all'
                      ? totalBarPct * app.backgroundRatio
                      : totalBarPct;
                  const mostlyBg =
                    appMode === 'all' && app.backgroundRatio >= 0.6 && app.backgroundMah >= 5;

                  return (
                    <div
                      key={app.uid}
                      className="drainer-row"
                      title={app.packageName ? `${app.name} (${app.packageName})` : app.name}
                    >
                      <div className="drainer-row-top">
                        <div className="drainer-name-wrap">
                          <span className="drainer-rank">{index + 1}</span>
                          <span className="drainer-name">{app.name}</span>
                          {mostlyBg ? <span className="drainer-tag">Mostly background</span> : null}
                        </div>
                        <span className="drainer-pct">{app.sharePct.toFixed(1)}%</span>
                      </div>
                      <div className="drainer-bar-track" aria-hidden="true">
                        {activeWidthPct > 0 ? (
                          <div className="drainer-bar-active" style={{ width: `${activeWidthPct}%` }} />
                        ) : null}
                        {bgWidthPct > 0 ? (
                          <div className="drainer-bar-bg" style={{ width: `${bgWidthPct}%` }} />
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="drainer-legend">
                {appMode === 'all' ? (
                  <>
                    <span>
                      <span className="legend-dot" style={{ background: 'var(--md-sys-color-primary)' }} />
                      Active (screen on)
                    </span>
                    <span>
                      <span className="legend-dot" style={{ background: 'var(--cat-mobile)' }} />
                      Background / asleep
                    </span>
                  </>
                ) : (
                  <span>
                    <span className="legend-dot" style={{ background: 'var(--cat-mobile)' }} />
                    Background / screen-off share
                  </span>
                )}
                {apps.length > 8 ? (
                  <button
                    type="button"
                    className="m3-btn m3-btn-text"
                    style={{ marginLeft: 'auto' }}
                    onClick={() => setShowAllApps((prev) => !prev)}
                  >
                    {showAllApps ? 'Show top 8' : `Show all (${apps.length})`}
                  </button>
                ) : null}
              </div>
            </>
          )}
        </section>

        {/* Right: Where Power Went (SVG Donut Chart) */}
        <section className="m3-card" aria-label="Where power went">
          <div className="m3-card-header">
            <div>
              <h3 className="m3-card-title">Where Power Went</h3>
              <p className="m3-card-subtitle">Overall breakdown by subsystem</p>
            </div>
          </div>

          {categories.length === 0 ? (
            <p className="m3-card-subtitle">No subsystem power breakdown available.</p>
          ) : (
            <div className="donut-wrap">
              <div className="donut-svg-box">
                <svg
                  viewBox="0 0 184 184"
                  width="184"
                  height="184"
                  role="img"
                  aria-label={`Battery breakdown: ${categories.map((c) => `${c.label} ${Math.round(c.pct)}%`).join(', ')}`}
                >
                  <circle
                    cx="92"
                    cy="92"
                    r={DONUT_RADIUS}
                    fill="none"
                    stroke="var(--md-sys-color-surface-container-highest)"
                    strokeWidth="22"
                  />
                  {donutSegments.map((seg) => (
                    <circle
                      key={seg.id}
                      cx="92"
                      cy="92"
                      r={DONUT_RADIUS}
                      fill="none"
                      stroke={seg.colorVar}
                      strokeWidth="22"
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                      transform="rotate(-90 92 92)"
                    />
                  ))}
                </svg>
                <div className="donut-center">
                  <span className="donut-center-val">{Math.round(totalCategoryMah)}</span>
                  <span className="donut-center-sub">mAh tracked</span>
                </div>
              </div>

              <ul className="category-legend">
                {categories.map((cat) => (
                  <li key={cat.id}>
                    <span className="category-legend-left">
                      <span className="legend-dot" style={{ background: cat.colorVar }} />
                      {cat.label}
                    </span>
                    <span className="category-legend-pct">{cat.pct.toFixed(0)}%</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {/* 3. Plain-English Action Cards */}
      <section className="m3-card" aria-label="Top things to fix">
        <div className="m3-card-header">
          <div>
            <h3 className="m3-card-title">Top Things to Fix</h3>
            <p className="m3-card-subtitle">
              Plain-English steps based on what woke your phone and used power
            </p>
          </div>
        </div>

        {actionCards.length === 0 ? (
          <p className="m3-card-subtitle">
            No major battery drain issues detected in this capture.
          </p>
        ) : (
          <div className="action-cards-grid">
            {actionCards.map((card) => (
              <article key={card.id} className={`action-card sev-${card.severity}`}>
                <div className="action-card-head">
                  <span className={`action-pill ${card.severity}`}>
                    {card.severity === 'critical'
                      ? 'High impact'
                      : card.severity === 'warning'
                        ? 'Worth fixing'
                        : 'Good to know'}
                  </span>
                </div>
                <h4>{card.title}</h4>
                <p className="action-card-summary">{card.plainSummary}</p>
                <p className="action-card-step">{card.actionStep}</p>
                <div className="action-card-foot">
                  <button
                    type="button"
                    className="m3-btn m3-btn-text"
                    onClick={() => onOpenAdvanced(card.targetTab)}
                  >
                    Inspect in Advanced View →
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* 4. Multi-Day Sleep Drain Trend */}
      {dailyIdle.length > 0 ? (
        <section className="m3-card" aria-label="Recent overnight drain trend">
          <div className="m3-card-header">
            <div>
              <h3 className="m3-card-title">Overnight Drain Over Recent Days</h3>
              <p className="m3-card-subtitle">
                Healthy standby drain while asleep is typically under 1.0%/hr
              </p>
            </div>
          </div>

          <div className="daily-chart">
            <div className="daily-bars">
              {dailyIdle.map((d) => {
                const heightPct = Math.max(8, Math.min(100, (d.idlePctPerHour / maxDailyRate) * 100));
                const high = d.idlePctPerHour > 1.5;
                return (
                  <div
                    key={`${d.from}-${d.to}`}
                    className="daily-bar-col"
                    title={`${d.from} → ${d.to}: ${d.idlePctPerHour.toFixed(2)}%/hr`}
                  >
                    <span className="daily-bar-val">{d.idlePctPerHour.toFixed(1)}%</span>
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
              {dailyIdle.map((d) => (
                <span key={`lbl-${d.from}-${d.to}`} className="daily-bar-label">
                  {formatShortDay(d.from)}
                </span>
              ))}
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
