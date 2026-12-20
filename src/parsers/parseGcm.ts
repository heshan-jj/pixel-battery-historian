import type { GcmData } from '../types/battery';
import { normalizeText, parseDurationMs } from './textUtils';

function parseMonthDayTimestampMs(ts: string): number | null {
  const match = ts.match(/^(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})\.(\d{3})$/);
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  const hour = Number(match[3]);
  const minute = Number(match[4]);
  const second = Number(match[5]);
  const ms = Number(match[6]);
  // Use leap year 2024 so 02-29 timestamps parse cleanly.
  return Date.UTC(2024, month - 1, day, hour, minute, second, ms);
}

function parseLatencySec(text: string): number {
  const trimmed = text.trim();
  if (!trimmed || trimmed === '-') return 0;
  if (/^\d+(?:\.\d+)?s$/i.test(trimmed)) {
    return Number(trimmed.slice(0, -1));
  }
  if (/^\d+(?:\.\d+)?ms$/i.test(trimmed)) {
    return Number(trimmed.slice(0, -2)) / 1000;
  }
  const asNum = Number(trimmed);
  if (Number.isFinite(asNum)) return asNum;
  return parseDurationMs(trimmed) / 1000;
}

function computeMedianServerHbSec(timestamps: string[]): number | undefined {
  const diffsSec: number[] = [];
  let prevMs: number | null = null;

  for (const ts of timestamps) {
    const ms = parseMonthDayTimestampMs(ts);
    if (ms === null) continue;
    if (prevMs !== null) {
      const diffSec = (ms - prevMs) / 1000;
      if (diffSec > 0 && diffSec <= 3600) {
        diffsSec.push(diffSec);
      }
    }
    prevMs = ms;
  }

  if (diffsSec.length === 0) return undefined;
  diffsSec.sort((a, b) => a - b);
  const mid = Math.floor(diffsSec.length / 2);
  const median =
    diffsSec.length % 2 === 1
      ? diffsSec[mid]
      : (diffsSec[mid - 1] + diffsSec[mid]) / 2;
  return Math.round(median * 1000) / 1000;
}

/** Parses `dumpsys activity service GcmService` output into GcmData. */
export function parseGcm(raw: string): GcmData {
  const result: GcmData = {
    wifiIntervalsMs: [],
    serverHbTimestamps: [],
    hourlySummary: [],
    incidents: [],
    stoppedAppHighPriSpam: [],
  };

  const spamCounts = new Map<string, number>();
  let currentNetworkType: number | null = null;
  let currentIncident: GcmData['incidents'][number] | null = null;

  for (const line of normalizeText(raw).split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      currentIncident = null;
      continue;
    }

    if (currentIncident) {
      const rootMatch = trimmed.match(/^Root Failure:\s*(.+)$/i);
      if (rootMatch) {
        currentIncident.rootFailure = rootMatch[1].trim();
        continue;
      }
      const pathMatch = trimmed.match(/^Network Path:\s*(.+)$/i);
      if (pathMatch) {
        currentIncident.networkPath = pathMatch[1].trim();
        continue;
      }
      if (!trimmed.startsWith('[INCIDENT')) {
        currentIncident = null;
      }
    }

    const connectedMatch = trimmed.match(/^connected=(.+)$/);
    if (connectedMatch) {
      result.connectedEndpoint = connectedMatch[1].trim();
      continue;
    }

    const heartbeatMatch = trimmed.match(/^Heartbeat:\s*(.+)$/);
    if (heartbeatMatch) {
      result.heartbeatAlarmText = heartbeatMatch[1].trim();
      continue;
    }

    const adaptiveMatch = trimmed.match(
      /^Adaptive Heartbeat type\s+(\d+):\s*(true|false)\b/i,
    );
    if (adaptiveMatch) {
      const netType = Number(adaptiveMatch[1]);
      const enabled = adaptiveMatch[2].toLowerCase() === 'true';
      currentNetworkType = netType;
      if (netType === 0) result.mobileAdaptiveEnabled = enabled;
      if (netType === 1) result.wifiAdaptiveEnabled = enabled;
      continue;
    }

    const networkTypeMatch = trimmed.match(/^Network type:\s*(\d+)/i);
    if (networkTypeMatch) {
      currentNetworkType = Number(networkTypeMatch[1]);
      continue;
    }

    const hbIntervalMatch = trimmed.match(/\bheartbeat_interval:\s*(\d+)/);
    if (hbIntervalMatch && currentNetworkType === 1) {
      result.wifiIntervalsMs.push(Number(hbIntervalMatch[1]));
      continue;
    }

    const serverHbMatch = trimmed.match(
      /^(\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d{3})\b.*Received Server HB\b/,
    );
    if (serverHbMatch) {
      result.serverHbTimestamps.push(serverHbMatch[1]);
      continue;
    }

    const spamMatch = trimmed.match(
      /Failed to broadcast to stopped app\s+(\S+)\s+\([^)]*\bpriority=HIGH\b[^)]*\)/,
    );
    if (spamMatch) {
      const pkg = spamMatch[1];
      spamCounts.set(pkg, (spamCounts.get(pkg) ?? 0) + 1);
      continue;
    }

    if (/^\d{2}-\d{2}\s+\d{2}:\d{2}\s*\|/.test(trimmed)) {
      const parts = trimmed.split('|').map((p) => p.trim());
      if (parts.length >= 8) {
        result.hourlySummary.push({
          hourUtc: parts[0],
          conns: Number(parts[1]) || 0,
          drops: Number(parts[2]) || 0,
          primaryError: parts[3],
          hiPri: Number(parts[4]) || 0,
          delay: Number(parts[5]) || 0,
          maxLatSec: parseLatencySec(parts[6]),
          hbOver2s: Number(parts[7]) || 0,
        });
      }
      continue;
    }

    const incidentMatch = trimmed.match(
      /^\[INCIDENT #(\d+)\]\s+(.+?)\s+UTC\s*(?:\(([^)]*)\))?/i,
    );
    if (incidentMatch) {
      const entry: GcmData['incidents'][number] = {
        id: Number(incidentMatch[1]),
        timestampUtc: incidentMatch[2].trim(),
        rootFailure: '',
        networkPath: '',
      };
      const meta = incidentMatch[3];
      if (meta) {
        const durMatch = meta.match(/Duration:\s*([^,)]+)/i);
        if (durMatch) {
          const durText = durMatch[1].trim();
          const sec = /^\d+(?:\.\d+)?s$/i.test(durText)
            ? Number(durText.slice(0, -1))
            : parseDurationMs(durText) / 1000;
          if (Number.isFinite(sec) && (sec > 0 || /^0+s?$/i.test(durText))) {
            entry.durationSec = sec;
          }
        }
      }
      result.incidents.push(entry);
      currentIncident = entry;
    }
  }

  const medianSec = computeMedianServerHbSec(result.serverHbTimestamps);
  if (medianSec !== undefined) {
    result.serverHbMedianIntervalSec = medianSec;
  }

  result.stoppedAppHighPriSpam = Array.from(spamCounts.entries())
    .map(([pkg, count]) => ({ pkg, count }))
    .sort((a, b) => b.count - a.count || a.pkg.localeCompare(b.pkg));

  return result;
}
