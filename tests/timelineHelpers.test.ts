import { describe, expect, it } from 'vitest';
import {
  panRange,
  sampleAtTs,
  tsToX,
  xToTs,
  zoomRange,
} from '../src/analysis/timelineHelpers';
import type { BatteryStatsHistory, Interval, StateKey } from '../src/types/battery';

const MIN = 60_000;
const HOUR = 3_600_000;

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
    endTs: 10 * HOUR,
    samples: [],
    intervals: emptyIntervals(),
    topAppIntervals: [],
    events: [],
    traceLines: [],
    ...overrides,
  };
}

describe('tsToX and xToTs', () => {
  it('round-trips timestamps accurately across the viewport', () => {
    const viewStart = 1_000;
    const viewEnd = 11_000;
    const width = 500;

    expect(tsToX(viewStart, viewStart, viewEnd, width)).toBe(0);
    expect(tsToX(viewEnd, viewStart, viewEnd, width)).toBe(500);
    expect(tsToX(6_000, viewStart, viewEnd, width)).toBe(250);

    for (const ts of [viewStart, 2_345, 6_000, 9_999, viewEnd]) {
      const x = tsToX(ts, viewStart, viewEnd, width);
      expect(xToTs(x, viewStart, viewEnd, width)).toBeCloseTo(ts, 8);
    }
  });

  it('handles zero/negative width and zero/inverted span without NaN', () => {
    expect(tsToX(500, 0, 1_000, 0)).toBe(0);
    expect(tsToX(500, 0, 1_000, -100)).toBe(0);
    expect(tsToX(500, 1_000, 1_000, 400)).toBe(0);
    expect(tsToX(500, 2_000, 1_000, 400)).toBe(0);

    expect(xToTs(100, 1_000, 2_000, 0)).toBe(1_000);
    expect(xToTs(100, 1_000, 2_000, -50)).toBe(1_000);
    expect(xToTs(100, 1_000, 1_000, 400)).toBe(1_000);
    expect(xToTs(100, 2_000, 1_000, 400)).toBe(2_000);
  });
});

describe('zoomRange', () => {
  it('zooms in and preserves anchor relative position', () => {
    const viewStart = 2 * HOUR;
    const viewEnd = 6 * HOUR;
    const anchorTs = 3 * HOUR; // 25% from left edge
    const zoomed = zoomRange(viewStart, viewEnd, 0, 10 * HOUR, anchorTs, 0.5);

    expect(zoomed.end - zoomed.start).toBeCloseTo(2 * HOUR, 6);
    expect((anchorTs - zoomed.start) / (zoomed.end - zoomed.start)).toBeCloseTo(0.25, 8);
  });

  it('zooms out and preserves anchor relative position when inside full bounds', () => {
    const viewStart = 4 * HOUR;
    const viewEnd = 6 * HOUR;
    const anchorTs = 5.5 * HOUR; // 75% from left edge
    const zoomed = zoomRange(viewStart, viewEnd, 0, 10 * HOUR, anchorTs, 2);

    expect(zoomed.end - zoomed.start).toBeCloseTo(4 * HOUR, 6);
    expect((anchorTs - zoomed.start) / (zoomed.end - zoomed.start)).toBeCloseTo(0.75, 8);
  });

  it('clamps to [fullStart, fullEnd] when zooming out past full bounds or anchoring near an edge', () => {
    const fullStart = 1 * HOUR;
    const fullEnd = 5 * HOUR;

    expect(zoomRange(2 * HOUR, 3 * HOUR, fullStart, fullEnd, 2.5 * HOUR, 10)).toEqual({
      start: fullStart,
      end: fullEnd,
    });

    const clampedLeft = zoomRange(fullStart, 2 * HOUR, fullStart, fullEnd, 1.8 * HOUR, 2);
    expect(clampedLeft.start).toBe(fullStart);
    expect(clampedLeft.end - clampedLeft.start).toBeCloseTo(2 * HOUR, 6);

    const clampedRight = zoomRange(4 * HOUR, fullEnd, fullStart, fullEnd, 4.1 * HOUR, 2);
    expect(clampedRight.end).toBe(fullEnd);
    expect(clampedRight.end - clampedRight.start).toBeCloseTo(2 * HOUR, 6);
  });

  it('enforces default minSpanMs (60_000) and custom minSpanMs', () => {
    const defaultMin = zoomRange(0, 2 * MIN, 0, HOUR, MIN, 0.1);
    expect(defaultMin.end - defaultMin.start).toBe(MIN);

    const customMin = zoomRange(0, 10 * MIN, 0, HOUR, 5 * MIN, 0.1, 5 * MIN);
    expect(customMin.end - customMin.start).toBe(5 * MIN);
  });

  it('handles fullSpan smaller than minSpanMs and degenerate bounds safely', () => {
    expect(zoomRange(100, 10_100, 100, 10_100, 5_000, 0.5)).toEqual({
      start: 100,
      end: 10_100,
    });
    expect(zoomRange(500, 500, 500, 500, 500, 0.5)).toEqual({
      start: 500,
      end: 500,
    });
    expect(zoomRange(1_000, 2_000, 0, 10_000, 1_500, Number.NaN)).toEqual({
      start: 1_000,
      end: 2_000,
    });
    expect(zoomRange(1_000, 2_000, 0, 10_000, 1_500, 0)).toEqual({
      start: 1_000,
      end: 2_000,
    });
  });
});

