import type { BatteryStatsHistory, Interval, StateKey } from '../types/battery';

const STATE_KEYS: readonly StateKey[] = [
  'screen',
  'running',
  'doze',
  'power_save',
  'mobile_radio',
  'cellular_high_tx_power',
  'wifi_connected',
  'wifi_scan',
  'audio',
  'sensor',
  'plugged',
];

const DEFAULT_MIN_SPAN_MS = 60_000;

/** First index where keyOf(arr[i]) >= target. */
export function lowerBound<T>(
  arr: readonly T[],
  target: number,
  keyOf: (item: T) => number,
): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (keyOf(arr[mid]) < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** First index where keyOf(arr[i]) > target. */
export function upperBound<T>(
  arr: readonly T[],
  target: number,
  keyOf: (item: T) => number,
): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (keyOf(arr[mid]) <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Maps a timestamp to a canvas X coordinate within [0, width]. */
export function tsToX(ts: number, viewStart: number, viewEnd: number, width: number): number {
  const span = viewEnd - viewStart;
  if (!Number.isFinite(span) || span <= 0 || !Number.isFinite(width) || width <= 0) return 0;
  return ((ts - viewStart) / span) * width;
}

/** Maps a canvas X coordinate within [0, width] to a timestamp. */
export function xToTs(x: number, viewStart: number, viewEnd: number, width: number): number {
  const span = viewEnd - viewStart;
  if (!Number.isFinite(span) || span <= 0 || !Number.isFinite(width) || width <= 0) {
    return viewStart;
  }
  return viewStart + (x / width) * span;
}

/** Zooms [viewStart, viewEnd] around anchorTs by factor, clamped to [fullStart, fullEnd] and minSpanMs. */
export function zoomRange(
  viewStart: number,
  viewEnd: number,
  fullStart: number,
  fullEnd: number,
  anchorTs: number,
  factor: number,
  minSpanMs = DEFAULT_MIN_SPAN_MS,
): Interval {
  if (!Number.isFinite(fullStart) || !Number.isFinite(fullEnd) || fullEnd <= fullStart) {
    return { start: fullStart, end: fullStart };
  }

  const fullSpan = fullEnd - fullStart;
  const curSpan = viewEnd - viewStart;
  if (!Number.isFinite(curSpan) || curSpan <= 0) {
    return { start: fullStart, end: fullEnd };
  }
  if (!Number.isFinite(factor) || factor <= 0) {
    return panRange(viewStart, viewEnd, fullStart, fullEnd, 0);
  }

  const effectiveMin = Math.min(Math.max(0, minSpanMs), fullSpan);
  const newSpan = Math.min(fullSpan, Math.max(effectiveMin, curSpan * factor));
  const rel = Number.isFinite(anchorTs) ? (anchorTs - viewStart) / curSpan : 0.5;
  let start = (Number.isFinite(anchorTs) ? anchorTs : viewStart + curSpan * 0.5) - rel * newSpan;
  let end = start + newSpan;

  if (start < fullStart) {
    start = fullStart;
    end = fullStart + newSpan;
  }
  if (end > fullEnd) {
    end = fullEnd;
    start = Math.max(fullStart, fullEnd - newSpan);
  }

  return { start, end };
}

/** Shifts [viewStart, viewEnd] by deltaMs while preserving span width inside [fullStart, fullEnd]. */
export function panRange(
  viewStart: number,
  viewEnd: number,
  fullStart: number,
  fullEnd: number,
  deltaMs: number,
): Interval {
  if (!Number.isFinite(fullStart) || !Number.isFinite(fullEnd) || fullEnd <= fullStart) {
    return { start: fullStart, end: fullStart };
  }

  const fullSpan = fullEnd - fullStart;
  const rawSpan = Number.isFinite(viewEnd - viewStart) ? Math.max(0, viewEnd - viewStart) : fullSpan;
  const span = Math.min(fullSpan, rawSpan);
  const safeDelta = Number.isFinite(deltaMs) ? deltaMs : 0;

  let start = viewStart + safeDelta;
  if (start < fullStart) start = fullStart;
  if (start + span > fullEnd) start = fullEnd - span;

  return { start, end: start + span };
}

function isActiveAt(intervals: readonly Interval[], ts: number): boolean {
  let idx = lowerBound(intervals, ts, (iv) => iv.end);
  while (idx < intervals.length && intervals[idx].end <= ts) idx++;
  return idx < intervals.length && intervals[idx].start <= ts && ts < intervals[idx].end;
}

/** Binary-search snapshot at ts: latest sample <= ts (or first sample), active states, and top app. */
export function sampleAtTs(
  history: BatteryStatsHistory,
  ts: number,
): { level?: number; chargeMah?: number; plugged: boolean; activeStates: StateKey[]; topApp?: string } {
  const { samples, intervals, topAppIntervals } = history;
  const sampleIdx = upperBound(samples, ts, (s) => s.ts) - 1;
  const sample = sampleIdx >= 0 ? samples[sampleIdx] : samples.length > 0 ? samples[0] : undefined;

  const activeStates: StateKey[] = [];
  for (const key of STATE_KEYS) {
    if (isActiveAt(intervals[key], ts)) {
      activeStates.push(key);
    }
  }

  let topApp: string | undefined;
  let appIdx = lowerBound(topAppIntervals, ts, (iv) => iv.end);
  while (appIdx < topAppIntervals.length && topAppIntervals[appIdx].end <= ts) appIdx++;
  if (appIdx < topAppIntervals.length && topAppIntervals[appIdx].start <= ts && ts < topAppIntervals[appIdx].end) {
    topApp = topAppIntervals[appIdx].label;
  }

  // Prefer intervals.plugged when populated; fall back to sample.plugged for sparse fixtures.
  const plugged =
    intervals.plugged.length > 0 ? activeStates.includes('plugged') : (sample?.plugged ?? false);

  return {
    level: sample?.level,
    chargeMah: sample?.chargeMah,
    plugged,
    activeStates,
    topApp,
  };
}
