import type {
  BatterySample,
  BatteryStatsData,
  BatteryStatsSummary,
  DailyIdleRow,
  HistoryEvent,
  Interval,
  LabeledInterval,
  StateKey,
  UidPowerComponents,
  UidPowerRow,
  WakeLockRow,
} from '../types/battery';
import { parseBytes, parseDurationMs } from './textUtils';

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

const HALF_YEAR_MS = 180 * 86_400_000;
const PROGRESS_LINE_INTERVAL = 10_000;

const TIME_ANCHOR_RE = /(?:RESET:)?TIME:\s*(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})-(\d{2})/;
const START_CLOCK_RE = /Start clock time:\s*(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})-(\d{2})/;
const FORMAT1_LINE_RE = /^(\+\S+|0)\s+\(\d+\)\s*(.*)$/;
const PACKAGE_NAME_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;
const COMPONENT_KV_RE = /([a-zA-Z_][a-zA-Z0-9_:]*)=([\d.]+)(?:\s*\(([^)]+)\))?/g;
const WAKELOCK_BODY_RE = /^(.+?):\s*((?:\d+(?:\.\d+)?\s*(?:ms|d|h|m|s)\s*)+)(.*)$/i;
const UID_DETAIL_HEADER_RE = /^ {2}(u\d+[a-z]\d+|-?\d+):\s*$/;

function emptyComponents(): UidPowerComponents {
  return {
    screen: 0,
    cpu: 0,
    mobile_radio: 0,
    wifi: 0,
    wakelock: 0,
    wakelockDurationMs: 0,
    camera: 0,
    audio: 0,
    video: 0,
    gpu: 0,
    gnss: 0,
    sensors: 0,
  };
}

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

function emptySummary(): BatteryStatsSummary {
  return {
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
  };
}

function addUnique(map: Record<string, string[]>, key: string, value: string): void {
  const list = map[key] ?? (map[key] = []);
  if (!list.includes(value)) {
    list.push(value);
  }
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

function parse2Digits(s: string, i: number): number {
  const a = s.charCodeAt(i) - 48;
  const b = s.charCodeAt(i + 1) - 48;
  if (a < 0 || a > 9 || b < 0 || b > 9) return -1;
  return a * 10 + b;
}

function parse3Digits(s: string, i: number): number {
  const a = s.charCodeAt(i) - 48;
  const b = s.charCodeAt(i + 1) - 48;
  const c = s.charCodeAt(i + 2) - 48;
  if (a < 0 || a > 9 || b < 0 || b > 9 || c < 0 || c > 9) return -1;
  return a * 100 + b * 10 + c;
}

function parseFormat2Prefix(
  line: string,
): { month: number; day: number; hour: number; minute: number; second: number; ms: number; rest: string } | null {
  // Expected: "MM-DD HH:MM:SS.mmm ..." (minimum 18 chars)
  if (line.length < 18) return null;
  if (
    line.charCodeAt(2) !== 45 || // '-'
    line.charCodeAt(5) !== 32 || // ' '
    line.charCodeAt(8) !== 58 || // ':'
    line.charCodeAt(11) !== 58 || // ':'
    line.charCodeAt(14) !== 46 // '.'
  ) {
    return null;
  }
  const month = parse2Digits(line, 0);
  const day = parse2Digits(line, 3);
  const hour = parse2Digits(line, 6);
  const minute = parse2Digits(line, 9);
  const second = parse2Digits(line, 12);
  const ms = parse3Digits(line, 15);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || minute < 0 || second < 0 || ms < 0) {
    return null;
  }
  if (line.length > 18 && line.charCodeAt(18) !== 32) {
    return null;
  }
  let restStart = 18;
  while (restStart < line.length && line.charCodeAt(restStart) === 32) {
    restStart++;
  }
  return { month, day, hour, minute, second, ms, rest: line.slice(restStart) };
}

function parseTimeAnchor(text: string): { year: number; month: number; ms: number } | null {
  const m = text.match(TIME_ANCHOR_RE);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  return { year, month, ms: Date.UTC(year, month - 1, day, hour, minute, second, 0) };
}

function parseUidValue(value: string): { uid: string; name: string } {
  const colonIdx = value.indexOf(':');
  if (colonIdx === -1) {
    return { uid: '', name: stripQuotes(value) };
  }
  return {
    uid: value.slice(0, colonIdx),
    name: stripQuotes(value.slice(colonIdx + 1)),
  };
}