describe('panRange', () => {
  it('shifts left and right while preserving span width', () => {
    expect(panRange(2 * HOUR, 5 * HOUR, 0, 10 * HOUR, HOUR)).toEqual({
      start: 3 * HOUR,
      end: 6 * HOUR,
    });
    expect(panRange(2 * HOUR, 5 * HOUR, 0, 10 * HOUR, -HOUR)).toEqual({
      start: HOUR,
      end: 4 * HOUR,
    });
  });

  it('clamps strictly within [fullStart, fullEnd]', () => {
    expect(panRange(2 * HOUR, 5 * HOUR, 0, 10 * HOUR, -5 * HOUR)).toEqual({
      start: 0,
      end: 3 * HOUR,
    });
    expect(panRange(2 * HOUR, 5 * HOUR, 0, 10 * HOUR, 8 * HOUR)).toEqual({
      start: 7 * HOUR,
      end: 10 * HOUR,
    });
  });

  it('handles full-width, degenerate, and NaN delta safely', () => {
    expect(panRange(0, 10 * HOUR, 0, 10 * HOUR, HOUR)).toEqual({
      start: 0,
      end: 10 * HOUR,
    });
    expect(panRange(500, 500, 500, 500, 100)).toEqual({
      start: 500,
      end: 500,
    });
    expect(panRange(2 * HOUR, 4 * HOUR, 0, 10 * HOUR, Number.NaN)).toEqual({
      start: 2 * HOUR,
      end: 4 * HOUR,
    });
  });
});

describe('sampleAtTs', () => {
  it('returns empty sample fields and plugged=false for an empty history', () => {
    const empty = makeHistory({ startTs: 0, endTs: 0 });
    expect(sampleAtTs(empty, 500)).toEqual({
      level: undefined,
      chargeMah: undefined,
      plugged: false,
      activeStates: [],
      topApp: undefined,
    });
  });

  it('finds latest sample <= ts, or nearest first sample before start', () => {
    const history = makeHistory({
      samples: [
        { ts: 1_000, level: 95, chargeMah: 4_100, plugged: false },
        { ts: 5_000, level: 90, chargeMah: 3_880, plugged: false },
        { ts: 9_000, level: 88, chargeMah: 3_800, plugged: true },
      ],
    });

    // Before first sample -> nearest (first) sample
    expect(sampleAtTs(history, 200)).toMatchObject({
      level: 95,
      chargeMah: 4_100,
      plugged: false,
    });
    // Exact match
    expect(sampleAtTs(history, 5_000)).toMatchObject({
      level: 90,
      chargeMah: 3_880,
      plugged: false,
    });
    // Between samples -> latest <= ts
    expect(sampleAtTs(history, 7_500)).toMatchObject({
      level: 90,
      chargeMah: 3_880,
      plugged: false,
    });
    // After last sample -> latest <= ts (no intervals.plugged, falls back to sample.plugged)
    expect(sampleAtTs(history, 12_000)).toMatchObject({
      level: 88,
      chargeMah: 3_800,
      plugged: true,
    });
  });

  it('reports active states with half-open [start, end) semantics and active topApp', () => {
    const history = makeHistory({
      samples: [{ ts: 0, level: 80, plugged: true }],
      intervals: {
        ...emptyIntervals(),
        screen: [
          { start: 1_000, end: 3_000 },
          { start: 3_000, end: 5_000 },
        ],
        running: [{ start: 1_000, end: 6_000 }],
        wifi_connected: [{ start: 2_000, end: 4_000 }],
        plugged: [{ start: 0, end: 2_000 }],
      },
      topAppIntervals: [
        { start: 1_000, end: 3_000, label: 'com.example.alpha' },
        { start: 3_000, end: 5_000, label: 'com.example.beta' },
      ],
    });

    // At touching boundary ts=3_000: picks [3_000, 5_000) and beta; plugged interval ended at 2_000
    expect(sampleAtTs(history, 3_000)).toEqual({
      level: 80,
      chargeMah: undefined,
      plugged: false,
      activeStates: ['screen', 'running', 'wifi_connected'],
      topApp: 'com.example.beta',
    });

    // Inside plugged interval
    expect(sampleAtTs(history, 1_500)).toMatchObject({
      plugged: true,
      activeStates: ['screen', 'running', 'plugged'],
      topApp: 'com.example.alpha',
    });

    // At exclusive end ts=5_000: screen and topApp ended, running still active
    expect(sampleAtTs(history, 5_000)).toEqual({
      level: 80,
      chargeMah: undefined,
      plugged: false,
      activeStates: ['running'],
      topApp: undefined,
    });
  });
});
