import { describe, expect, it } from 'vitest';
import { computeWindowForensics, detectOvernightWindow } from '../src/analysis/windowForensics';
import { parseBatteryStats } from '../src/parsers/parseBatteryStats';
import type {
  BatteryStatsHistory,
  Interval,
  ParsedBundle,
  StateKey,
} from '../src/types/battery';
import { SYNTHETIC_BATTERYSTATS } from './fixtures/syntheticDumps';

const H = 3_600_000;
const M = 60_000;
const S = 1_000;

function emptyIntervals(): Record<StateKey, Interval[]> {
  return {
    screen: [],
    running: [],
    doze: [],
    power_save: [],
    mobile_radio: [],
    cellular_high_tx_power: [],
    wifi_connected: [],
    wifi_scan: [],
    audio: [],
    sensor: [],
    plugged: [],
  };
}

function makeHistory(overrides: Partial<BatteryStatsHistory> = {}): BatteryStatsHistory {
  return {
    startTs: 0,
    endTs: 10 * H,
    samples: [],
    intervals: emptyIntervals(),
    topAppIntervals: [],
    events: [],
    traceLines: [],
    ...overrides,
  };
}

function makeBundle(history: BatteryStatsHistory): ParsedBundle {
  return {
    loadedFiles: [],
    uidPackages: {},
    batteryStats: {
      history,
      dailyIdle: [],
      summary: {
        timeOnBatteryMs: 0,
        timeOnBatteryUptimeMs: 0,
        screenOffMs: 0,
        screenOffUptimeMs: 0,
        screenOnMs: 0,
        totalPartialWakelockMs: 0,
        cellularActiveMs: 0,
        cellularOosMs: 0,
        cellularOosPct: 0,
        cellularRxBytes: 0,
        cellularTxBytes: 0,
        wifiScanMs: 0,
        wifiIdleMs: 0,
        wifiDisconnPct: 0,
      },
      uids: [],
      kernelWakeLocks: [],
      partialWakeLocks: [],
      wakeupReasons: [],
      scrapedUidPackages: {},
    },
    overnightWindow: null,
    findings: [],
  };
}

describe('detectOvernightWindow', () => {
  it('returns null when endTs <= startTs', () => {
    expect(detectOvernightWindow(makeHistory({ startTs: 1000, endTs: 1000 }))).toBeNull();
    expect(detectOvernightWindow(makeHistory({ startTs: 2000, endTs: 1000 }))).toBeNull();
  });

  it('returns null when all unplugged screen-off spans are shorter than 2h', () => {
    const history = makeHistory({
      startTs: 0,
      endTs: 6 * H,
      intervals: {
        ...emptyIntervals(),
        screen: [
          { start: 0, end: 1.5 * H },
          { start: 3 * H, end: 4.5 * H },
        ],
        plugged: [{ start: 1.5 * H, end: 1.5 * H + 10 * M }],
      },
    });
    expect(detectOvernightWindow(history)).toBeNull();
  });

  it('coalesces screen-on pulses <= 60s when unplugged (including exact 60s boundary)', () => {
    const history = makeHistory({
      startTs: 0,
      endTs: 5 * H,
      intervals: {
        ...emptyIntervals(),
        screen: [
          { start: 1 * H, end: 1 * H + 30 * S },
          { start: 2 * H, end: 2 * H + 60 * S },
        ],
      },
    });
    expect(detectOvernightWindow(history)).toEqual({ start: 0, end: 5 * H });
  });

  it('splits spans when screen-on pulse is > 60s', () => {
    const history = makeHistory({
      startTs: 0,
      endTs: 6 * H,
      intervals: {
        ...emptyIntervals(),
        screen: [{ start: 2.5 * H, end: 2.5 * H + 60 * S + 1 }],
      },
    });
    // First span is 2.5h, second span is ~3.48h — neither >= 4h, so longest wins.
    expect(detectOvernightWindow(history)).toEqual({
      start: 2.5 * H + 60 * S + 1,
      end: 6 * H,
    });
  });

  it('splits spans when the device plugs in during a gap <= 60s', () => {
    const history = makeHistory({
      startTs: 0,
      endTs: 6 * H,
      intervals: {
        ...emptyIntervals(),
        plugged: [{ start: 3.5 * H, end: 3.5 * H + 10 * S }],
      },
    });
    // First span is 3.5h, second span is ~2.497h — split at plug-in, longest wins.
    expect(detectOvernightWindow(history)).toEqual({ start: 0, end: 3.5 * H });
  });

  it('prefers the most recent window >= 4h over an earlier longer window >= 4h', () => {
    const history = makeHistory({
      startTs: 0,
      endTs: 15 * H,
      intervals: {
        ...emptyIntervals(),
        // Window 1: [0, 7h] (7h >= 4h)
        // Screen-on gap: [7h, 10h]
        // Window 2: [10h, 14.5h] (4.5h >= 4h, more recent)
        screen: [
          { start: 7 * H, end: 10 * H },
          { start: 14.5 * H, end: 15 * H },
        ],
      },
    });
    expect(detectOvernightWindow(history)).toEqual({ start: 10 * H, end: 14.5 * H });
  });

  it('picks the longest candidate when all candidates are between 2h and 4h', () => {
    const history = makeHistory({
      startTs: 0,
      endTs: 10 * H,
      intervals: {
        ...emptyIntervals(),
        // Window 1: [0, 3.5h] (3.5h)
        // Window 2: [5h, 7.5h] (2.5h)
        screen: [
          { start: 3.5 * H, end: 5 * H },
          { start: 7.5 * H, end: 10 * H },
        ],
      },
    });
    expect(detectOvernightWindow(history)).toEqual({ start: 0, end: 3.5 * H });
  });

  it('coalesces SYNTHETIC_BATTERYSTATS across its 9.7s screen pulse', () => {
    const parsed = parseBatteryStats(SYNTHETIC_BATTERYSTATS);
    expect(detectOvernightWindow(parsed.history)).toEqual({
      start: Date.UTC(2026, 11, 20, 2, 5, 35, 754),
      end: Date.UTC(2026, 11, 20, 8, 38, 10, 0),
    });
  });
});