function stripQuotes(s: string): string {
  if (s.length >= 2 && s.charCodeAt(0) === 34 && s.charCodeAt(s.length - 1) === 34) {
    return s.slice(1, -1).replace(/\\"/g, '"');
  }
  return s;
}

function extractPackageName(rawName: string): string | null {
  let base = rawName.split('/')[0] ?? '';
  if (base.includes('@')) {
    const parts = base.split('@').filter(Boolean);
    base = parts[parts.length - 1] ?? '';
  }
  const colonIdx = base.indexOf(':');
  if (colonIdx !== -1) {
    base = base.slice(0, colonIdx);
  }
  base = base.trim();
  return PACKAGE_NAME_RE.test(base) ? base : null;
}

function parsePowerComponents(text: string, target: UidPowerComponents): number {
  let total = 0;
  COMPONENT_KV_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = COMPONENT_KV_RE.exec(text)) !== null) {
    const rawKey = match[1];
    // Skip state-qualified sub-keys (e.g. mobile_radio:bg, cpu:cached) to avoid double-counting.
    if (rawKey.includes(':')) continue;
    const value = Number(match[2]);
    if (!Number.isFinite(value)) continue;
    total += value;
    const key = rawKey.toLowerCase();
    switch (key) {
      case 'screen':
        target.screen = value;
        break;
      case 'cpu':
        target.cpu = value;
        break;
      case 'mobile_radio':
        target.mobile_radio = value;
        break;
      case 'wifi':
        target.wifi = value;
        break;
      case 'wakelock':
        target.wakelock = value;
        if (match[3]) {
          target.wakelockDurationMs = parseDurationMs(match[3]);
        }
        break;
      case 'camera':
        target.camera = value;
        break;
      case 'audio':
        target.audio = value;
        break;
      case 'video':
        target.video = value;
        break;
      case 'gpu':
        target.gpu = value;
        break;
      case 'gnss':
        target.gnss = value;
        break;
      case 'sensors':
        target.sensors = value;
        break;
    }
  }
  return total;
}

function parseWakeLockBody(body: string): {
  name: string;
  durationMs: number;
  count: number;
  maxMs?: number;
  actualMs?: number;
  runningForMs?: number;
} | null {
  const match = body.match(WAKELOCK_BODY_RE);
  let name: string;
  let durationMs = 0;
  let tail: string;

  if (match) {
    name = match[1].trim();
    durationMs = parseDurationMs(match[2]);
    tail = match[3] ?? '';
  } else {
    const fallback = body.match(/^(.+?):\s*(.*)$/);
    if (!fallback) return null;
    name = fallback[1].trim();
    tail = fallback[2] ?? '';
  }

  const countMatch = tail.match(/\((\d+)\s*times?\)/i);
  const count = countMatch ? Number(countMatch[1]) : 0;
  const result: {
    name: string;
    durationMs: number;
    count: number;
    maxMs?: number;
    actualMs?: number;
    runningForMs?: number;
  } = { name, durationMs, count };

  const maxMatch = tail.match(/\bmax=(\d+)/i);
  if (maxMatch) result.maxMs = Number(maxMatch[1]);
  const actualMatch = tail.match(/\bactual=(\d+)/i);
  if (actualMatch) result.actualMs = Number(actualMatch[1]);
  const runningMatch = tail.match(/\(running for\s*([^)]+)\)/i);
  if (runningMatch) {
    result.runningForMs = parseDurationMs(runningMatch[1]);
  }
  return result;
}

function parseRealtimeUptime(rest: string): { realtimeMs: number; uptimeMs: number } {
  const rtMatch = rest.match(/([^,(]+?)\s*(?:\([^)]*\))?\s*realtime/i);
  const utMatch = rest.match(/,\s*([^,(]+?)\s*(?:\([^)]*\))?\s*uptime/i);
  return {
    realtimeMs: rtMatch ? parseDurationMs(rtMatch[1]) : 0,
    uptimeMs: utMatch ? parseDurationMs(utMatch[1]) : 0,
  };
}

