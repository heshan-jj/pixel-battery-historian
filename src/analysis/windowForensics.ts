import type {
  BatterySample,
  BatteryStatsData,
  Interval,
  ParsedBundle,
  StateKey,
  WindowForensicsResult,
} from '../types/battery';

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

const COALESCE_GAP_MS = 60_000;
const MIN_OVERNIGHT_MS = 7_200_000; // 2 hours
const PREFERRED_OVERNIGHT_MS = 14_400_000; // 4 hours

function lowerBound<T>(arr: readonly T[], target: number, keyOf: (item: T) => number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (keyOf(arr[mid]) < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function mergeIntervals(intervals: readonly Interval[], minStart: number, maxEnd: number): Interval[] {
  const clipped: Interval[] = [];
  for (const iv of intervals) {
    const start = Math.max(minStart, iv.start);
    const end = Math.min(maxEnd, iv.end);
    if (end > start) clipped.push({ start, end });
  }
  clipped.sort((a, b) => a.start - b.start || a.end - b.end);

  const merged: Interval[] = [];
  for (const iv of clipped) {
    const prev = merged[merged.length - 1];
    if (prev && iv.start <= prev.end) {
      if (iv.end > prev.end) prev.end = iv.end;
    } else {
      merged.push({ start: iv.start, end: iv.end });
    }
  }
  return merged;
}

function subtractIntervals(base: readonly Interval[], cutouts: readonly Interval[]): Interval[] {
  const out: Interval[] = [];
  let cIdx = 0;

  for (const iv of base) {
    let cur = iv.start;
    while (cIdx < cutouts.length && cutouts[cIdx].end <= cur) {
      cIdx++;
    }
    let j = cIdx;
    while (j < cutouts.length && cutouts[j].start < iv.end) {
      const cut = cutouts[j];
      if (cut.start > cur) {
        out.push({ start: cur, end: cut.start });
      }
      cur = Math.max(cur, cut.end);
      if (cur >= iv.end) break;
      j++;
    }
    if (cur < iv.end) {
      out.push({ start: cur, end: iv.end });
    }
  }

  return out;
}

function hasOverlap(merged: readonly Interval[], start: number, end: number): boolean {
  if (end <= start) return false;
  let idx = lowerBound(merged, start, (iv) => iv.end);
  while (idx < merged.length && merged[idx].end <= start) {
    idx++;
  }
  return idx < merged.length && merged[idx].start < end;
}

/** Counts sorted non-overlapping intervals overlapping (startTs, endTs) in O(log N + K). */
export function countOverlappingIntervals(
  intervals: readonly Interval[],
  startTs: number,
  endTs: number,
): number {
  if (endTs <= startTs || intervals.length === 0) return 0;
  let idx = lowerBound(intervals, startTs, (iv) => iv.end);
  let count = 0;
  while (idx < intervals.length && intervals[idx].start < endTs) {
    if (intervals[idx].end > startTs) count++;
    idx++;
  }
  return count;
}

function medianIntervalSec(timestamps: readonly number[]): number | undefined {
  const diffs: number[] = [];
  for (let i = 1; i < timestamps.length; i++) {
    const diffSec = (timestamps[i] - timestamps[i - 1]) / 1000;
    if (diffSec > 0) diffs.push(diffSec);
  }
  if (diffs.length === 0) return undefined;
  diffs.sort((a, b) => a - b);
  const mid = diffs.length >> 1;
  return diffs.length % 2 === 1 ? diffs[mid] : (diffs[mid - 1] + diffs[mid]) / 2;
}

function incrementUidName(
  map: Map<string, { uid: string; name: string; count: number }>,
  uid: string,
  name: string,
): void {
  const key = `${uid}\0${name}`;
  const entry = map.get(key);
  if (entry) entry.count++;
  else map.set(key, { uid, name, count: 1 });
}

function sortUidNameCounts(
  map: Map<string, { uid: string; name: string; count: number }>,
): Array<{ uid: string; name: string; count: number }> {
  return [...map.values()].sort(
    (a, b) => b.count - a.count || a.uid.localeCompare(b.uid) || a.name.localeCompare(b.name),
  );
}

/** Detects the best unplugged screen-off overnight window, coalescing <= 60s screen pulses. */
export function detectOvernightWindow(history: BatteryStatsData['history']): Interval | null {
  if (history.endTs <= history.startTs) return null;

  const pluggedMerged = mergeIntervals(history.intervals.plugged, history.startTs, history.endTs);
  const screenMerged = mergeIntervals(history.intervals.screen, history.startTs, history.endTs);

  const unplugged = subtractIntervals([{ start: history.startTs, end: history.endTs }], pluggedMerged);
  const screenOff = subtractIntervals(unplugged, screenMerged);

  const coalesced: Interval[] = [];
  for (const span of screenOff) {
    const prev = coalesced[coalesced.length - 1];
    if (
      prev &&
      span.start - prev.end <= COALESCE_GAP_MS &&
      !hasOverlap(pluggedMerged, prev.end, span.start)
    ) {
      prev.end = span.end;
    } else {
      coalesced.push({ start: span.start, end: span.end });
    }
  }

  const candidates = coalesced.filter((iv) => iv.end - iv.start >= MIN_OVERNIGHT_MS);
  if (candidates.length === 0) return null;

  const longCandidates = candidates.filter((iv) => iv.end - iv.start >= PREFERRED_OVERNIGHT_MS);
  if (longCandidates.length > 0) {
    return longCandidates.reduce((best, cur) =>
      cur.end > best.end || (cur.end === best.end && cur.end - cur.start > best.end - best.start)
        ? cur
        : best,
    );
  }

  return candidates.reduce((best, cur) => {
    const curDur = cur.end - cur.start;
    const bestDur = best.end - best.start;
    return curDur > bestDur || (curDur === bestDur && cur.end > best.end) ? cur : best;
  });
}

function bracketSamples(
  samples: readonly BatterySample[],
  startTs: number,
  endTs: number,
): { startSample?: BatterySample; endSample?: BatterySample } {
  if (samples.length === 0) return {};

  // BatteryStats logs level/charge on change (step function), so prefer the latest sample <= bound.
  const startIdx = lowerBound(samples, startTs, (s) => s.ts);
  let startSample: BatterySample | undefined;
  if (startIdx < samples.length && samples[startIdx].ts === startTs) {
    startSample = samples[startIdx];
  } else if (startIdx > 0) {
    startSample = samples[startIdx - 1];
  } else if (startIdx < samples.length && samples[startIdx].ts <= endTs) {
    startSample = samples[startIdx];
  }

  const afterEnd = lowerBound(samples, endTs + 1, (s) => s.ts);
  const endSample = afterEnd > 0 ? samples[afterEnd - 1] : undefined;

  return startSample && endSample ? { startSample, endSample } : { startSample, endSample: undefined };
}

/** Computes O(log N + K) battery, state, event, and top-app forensics for [startTs, endTs]. */
export function computeWindowForensics(
  bundle: ParsedBundle,
  startTs: number,
  endTs: number,
): WindowForensicsResult {
  const { history } = bundle.batteryStats;
  const clampedStart =
    history.endTs > history.startTs
      ? Math.max(history.startTs, Math.min(history.endTs, startTs))
      : startTs;
  const clampedEnd =
    history.endTs > history.startTs
      ? Math.max(clampedStart, Math.min(history.endTs, endTs))
      : Math.max(clampedStart, endTs);
  const durationMs = Math.max(0, clampedEnd - clampedStart);
  const durationHours = durationMs / 3_600_000;

  const { startSample, endSample } = bracketSamples(history.samples, clampedStart, clampedEnd);
  const levelStart = startSample?.level;
  const levelEnd = endSample?.level;
  const levelDelta =
    levelStart !== undefined && levelEnd !== undefined ? levelStart - levelEnd : undefined;
  const chargeStartMah = startSample?.chargeMah;
  const chargeEndMah = endSample?.chargeMah;
  const chargeDeltaMah =
    chargeStartMah !== undefined && chargeEndMah !== undefined
      ? chargeStartMah - chargeEndMah
      : undefined;
  const pctPerHour =
    durationHours > 0 && levelDelta !== undefined ? levelDelta / durationHours : undefined;
  const avgMa =
    durationHours > 0 && chargeDeltaMah !== undefined ? chargeDeltaMah / durationHours : undefined;

  const stateDurationsMs: Record<StateKey, number> = {
    screen: 0,
    running: 0,
    doze: 0,
    power_save: 0,
    mobile_radio: 0,
    cellular_high_tx_power: 0,
    wifi_connected: 0,
    wifi_scan: 0,
    audio: 0,
    sensor: 0,
    plugged: 0,
  };

  for (const key of STATE_KEYS) {
    const ivs = history.intervals[key];
    let idx = lowerBound(ivs, clampedStart, (iv) => iv.end);
    let total = 0;
    while (idx < ivs.length && ivs[idx].start < clampedEnd) {
      total += Math.max(0, Math.min(ivs[idx].end, clampedEnd) - Math.max(ivs[idx].start, clampedStart));
      idx++;
    }
    stateDurationsMs[key] = total;
  }

  const appTotals = new Map<string, number>();
  let appIdx = lowerBound(history.topAppIntervals, clampedStart, (iv) => iv.end);
  while (appIdx < history.topAppIntervals.length && history.topAppIntervals[appIdx].start < clampedEnd) {
    const iv = history.topAppIntervals[appIdx];
    const overlap = Math.max(0, Math.min(iv.end, clampedEnd) - Math.max(iv.start, clampedStart));
    if (overlap > 0) {
      appTotals.set(iv.label, (appTotals.get(iv.label) ?? 0) + overlap);
    }
    appIdx++;
  }
  const topApps = [...appTotals.entries()]
    .map(([app, dur]) => ({ app, durationMs: dur }))
    .sort((a, b) => b.durationMs - a.durationMs || a.app.localeCompare(b.app));

  const evStart = lowerBound(history.events, clampedStart, (e) => e.ts);
  const evEnd = lowerBound(history.events, clampedEnd + 1, (e) => e.ts);
  const events = history.events.slice(evStart, evEnd);

  const wakeReasonMap = new Map<string, number>();
  const wakeLockMap = new Map<string, { uid: string; name: string; count: number }>();
  const jobMap = new Map<string, { uid: string; name: string; count: number }>();
  const fgMap = new Map<string, { uid: string; name: string; count: number }>();
  const tmpWhitelistMap = new Map<string, { uid: string; name: string; count: number }>();
  const screenWakeMap = new Map<string, { uid: string; name: string; count: number }>();
  const cp2apTs: number[] = [];
  const gcmReadTs: number[] = [];

  for (const ev of events) {
    switch (ev.kind) {
      case 'wake_reason':
        wakeReasonMap.set(ev.name, (wakeReasonMap.get(ev.name) ?? 0) + 1);
        if (ev.name.includes('cp2ap_wakeup')) cp2apTs.push(ev.ts);
        break;
      case 'wake_lock':
        incrementUidName(wakeLockMap, ev.uid, ev.name);
        if (ev.name === 'GCM_READ') gcmReadTs.push(ev.ts);
        break;
      case 'job':
        incrementUidName(jobMap, ev.uid, ev.name);
        break;
      case 'fg':
        incrementUidName(fgMap, ev.uid, ev.name);
        break;
      case 'tmpwhitelist':
        incrementUidName(tmpWhitelistMap, ev.uid, ev.name);
        break;
      case 'screenwake':
        incrementUidName(screenWakeMap, ev.uid, ev.name);
        break;
    }
  }

  const trStart = lowerBound(history.traceLines, clampedStart, (t) => t.ts);
  const trEnd = lowerBound(history.traceLines, clampedEnd + 1, (t) => t.ts);
  const traceLines = history.traceLines.slice(trStart, trEnd);

  return {
    startTs: clampedStart,
    endTs: clampedEnd,
    durationMs,
    levelStart,
    levelEnd,
    levelDelta,
    chargeStartMah,
    chargeEndMah,
    chargeDeltaMah,
    pctPerHour,
    avgMa,
    stateDurationsMs,
    cp2apCount: cp2apTs.length,
    gcmReadCount: gcmReadTs.length,
    cp2apMedianSec: medianIntervalSec(cp2apTs),
    gcmReadMedianSec: medianIntervalSec(gcmReadTs),
    wakeReasons: [...wakeReasonMap.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    wakeLocks: sortUidNameCounts(wakeLockMap),
    jobs: sortUidNameCounts(jobMap),
    fgs: sortUidNameCounts(fgMap),
    tmpWhitelists: sortUidNameCounts(tmpWhitelistMap),
    screenWakes: sortUidNameCounts(screenWakeMap),
    topApps,
    events,
    traceLines,
  };
}