describe('computeWindowForensics', () => {
  it('computes state durations, battery deltas, medians, rankings, topApps, and slices', () => {
    const t0 = 0;
    const winStart = 2 * H;
    const winEnd = 6 * H;
    const history = makeHistory({
      startTs: t0,
      endTs: 10 * H,
      samples: [
        { ts: 0, level: 90, chargeMah: 3600, plugged: true },
        { ts: 1 * H, level: 80, chargeMah: 3200, plugged: false },
        { ts: 3 * H, level: 78, chargeMah: 3120, plugged: false },
        { ts: 5 * H, level: 72, chargeMah: 2880, plugged: false },
        { ts: 8 * H, level: 60, chargeMah: 2400, plugged: false },
      ],
      intervals: {
        ...emptyIntervals(),
        running: [
          { start: 0, end: 1 * H }, // before
          { start: 1.5 * H, end: 2.5 * H }, // overlaps start (0.5h)
          { start: 3 * H, end: 3.5 * H }, // inside (0.5h)
          { start: 5.5 * H, end: 7 * H }, // overlaps end (0.5h)
          { start: 8 * H, end: 9 * H }, // after
        ],
        mobile_radio: [{ start: 2 * H, end: 4 * H }],
        wifi_connected: [{ start: 4 * H, end: 4.25 * H }],
        wifi_scan: [{ start: 2.1 * H, end: 2.1 * H + 5 * S }],
      },
      topAppIntervals: [
        { start: 1 * H, end: 2.5 * H, label: 'com.app.a' }, // 0.5h in window
        { start: 3 * H, end: 4 * H, label: 'com.app.b' }, // 1.0h in window
        { start: 5 * H, end: 6.5 * H, label: 'com.app.a' }, // 1.0h in window -> 1.5h total
      ],
      events: [
        { ts: 1 * H, kind: 'wake_reason', uid: '0', name: '399 cp2ap_wakeup' }, // outside
        { ts: 2 * H, kind: 'wake_reason', uid: '0', name: '399 cp2ap_wakeup' },
        { ts: 2 * H + 100 * S, kind: 'wake_reason', uid: '0', name: '399 cp2ap_wakeup' },
        { ts: 2 * H + 100 * S, kind: 'wake_reason', uid: '0', name: '399 cp2ap_wakeup' }, // 0s diff ignored
        { ts: 2 * H + 300 * S, kind: 'wake_reason', uid: '0', name: '399 cp2ap_wakeup' },
        { ts: 2 * H + 700 * S, kind: 'wake_reason', uid: '0', name: '399 cp2ap_wakeup' },
        { ts: 2 * H + 750 * S, kind: 'wake_reason', uid: '0', name: '299 rtc-alarm0' },
        { ts: 3 * H, kind: 'wake_lock', uid: 'u0a10', name: 'GCM_READ' },
        { ts: 3 * H + 60 * S, kind: 'wake_lock', uid: 'u0a10', name: 'GCM_READ' },
        { ts: 3 * H + 180 * S, kind: 'wake_lock', uid: 'u0a10', name: 'GCM_READ' },
        { ts: 3 * H + 200 * S, kind: 'wake_lock', uid: 'u0a20', name: 'other' },
        { ts: 3 * H + 210 * S, kind: 'wake_lock', uid: 'u0a20', name: 'other' },
        { ts: 4 * H, kind: 'job', uid: 'u0a20', name: 'com.app.b/.Sync' },
        { ts: 4 * H + 1 * S, kind: 'fg', uid: 'u0a20', name: 'com.app.b' },
        { ts: 4 * H + 2 * S, kind: 'tmpwhitelist', uid: 'u0a20', name: 'tag' },
        { ts: 4 * H + 3 * S, kind: 'screenwake', uid: 'u0a30', name: 'com.app.c:sw' },
        { ts: 6 * H, kind: 'screenwake', uid: 'u0a30', name: 'com.app.c:sw' }, // inclusive end
        { ts: 6 * H + 1, kind: 'wake_lock', uid: 'u0a99', name: 'GCM_READ' }, // outside
      ],
      traceLines: [
        { ts: 2 * H - 1, level: 80, text: 'before' },
        { ts: 2 * H, level: 80, text: 'start' },
        { ts: 6 * H, level: 72, text: 'end' },
        { ts: 6 * H + 1, level: 72, text: 'after' },
      ],
    });

    const result = computeWindowForensics(makeBundle(history), winStart, winEnd);
    expect(result.startTs).toBe(winStart);
    expect(result.endTs).toBe(winEnd);
    expect(result.durationMs).toBe(4 * H);

    // Bracketed at winStart=2h -> sample@1h (80, 3200); winEnd=6h -> sample@5h (72, 2880)
    expect(result.levelStart).toBe(80);
    expect(result.levelEnd).toBe(72);
    expect(result.levelDelta).toBe(8);
    expect(result.chargeStartMah).toBe(3200);
    expect(result.chargeEndMah).toBe(2880);
    expect(result.chargeDeltaMah).toBe(320);
    expect(result.pctPerHour).toBeCloseTo(2.0, 5);
    expect(result.avgMa).toBeCloseTo(80.0, 5);

    expect(result.stateDurationsMs.running).toBe(1.5 * H);
    expect(result.stateDurationsMs.mobile_radio).toBe(2 * H);
    expect(result.stateDurationsMs.wifi_connected).toBe(0.25 * H);
    expect(result.stateDurationsMs.wifi_scan).toBe(5 * S);
    expect(result.stateDurationsMs.doze).toBe(0);

    // cp2ap diffs (excluding 0): [100, 200, 400] -> median 200s
    expect(result.cp2apCount).toBe(5);
    expect(result.cp2apMedianSec).toBe(200);
    // GCM_READ diffs: [60, 120] -> median 90s
    expect(result.gcmReadCount).toBe(3);
    expect(result.gcmReadMedianSec).toBe(90);

    expect(result.wakeReasons).toEqual([
      { name: '399 cp2ap_wakeup', count: 5 },
      { name: '299 rtc-alarm0', count: 1 },
    ]);
    expect(result.wakeLocks).toEqual([
      { uid: 'u0a10', name: 'GCM_READ', count: 3 },
      { uid: 'u0a20', name: 'other', count: 2 },
    ]);
    expect(result.jobs).toEqual([{ uid: 'u0a20', name: 'com.app.b/.Sync', count: 1 }]);
    expect(result.fgs).toEqual([{ uid: 'u0a20', name: 'com.app.b', count: 1 }]);
    expect(result.tmpWhitelists).toEqual([{ uid: 'u0a20', name: 'tag', count: 1 }]);
    expect(result.screenWakes).toEqual([{ uid: 'u0a30', name: 'com.app.c:sw', count: 2 }]);
    expect(result.topApps).toEqual([
      { app: 'com.app.a', durationMs: 1.5 * H },
      { app: 'com.app.b', durationMs: 1 * H },
    ]);

    expect(result.events).toHaveLength(16);
    expect(result.traceLines.map((t) => t.text)).toEqual(['start', 'end']);
  });

  it('clamps out-of-range bounds, handles reversed ranges, and omits avgMa when chargeMah is missing', () => {
    const history = makeHistory({
      startTs: 1000,
      endTs: 1000 + 2 * H,
      samples: [
        { ts: 1000, level: 50, plugged: false },
        { ts: 1000 + 2 * H, level: 48, plugged: false },
      ],
    });
    const clamped = computeWindowForensics(makeBundle(history), 0, 1000 + 5 * H);
    expect(clamped.startTs).toBe(1000);
    expect(clamped.endTs).toBe(1000 + 2 * H);
    expect(clamped.durationMs).toBe(2 * H);
    expect(clamped.pctPerHour).toBeCloseTo(1, 5);
    expect(clamped.chargeDeltaMah).toBeUndefined();
    expect(clamped.avgMa).toBeUndefined();

    const reversed = computeWindowForensics(makeBundle(history), 5000, 2000);
    expect(reversed.durationMs).toBe(0);
    expect(reversed.pctPerHour).toBeUndefined();
    expect(reversed.avgMa).toBeUndefined();
  });

  it('handles large sorted arrays efficiently via binary search', () => {
    const n = 50_000;
    const intervals: Interval[] = [];
    const events = [];
    for (let i = 0; i < n; i++) {
      intervals.push({ start: i * 1000, end: i * 1000 + 500 });
      events.push({ ts: i * 1000, kind: 'wake_reason' as const, uid: '0', name: 'rtc' });
    }
    const history = makeHistory({
      startTs: 0,
      endTs: n * 1000,
      intervals: { ...emptyIntervals(), running: intervals },
      events,
    });
    const result = computeWindowForensics(makeBundle(history), 25_000_000, 25_010_000);
    expect(result.stateDurationsMs.running).toBe(5_000);
    expect(result.events).toHaveLength(11);
  });
});