/** Parses a `dumpsys batterystats` text dump in a single streaming pass. */
export function parseBatteryStats(
  raw: string,
  onProgress?: (pct: number) => void,
): BatteryStatsData {
  let text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  if (text.indexOf('\n') === -1 && text.indexOf('\r') !== -1) {
    text = text.replace(/\r/g, '\n');
  }
  const len = text.length;

  const intervals = emptyIntervals();
  const topAppIntervals: LabeledInterval[] = [];
  const samples: BatterySample[] = [];
  const events: HistoryEvent[] = [];
  const traceLines: Array<{ ts: number; level: number; text: string }> = [];
  const dailyIdle: DailyIdleRow[] = [];
  const summary = emptySummary();
  const uidMap = new Map<string, UidPowerRow>();
  const kernelWakeLocks: WakeLockRow[] = [];
  const partialWakeLocks: WakeLockRow[] = [];
  const wakeupReasons: WakeLockRow[] = [];
  const scrapedUidPackages: Record<string, string[]> = {};

  const getOrCreateUid = (uid: string): UidPowerRow => {
    let row = uidMap.get(uid);
    if (!row) {
      row = {
        uid,
        totalMah: 0,
        screenOffMah: 0,
        components: emptyComponents(),
        screenOffComponents: emptyComponents(),
        mobileRxBytes: 0,
        mobileTxBytes: 0,
        mobileRxPackets: 0,
        mobileTxPackets: 0,
        wifiRxBytes: 0,
        wifiTxBytes: 0,
        wakeLocks: [],
        jobs: [],
      };
      uidMap.set(uid, row);
    }
    return row;
  };

  type TopSection = 'none' | 'history' | 'daily' | 'stats';
  type StatsSub =
    | 'summary'
    | 'cellular'
    | 'wifi'
    | 'power'
    | 'kernel_wl'
    | 'partial_wl'
    | 'wakeup_reasons'
    | 'uid_details';

  let section: TopSection = 'none';
  let statsSub: StatsSub = 'summary';
  let historyFormat: 1 | 2 = 2;

  let currentYear = new Date().getUTCFullYear();
  let lastMonth = 0;
  let lastTs = -1;
  let startTs = -1;
  let endTs = -1;
  let format1AnchorMs: number | null = null;
  let searchedStartClock = false;

  const openState: Record<StateKey, number | null> = {
    screen: null,
    running: null,
    doze: null,
    power_save: null,
    mobile_radio: null,
    cellular_high_tx_power: null,
    wifi_connected: null,
    wifi_scan: null,
    audio: null,
    sensor: null,
    plugged: null,
  };

  let currentTopApp: string | null = null;
  let openTopInterval: { start: number; label: string } | null = null;

  let curLevel = -1;
  let curChargeMah: number | undefined;
  let curVoltMv: number | undefined;
  let curTempC: number | undefined;
  let curPlugged = false;
  let lastSampleTs = -1;
  let lastPushedTs = -1;
  let lastPushedLevel = -1;
  let lastPushedCharge: number | undefined;
  let lastPushedPlugged = false;

  let currentDaily: { from: string; to: string } | null = null;
  let inGlobalPower = false;
  let inGlobalScreenOff = false;
  let currentPowerUid: UidPowerRow | null = null;
  let currentDetailUid: UidPowerRow | null = null;

  const recordTimestamp = (ts: number): void => {
    lastTs = ts;
    if (startTs === -1 || ts < startTs) startTs = ts;
    if (endTs === -1 || ts > endTs) endTs = ts;
  };

  const closeTopInterval = (ts: number): void => {
    if (openTopInterval !== null) {
      if (ts > openTopInterval.start) {
        topAppIntervals.push({
          start: openTopInterval.start,
          end: ts,
          label: openTopInterval.label,
        });
      }
      openTopInterval = null;
    }
  };

  const setState = (key: StateKey, on: boolean, ts: number): void => {
    if (on) {
      if (openState[key] === null) {
        openState[key] = ts;
        if (key === 'screen' && currentTopApp !== null && openTopInterval === null) {
          openTopInterval = { start: ts, label: currentTopApp };
        }
      }
    } else if (openState[key] !== null) {
      const start = openState[key]!;
      if (ts > start) {
        intervals[key].push({ start, end: ts });
      }
      openState[key] = null;
      if (key === 'screen') {
        closeTopInterval(ts);
      }
    }
  };

  const pushSample = (ts: number): void => {
    if (curLevel < 0) return;
    const sample: BatterySample = { ts, level: curLevel, plugged: curPlugged };
    if (curChargeMah !== undefined) sample.chargeMah = curChargeMah;
    if (curVoltMv !== undefined) sample.voltMv = curVoltMv;
    if (curTempC !== undefined) sample.tempC = curTempC;
    samples.push(sample);
    lastPushedTs = ts;
    lastPushedLevel = curLevel;
    lastPushedCharge = curChargeMah;
    lastPushedPlugged = curPlugged;
  };

  const processHistoryTokens = (ts: number, tokenStr: string): void => {
    const tlen = tokenStr.length;
    let i = 0;
    while (i < tlen) {
      while (i < tlen && tokenStr.charCodeAt(i) === 32) i++;
      if (i >= tlen) break;
      const start = i;
      let inQuotes = false;
      while (i < tlen) {
        const ch = tokenStr.charCodeAt(i);
        if (ch === 34 && (i === start || tokenStr.charCodeAt(i - 1) !== 92)) {
          inQuotes = !inQuotes;
        } else if (ch === 32 && !inQuotes) {
          break;
        }
        i++;
      }
      const tok = tokenStr.slice(start, i);
      if (!tok) continue;

      const eqIdx = tok.indexOf('=');
      if (eqIdx === -1) {
        // Bare boolean flags (note: bare +wake_lock / -wake_lock must not emit events).
        switch (tok) {
          case '+screen':
            setState('screen', true, ts);
            break;
          case '-screen':
            setState('screen', false, ts);
            break;
          case '+running':
            setState('running', true, ts);
            break;
          case '-running':
            setState('running', false, ts);
            break;
          case '+power_save':
            setState('power_save', true, ts);
            break;
          case '-power_save':
            setState('power_save', false, ts);
            break;
          case '+mobile_radio':
            setState('mobile_radio', true, ts);
            break;
          case '-mobile_radio':
            setState('mobile_radio', false, ts);
            break;
          case '+cellular_high_tx_power':
            setState('cellular_high_tx_power', true, ts);
            break;
          case '-cellular_high_tx_power':
            setState('cellular_high_tx_power', false, ts);
            break;
          case '-wifi':
            setState('wifi_connected', false, ts);
            break;
          case '+wifi_scan':
            setState('wifi_scan', true, ts);
            break;
          case '-wifi_scan':
            setState('wifi_scan', false, ts);
            break;
          case '+audio':
            setState('audio', true, ts);
            break;
          case '-audio':
            setState('audio', false, ts);
            break;
          case '+sensor':
            setState('sensor', true, ts);
            break;
          case '-sensor':
            setState('sensor', false, ts);
            break;
          case '+plugged':
            curPlugged = true;
            setState('plugged', true, ts);
            break;
          case '-plugged':
            curPlugged = false;
            setState('plugged', false, ts);
            break;
        }
        continue;
      }

      const key = tok.slice(0, eqIdx);
      const val = tok.slice(eqIdx + 1);
      switch (key) {
        case 'charge': {
          const n = Number(val);
          if (Number.isFinite(n)) curChargeMah = n;
          break;
        }
        case 'volt': {
          const n = Number(val);
          if (Number.isFinite(n)) curVoltMv = n;
          break;
        }
        case 'temp': {
          const n = Number(val);
          if (Number.isFinite(n)) curTempC = n / 10;
          break;
        }
        case 'plug': {
          const plugged = val !== 'none' && val !== '';
          curPlugged = plugged;
          setState('plugged', plugged, ts);
          break;
        }
        case 'device_idle':
          setState('doze', val === 'full', ts);
          break;
        case 'wifi_suppl':
          setState('wifi_connected', val === 'completed', ts);
          break;
        case '+wake_lock': {
          const { uid, name } = parseUidValue(val);
          events.push({ ts, kind: 'wake_lock', uid, name });
          break;
        }
        case 'wake_reason': {
          const { uid, name } = parseUidValue(val);
          events.push({ ts, kind: 'wake_reason', uid, name });
          break;
        }
        case '+job': {
          const { uid, name } = parseUidValue(val);
          events.push({ ts, kind: 'job', uid, name });
          const pkg = extractPackageName(name);
          if (uid && pkg) addUnique(scrapedUidPackages, uid, pkg);
          break;
        }
        case '+fg': {
          const { uid, name } = parseUidValue(val);
          events.push({ ts, kind: 'fg', uid, name });
          const pkg = extractPackageName(name);
          if (uid && pkg) addUnique(scrapedUidPackages, uid, pkg);
          break;
        }
        case '+tmpwhitelist': {
          const { uid, name } = parseUidValue(val);
          events.push({ ts, kind: 'tmpwhitelist', uid, name });
          break;
        }
        case 'screenwake': {
          const { uid, name } = parseUidValue(val);
          events.push({ ts, kind: 'screenwake', uid, name });
          break;
        }
        case '+top': {
          const { uid, name } = parseUidValue(val);
          const pkg = extractPackageName(name) ?? name;
          if (uid && pkg) addUnique(scrapedUidPackages, uid, pkg);
          if (pkg) {
            currentTopApp = pkg;
            if (openState.screen !== null) {
              if (openTopInterval !== null && openTopInterval.label !== pkg) {
                closeTopInterval(ts);
              }
              if (openTopInterval === null) {
                openTopInterval = { start: ts, label: pkg };
              }
            }
          }
          break;
        }
        case '-top': {
          const { name } = parseUidValue(val);
          const pkg = extractPackageName(name) ?? name;
          if (openTopInterval !== null && (!pkg || openTopInterval.label === pkg)) {
            closeTopInterval(ts);
          }
          if (!pkg || currentTopApp === pkg) {
            currentTopApp = null;
          }
          break;
        }
      }
    }
  };

  const handleHistoryLine = (trimmed: string): void => {
    if (historyFormat === 2) {
      const f2 = parseFormat2Prefix(trimmed);
      if (f2) {
        if (f2.rest.startsWith('TIME:') || f2.rest.startsWith('RESET:TIME:')) {
          const anchor = parseTimeAnchor(f2.rest);
          if (anchor) {
            currentYear = anchor.year;
            lastMonth = anchor.month;
            format1AnchorMs = anchor.ms;
            recordTimestamp(anchor.ms + f2.ms);
          }
          return;
        }

        // Handle monotonic Dec 31 -> Jan 1 rollover and large backward jumps.
        if (lastMonth === 12 && f2.month === 1) {
          currentYear++;
        }
        let ts = Date.UTC(currentYear, f2.month - 1, f2.day, f2.hour, f2.minute, f2.second, f2.ms);
        if (lastTs !== -1 && ts < lastTs - HALF_YEAR_MS) {
          currentYear++;
          ts = Date.UTC(currentYear, f2.month - 1, f2.day, f2.hour, f2.minute, f2.second, f2.ms);
        }
        lastMonth = f2.month;
        recordTimestamp(ts);

        const rest = f2.rest;
        if (
          rest.length >= 3 &&
          isDigit(rest.charCodeAt(0)) &&
          isDigit(rest.charCodeAt(1)) &&
          isDigit(rest.charCodeAt(2)) &&
          (rest.length === 3 || rest.charCodeAt(3) === 32)
        ) {
          curLevel = parse3Digits(rest, 0);
          lastSampleTs = ts;
          let tokStart = 3;
          while (tokStart < rest.length && rest.charCodeAt(tokStart) === 32) tokStart++;
          if (tokStart < rest.length) {
            const tokenStr = rest.slice(tokStart);
            processHistoryTokens(ts, tokenStr);
            traceLines.push({ ts, level: curLevel, text: tokenStr });
          }
          if (
            lastPushedTs === -1 ||
            curLevel !== lastPushedLevel ||
            curChargeMah !== lastPushedCharge ||
            curPlugged !== lastPushedPlugged
          ) {
            pushSample(ts);
          }
        }
        return;
      }
    }

    // Format 1 fallback (also allows RESET:TIME / +offset lines if header format differed).
    const f1 = trimmed.match(FORMAT1_LINE_RE);
    if (!f1) return;
    const offsetMs = f1[1] === '0' ? 0 : parseDurationMs(f1[1]);
    const rest = f1[2];

    if (rest.startsWith('TIME:') || rest.startsWith('RESET:TIME:')) {
      const anchor = parseTimeAnchor(rest);
      if (anchor) {
        currentYear = anchor.year;
        lastMonth = anchor.month;
        format1AnchorMs = anchor.ms - offsetMs;
        recordTimestamp(anchor.ms);
      }
      return;
    }

    // Anchor unanchored Format-1 offsets at 0 so formatTs renders +HH:MM:SS elapsed times.
    const baseMs = format1AnchorMs ?? 0;
    const ts = baseMs + offsetMs;
    recordTimestamp(ts);

    if (
      rest.length >= 3 &&
      isDigit(rest.charCodeAt(0)) &&
      isDigit(rest.charCodeAt(1)) &&
      isDigit(rest.charCodeAt(2)) &&
      (rest.length === 3 || rest.charCodeAt(3) === 32)
    ) {
      curLevel = parse3Digits(rest, 0);
      lastSampleTs = ts;
      let tokStart = 3;
      while (tokStart < rest.length && rest.charCodeAt(tokStart) === 32) tokStart++;
      if (tokStart < rest.length) {
        const tokenStr = rest.slice(tokStart);
        processHistoryTokens(ts, tokenStr);
        traceLines.push({ ts, level: curLevel, text: tokenStr });
      }
      if (
        lastPushedTs === -1 ||
        curLevel !== lastPushedLevel ||
        curChargeMah !== lastPushedCharge ||
        curPlugged !== lastPushedPlugged
      ) {
        pushSample(ts);
      }
    }
  };

  let pos = 0;
  let lineCount = 0;

  while (pos < len) {
    let nl = text.indexOf('\n', pos);
    if (nl === -1) nl = len;
    let lineEnd = nl;
    if (lineEnd > pos && text.charCodeAt(lineEnd - 1) === 13) {
      lineEnd--;
    }
    const line = text.slice(pos, lineEnd);
    pos = nl + 1;
    lineCount++;

    if (onProgress && lineCount % PROGRESS_LINE_INTERVAL === 0) {
      onProgress(Math.min(99, Math.round((pos / len) * 100)));
    }

    if (line.length === 0) continue;
    const isIndented = line.charCodeAt(0) === 32 || line.charCodeAt(0) === 9;
    const trimmed = isIndented ? line.trim() : line.trimEnd();
    if (!trimmed) continue;

    // Top-level section headers (indent 0).
    if (!isIndented) {
      if (trimmed.startsWith('Battery History')) {
        const fmtMatch = trimmed.match(/\[Format:\s*(\d+)\]/);
        historyFormat = fmtMatch && fmtMatch[1] === '1' ? 1 : 2;
        section = 'history';
        if (!searchedStartClock) {
          const lookahead = text.slice(pos, pos + 4096);
          const anchor = parseTimeAnchor(lookahead);
          if (anchor) {
            currentYear = anchor.year;
            lastMonth = anchor.month;
            format1AnchorMs = anchor.ms;
          } else {
            const scIdx = text.indexOf('Start clock time:');
            if (scIdx !== -1) {
              const scMatch = text.slice(scIdx, scIdx + 64).match(START_CLOCK_RE);
              if (scMatch) {
                currentYear = Number(scMatch[1]);
              }
            }
          }
          searchedStartClock = true;
        }
        continue;
      }
      if (trimmed === 'Daily stats:') {
        section = 'daily';
        currentDaily = null;
        continue;
      }
      if (trimmed === 'Statistics since last charge:') {
        section = 'stats';
        statsSub = 'summary';
        inGlobalPower = false;
        inGlobalScreenOff = false;
        currentPowerUid = null;
        currentDetailUid = null;
        continue;
      }
      section = 'none';
      continue;
    }

    if (section === 'history') {
      handleHistoryLine(trimmed);
      continue;
    }

    if (section === 'daily') {
      const fromMatch = trimmed.match(/^Daily from\s+(\S+)\s+to\s+(\S+):/);
      if (fromMatch) {
        currentDaily = { from: fromMatch[1], to: fromMatch[2] };
        continue;
      }
      if (currentDaily && trimmed.startsWith('Discharge screen off device idle time:')) {
        const idleMatch = trimmed.match(
          /^Discharge screen off device idle time:\s*(.+?)(?:\s*\(from\s+(\d+)\s+steps?\))?\s*$/,
        );
        if (idleMatch) {
          const idleDurationMs = parseDurationMs(idleMatch[1]);
          const idlePctPerHour = idleDurationMs > 0 ? 100 / (idleDurationMs / 3_600_000) : 0;
          const row: DailyIdleRow = {
            from: currentDaily.from,
            to: currentDaily.to,
            idleDurationMs,
            idlePctPerHour,
          };
          if (idleMatch[2]) row.steps = Number(idleMatch[2]);
          dailyIdle.push(row);
        }
      }
      continue;
    }

    if (section === 'stats') {
      // Subsection transitions.
      if (trimmed === 'Cellular Statistics:') {
        statsSub = 'cellular';
        continue;
      }
      if (trimmed === 'Wifi Statistics:') {
        statsSub = 'wifi';
        continue;
      }
      if (trimmed === 'Estimated power use (mAh):') {
        statsSub = 'power';
        inGlobalPower = false;
        inGlobalScreenOff = false;
        currentPowerUid = null;
        continue;
      }
      if (trimmed === 'All kernel wake locks:') {
        statsSub = 'kernel_wl';
        inGlobalPower = false;
        inGlobalScreenOff = false;
        currentPowerUid = null;
        continue;
      }
      if (trimmed === 'All partial wake locks:') {
        statsSub = 'partial_wl';
        continue;
      }
      if (trimmed === 'All wakeup reasons:') {
        statsSub = 'wakeup_reasons';
        continue;
      }
      const uidDetailMatch = line.match(UID_DETAIL_HEADER_RE);
      if (uidDetailMatch) {
        statsSub = 'uid_details';
        currentDetailUid = getOrCreateUid(uidDetailMatch[1]);
        continue;
      }

      if (statsSub === 'summary') {
        let m: RegExpMatchArray | null;
        if ((m = trimmed.match(/^Start clock time:\s*(\S+)/))) {
          summary.startClockTime = m[1];
        } else if ((m = trimmed.match(/^Estimated battery capacity:\s*([\d.]+)\s*mAh/i))) {
          summary.estimatedCapacityMah = Number(m[1]);
        } else if ((m = trimmed.match(/^Last learned battery capacity:\s*([\d.]+)\s*mAh/i))) {
          summary.learnedCapacityMah = Number(m[1]);
        } else if ((m = trimmed.match(/^Time on battery:\s*(.+)$/))) {
          const parsed = parseRealtimeUptime(m[1]);
          summary.timeOnBatteryMs = parsed.realtimeMs;
          summary.timeOnBatteryUptimeMs = parsed.uptimeMs;
        } else if ((m = trimmed.match(/^Time on battery screen off:\s*(.+)$/))) {
          const parsed = parseRealtimeUptime(m[1]);
          summary.screenOffMs = parsed.realtimeMs;
          summary.screenOffUptimeMs = parsed.uptimeMs;
        } else if ((m = trimmed.match(/^Screen on:\s*([^,(]+)/))) {
          summary.screenOnMs = parseDurationMs(m[1]);
        } else if ((m = trimmed.match(/^Discharge:\s*([\d.]+)\s*mAh/i))) {
          summary.dischargeMah = Number(m[1]);
        } else if ((m = trimmed.match(/^Screen off discharge:\s*([\d.]+)\s*mAh/i))) {
          summary.screenOffDischargeMah = Number(m[1]);
        } else if ((m = trimmed.match(/^Screen on discharge:\s*([\d.]+)\s*mAh/i))) {
          summary.screenOnDischargeMah = Number(m[1]);
        } else if ((m = trimmed.match(/^Device deep doze discharge:\s*([\d.]+)\s*mAh/i))) {
          summary.deepDozeDischargeMah = Number(m[1]);
        } else if ((m = trimmed.match(/^Total partial wakelock time:\s*(.+)$/))) {
          summary.totalPartialWakelockMs = parseDurationMs(m[1]);
        }
        continue;
      }

      if (statsSub === 'cellular') {
        let m: RegExpMatchArray | null;
        if ((m = trimmed.match(/^Cellular kernel active time:\s*([^,(]+)/))) {
          summary.cellularActiveMs = parseDurationMs(m[1]);
        } else if ((m = trimmed.match(/^Cellular Battery drain:\s*([\d.]+)\s*mAh/i))) {
          summary.cellularDrainMah = Number(m[1]);
        } else if ((m = trimmed.match(/^Cellular data received:\s*(\S+)/))) {
          summary.cellularRxBytes = parseBytes(m[1]);
        } else if ((m = trimmed.match(/^Cellular data sent:\s*(\S+)/))) {
          summary.cellularTxBytes = parseBytes(m[1]);
        } else if ((m = trimmed.match(/^oos\s+([^(]+)\(([\d.]+)%\)/i))) {
          summary.cellularOosMs = parseDurationMs(m[1]);
          summary.cellularOosPct = Number(m[2]);
        }
        continue;
      }

      if (statsSub === 'wifi') {
        let m: RegExpMatchArray | null;
        if ((m = trimmed.match(/^WiFi Scan time:\s*([^,(]+)/i))) {
          summary.wifiScanMs = parseDurationMs(m[1]);
        } else if ((m = trimmed.match(/^WiFi Idle time:\s*([^,(]+)/i))) {
          summary.wifiIdleMs = parseDurationMs(m[1]);
        } else if ((m = trimmed.match(/^WiFi Battery drain:\s*([\d.]+)\s*mAh/i))) {
          summary.wifiDrainMah = Number(m[1]);
        } else if ((m = trimmed.match(/^disconn\s+[^(]+\(([\d.]+)%\)/i))) {
          summary.wifiDisconnPct = Number(m[1]);
        }
        continue;
      }

      if (statsSub === 'power') {
        if (trimmed === 'Global') {
          inGlobalPower = true;
          inGlobalScreenOff = false;
          currentPowerUid = null;
          continue;
        }
        const uidMatch = trimmed.match(/^UID\s+(\S+):\s*([\d.]+)(.*)$/);
        if (uidMatch) {
          inGlobalPower = false;
          inGlobalScreenOff = false;
          const row = getOrCreateUid(uidMatch[1]);
          row.totalMah = Number(uidMatch[2]);
          const tail = uidMatch[3] ?? '';
          const fg = tail.match(/\bfg:\s*([\d.]+)(?:\s*\(([^)]+)\))?/);
          if (fg) {
            row.fgMah = Number(fg[1]);
            if (fg[2]) row.fgDurationMs = parseDurationMs(fg[2]);
          }
          const bg = tail.match(/\bbg:\s*([\d.]+)(?:\s*\(([^)]+)\))?/);
          if (bg) {
            row.bgMah = Number(bg[1]);
            if (bg[2]) row.bgDurationMs = parseDurationMs(bg[2]);
          }
          const cached = tail.match(/\bcached:\s*([\d.]+)(?:\s*\(([^)]+)\))?/);
          if (cached) {
            row.cachedMah = Number(cached[1]);
            if (cached[2]) row.cachedDurationMs = parseDurationMs(cached[2]);
          }
          currentPowerUid = row;
          continue;
        }
        if (inGlobalPower) {
          if (trimmed === '(on battery, screen off/doze)') {
            inGlobalScreenOff = true;
          } else if (trimmed.startsWith('(')) {
            inGlobalScreenOff = false;
          } else if (inGlobalScreenOff) {
            let m: RegExpMatchArray | null;
            if ((m = trimmed.match(/^cpu:\s*([\d.]+)/))) {
              summary.globalScreenOffCpuMah = Number(m[1]);
            } else if ((m = trimmed.match(/^mobile_radio:\s*([\d.]+)/))) {
              summary.globalScreenOffMobileRadioMah = Number(m[1]);
            } else if ((m = trimmed.match(/^wifi:\s*([\d.]+)/))) {
              summary.globalScreenOffWifiMah = Number(m[1]);
            } else if ((m = trimmed.match(/^wakelock:\s*([\d.]+)/))) {
              summary.globalScreenOffWakelockMah = Number(m[1]);
            }
          }
          continue;
        }
        if (currentPowerUid) {
          if (trimmed.startsWith('(on battery, screen off/doze)')) {
            const body = trimmed.slice('(on battery, screen off/doze)'.length);
            currentPowerUid.screenOffMah = parsePowerComponents(
              body,
              currentPowerUid.screenOffComponents,
            );
          } else if (!trimmed.startsWith('(') && trimmed.includes('=')) {
            parsePowerComponents(trimmed, currentPowerUid.components);
          }
        }
        continue;
      }

      if (statsSub === 'kernel_wl' && trimmed.startsWith('Kernel Wake lock ')) {
        const parsed = parseWakeLockBody(trimmed.slice('Kernel Wake lock '.length));
        if (parsed) {
          kernelWakeLocks.push({
            name: parsed.name,
            durationMs: parsed.durationMs,
            count: parsed.count,
          });
        }
        continue;
      }

      if (statsSub === 'partial_wl' && trimmed.startsWith('Wake lock ')) {
        const body = trimmed.slice('Wake lock '.length);
        const uidEnd = body.indexOf(' ');
        if (uidEnd !== -1) {
          const uid = body.slice(0, uidEnd);
          const parsed = parseWakeLockBody(body.slice(uidEnd + 1));
          if (parsed) {
            const row: WakeLockRow = {
              uid,
              name: parsed.name,
              durationMs: parsed.durationMs,
              count: parsed.count,
            };
            if (parsed.maxMs !== undefined) row.maxMs = parsed.maxMs;
            if (parsed.actualMs !== undefined) row.actualMs = parsed.actualMs;
            if (parsed.runningForMs !== undefined) row.runningForMs = parsed.runningForMs;
            partialWakeLocks.push(row);
          }
        }
        continue;
      }

      if (statsSub === 'wakeup_reasons' && trimmed.startsWith('Wakeup reason ')) {
        const parsed = parseWakeLockBody(trimmed.slice('Wakeup reason '.length));
        if (parsed) {
          wakeupReasons.push({
            name: parsed.name,
            durationMs: parsed.durationMs,
            count: parsed.count,
          });
        }
        continue;
      }

      if (statsSub === 'uid_details' && currentDetailUid) {
        let m: RegExpMatchArray | null;
        if (
          (m = trimmed.match(
            /^Mobile network:\s*(\S+)\s+received,\s*(\S+)\s+sent(?:\s*\(packets\s+(\d+)\s+received,\s*(\d+)\s+sent\))?/i,
          ))
        ) {
          currentDetailUid.mobileRxBytes = parseBytes(m[1]);
          currentDetailUid.mobileTxBytes = parseBytes(m[2]);
          if (m[3]) currentDetailUid.mobileRxPackets = Number(m[3]);
          if (m[4]) currentDetailUid.mobileTxPackets = Number(m[4]);
        } else if ((m = trimmed.match(/^Wi-Fi network:\s*(\S+)\s+received,\s*(\S+)\s+sent/i))) {
          currentDetailUid.wifiRxBytes = parseBytes(m[1]);
          currentDetailUid.wifiTxBytes = parseBytes(m[2]);
        } else if (trimmed.startsWith('Wake lock ')) {
          const parsed = parseWakeLockBody(trimmed.slice('Wake lock '.length));
          if (parsed) {
            const row: WakeLockRow = {
              uid: currentDetailUid.uid,
              name: parsed.name,
              durationMs: parsed.durationMs,
              count: parsed.count,
            };
            if (parsed.maxMs !== undefined) row.maxMs = parsed.maxMs;
            if (parsed.actualMs !== undefined) row.actualMs = parsed.actualMs;
            if (parsed.runningForMs !== undefined) row.runningForMs = parsed.runningForMs;
            currentDetailUid.wakeLocks.push(row);
          }
        } else if (trimmed.startsWith('Job ')) {
          const parsed = parseWakeLockBody(trimmed.slice('Job '.length));
          if (parsed) {
            currentDetailUid.jobs.push({
              name: parsed.name,
              durationMs: parsed.durationMs,
              count: parsed.count,
            });
          }
        }
      }
    }
  }

  // Ensure the final battery sample and all open intervals close cleanly at endTs.
  if (lastSampleTs !== -1 && lastSampleTs !== lastPushedTs) {
    pushSample(lastSampleTs);
  }
  const finalTs = endTs === -1 ? 0 : endTs;
  for (const key of STATE_KEYS) {
    const start = openState[key];
    if (start !== null && finalTs > start) {
      intervals[key].push({ start, end: finalTs });
    }
  }
  closeTopInterval(finalTs);

  onProgress?.(100);

  return {
    history: {
      startTs: startTs === -1 ? 0 : startTs,
      endTs: finalTs,
      samples,
      intervals,
      topAppIntervals,
      events,
      traceLines,
    },
    dailyIdle,
    summary,
    uids: Array.from(uidMap.values()),
    kernelWakeLocks,
    partialWakeLocks,
    wakeupReasons,
    scrapedUidPackages,
  };
}
