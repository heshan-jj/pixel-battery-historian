import type { ParsedBundle, WakeLockRow, WindowForensicsResult } from '../types/battery';

const EPOCH_MS_THRESHOLD = 1e11;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Formats milliseconds into a compact human-readable duration (e.g. "2d 6h 21m", "4m 12s"). */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = Math.floor(ms / 1000);
  const d = Math.floor(totalSec / 86_400);
  const h = Math.floor((totalSec % 86_400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  if (m > 0) return s > 0 ? `${m}m ${s}s` : `${m}m`;
  return ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : `${s}s`;
}

/** Formats byte counts using binary units (B, KB, MB, GB, TB). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 4) return `${(bytes / 1024 ** 4).toFixed(2)} TB`;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
}

/** Formats UTC wall-clock ms (matching BatteryStats Date.UTC encoding) or elapsed Format-1 ms. */
export function formatTs(ts: number, withSeconds = true): string {
  if (!Number.isFinite(ts)) return '--';
  if (ts < EPOCH_MS_THRESHOLD) {
    const totalSec = Math.max(0, Math.floor(ts / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return withSeconds ? `+${pad2(h)}:${pad2(m)}:${pad2(s)}` : `+${pad2(h)}:${pad2(m)}`;
  }
  const d = new Date(ts);
  const date = `${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  const time = withSeconds
    ? `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`
    : `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  return `${date} ${time}`;
}

export function formatMah(value: number | undefined, decimals = 0): string {
  if (value === undefined || !Number.isFinite(value)) return 'n/a';
  return `${value.toFixed(decimals)} mAh`;
}

/** Checks whether a partial wakelock matches the stale BatteryStats timer heuristic in diagnostics.ts. */
export function isStalePartialWakeLock(
  wl: WakeLockRow,
  bundle: ParsedBundle,
  overnight: WindowForensicsResult | null,
): boolean {
  const { screenOffMs, screenOffUptimeMs } = bundle.batteryStats.summary;
  if (screenOffMs <= 0 || wl.runningForMs === undefined || wl.runningForMs < 0.9 * screenOffMs) {
    return false;
  }
  const powerRefZero =
    bundle.power?.suspendBlockers.some(
      (b) => b.name === 'PowerManagerService.WakeLocks' && b.refCount === 0,
    ) ?? false;
  const overnightAwakeRatio =
    overnight && overnight.durationMs > 0
      ? overnight.stateDurationsMs.running / overnight.durationMs
      : undefined;
  const summaryAwakeRatio = screenOffUptimeMs / screenOffMs;
  const lowCpuAwake =
    (overnightAwakeRatio !== undefined && overnightAwakeRatio < 0.2) ||
    (!bundle.power && summaryAwakeRatio < 0.2);
  return powerRefZero || lowCpuAwake;
}
