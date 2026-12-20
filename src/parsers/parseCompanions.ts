import type {
  BatteryServiceData,
  DeviceConfigData,
  DeviceIdleData,
  PowerData,
} from '../types/battery';
import { normalizeText } from './textUtils';

const BATTERY_HEALTH_MAP: Record<string, string> = {
  '2': 'Good',
  '3': 'Overheat',
  '4': 'Dead',
  '5': 'Over voltage',
  '6': 'Failure',
  '7': 'Cold',
};

const BATTERY_STATUS_MAP: Record<string, string> = {
  '2': 'Charging',
  '3': 'Discharging',
  '4': 'Not charging',
  '5': 'Full',
};

const NR_NETWORK_MODES = new Set([23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33]);

function addUnique(map: Record<string, string[]>, key: string, value: string): void {
  const list = map[key] ?? (map[key] = []);
  if (!list.includes(value)) {
    list.push(value);
  }
}

function leadingSpaces(line: string): number {
  const match = line.match(/^(\s*)/);
  return match ? match[1].length : 0;
}

function parseBoolFlag(value: string | undefined): boolean | undefined {
  if (value === undefined) return undefined;
  const lower = value.trim().toLowerCase();
  if (lower === '1' || lower === 'true') return true;
  if (lower === '0' || lower === 'false') return false;
  return undefined;
}

/** Parses `dumpsys package` output into a UID -> package names lookup map. */
export function parsePackages(raw: string): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  const lines = normalizeText(raw).split('\n');
  for (const line of lines) {
    const match = line.match(/\bpackage:(\S+)\s+uid:(-?\d+)/);
    if (!match) continue;
    const pkg = match[1];
    const uid = Number(match[2]);
    if (!Number.isInteger(uid)) continue;
    if (uid >= 10000) {
      addUnique(result, `u0a${uid - 10000}`, pkg);
    }
    addUnique(result, String(uid), pkg);
  }
  return result;
}

/** Parses `dumpsys battery` output into BatteryServiceData. */
export function parseBattery(raw: string): BatteryServiceData {
  const result: BatteryServiceData = {};
  const activePlugged: string[] = [];
  let sawPluggedLine = false;

  for (const line of normalizeText(raw).split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const pluggedMatch = trimmed.match(/^(AC|USB|Wireless|Dock)\s+powered:\s*(true|false)$/i);
    if (pluggedMatch) {
      sawPluggedLine = true;
      if (pluggedMatch[2].toLowerCase() === 'true') {
        const label =
          pluggedMatch[1].toUpperCase() === 'AC'
            ? 'AC'
            : pluggedMatch[1].toUpperCase() === 'USB'
              ? 'USB'
              : pluggedMatch[1][0].toUpperCase() + pluggedMatch[1].slice(1).toLowerCase();
        activePlugged.push(label);
      }
      continue;
    }

    const kvMatch = trimmed.match(/^([A-Za-z ]+):\s*(.+)$/);
    if (!kvMatch) continue;
    const key = kvMatch[1].trim().toLowerCase();
    const val = kvMatch[2].trim();

    if (key === 'level') {
      const n = Number.parseInt(val, 10);
      if (Number.isFinite(n)) result.level = n;
    } else if (key === 'charge counter') {
      const n = Number(val);
      if (Number.isFinite(n)) result.chargeCounterMah = Number((n / 1000).toFixed(3));
    } else if (key === 'voltage') {
      const n = Number(val);
      if (Number.isFinite(n)) result.voltageMv = n;
    } else if (key === 'temperature') {
      const n = Number(val);
      if (Number.isFinite(n)) result.tempC = Number((n / 10).toFixed(1));
    } else if (key === 'health') {
      result.health = BATTERY_HEALTH_MAP[val] ?? val;
    } else if (key === 'status') {
      result.status = BATTERY_STATUS_MAP[val] ?? val;
    }
  }

  if (activePlugged.length > 0) {
    result.plugged = activePlugged.join('+');
  } else if (sawPluggedLine) {
    result.plugged = 'None';
  }

  return result;
}

/** Parses `dumpsys power` output into wakefulness, active wake locks, and suspend blockers. */
export function parsePower(raw: string): PowerData {
  const result: PowerData = {
    wakeLocks: [],
    suspendBlockers: [],
  };

  let section: 'wakelocks' | 'blockers' | null = null;
  let sectionIndent = -1;

  for (const line of normalizeText(raw).split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      section = null;
      continue;
    }

    const indent = leadingSpaces(line);
    if (section !== null && indent <= sectionIndent) {
      section = null;
    }

    const wakefulnessMatch = trimmed.match(/^mWakefulness=(.+)$/);
    if (wakefulnessMatch) {
      result.wakefulness = wakefulnessMatch[1].trim();
      continue;
    }

    if (/^Wake Locks:\s*size=\d+/i.test(trimmed)) {
      section = 'wakelocks';
      sectionIndent = indent;
      continue;
    }

    if (/^Suspend Blockers:\s*size=\d+/i.test(trimmed)) {
      section = 'blockers';
      sectionIndent = indent;
      continue;
    }

    if (section === 'wakelocks') {
      result.wakeLocks.push(trimmed);
    } else if (section === 'blockers') {
      const blockerMatch = trimmed.match(/^(.+?):\s*ref\s+count=(\d+)/i);
      if (blockerMatch) {
        result.suspendBlockers.push({
          name: blockerMatch[1].trim(),
          refCount: Number(blockerMatch[2]),
        });
      }
    }
  }

  return result;
}

/** Parses `dumpsys deviceidle` output into timeout, user whitelist, and idling history. */
export function parseDeviceIdle(raw: string): DeviceIdleData {
  const result: DeviceIdleData = {
    userWhitelist: [],
    idlingHistory: [],
  };

  let section: 'userWhitelist' | 'idlingHistory' | null = null;
  let sectionIndent = -1;

  for (const line of normalizeText(raw).split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      section = null;
      continue;
    }

    const indent = leadingSpaces(line);
    if (section !== null && indent <= sectionIndent) {
      section = null;
    }

    const inactiveMatch = trimmed.match(/^inactive_to=(\S+)/);
    if (inactiveMatch) {
      result.inactiveTimeout = inactiveMatch[1];
      continue;
    }

    if (/^Whitelist user apps:/i.test(trimmed)) {
      section = 'userWhitelist';
      sectionIndent = indent;
      continue;
    }

    if (/^Idling history:/i.test(trimmed)) {
      section = 'idlingHistory';
      sectionIndent = indent;
      continue;
    }

    if (section === 'userWhitelist') {
      result.userWhitelist.push(trimmed);
    } else if (section === 'idlingHistory') {
      const histMatch = trimmed.match(/^([a-zA-Z0-9_-]+):\s*(\S+)(?:\s*\(([^)]*)\))?/);
      if (histMatch) {
        const entry: DeviceIdleData['idlingHistory'][number] = {
          state: histMatch[1],
          offset: histMatch[2],
        };
        if (histMatch[3] !== undefined && histMatch[3].trim() !== '') {
          entry.reason = histMatch[3].trim();
        }
        result.idlingHistory.push(entry);
      }
    }
  }

  return result;
}

/** Parses device_config.txt key=value lines into typed DeviceConfigData. */
export function parseDeviceConfig(raw: string): DeviceConfigData {
  const rawValues: Record<string, string> = {};

  for (const line of normalizeText(raw).split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx);
    if (!/^[a-zA-Z0-9_.-]+$/.test(key)) continue;
    rawValues[key] = trimmed.slice(eqIdx + 1).trim();
  }

  const preferredNetworkMode = rawValues['preferred_network_mode'];
  const has5gNr = preferredNetworkMode
    ? preferredNetworkMode
        .split(',')
        .map((s) => s.trim())
        .some((s) => /^\d+$/.test(s) && NR_NETWORK_MODES.has(Number(s)))
    : false;

  const multisimConfig = rawValues['multisim_config'];
  const operatorAlpha = rawValues['operator_alpha'];
  const networkType = rawValues['network_type'];

  const hasEmptyOperatorSlot =
    operatorAlpha !== undefined &&
    operatorAlpha.split(',').some((slot) => slot.trim() === '');
  const hasUnknownNetwork =
    networkType !== undefined && /\bunknown\b/i.test(networkType);
  const hasEmptyDsdsSlot =
    multisimConfig?.toLowerCase() === 'dsds' &&
    (hasEmptyOperatorSlot || hasUnknownNetwork);

  const result: DeviceConfigData = {
    has5gNr,
    hasEmptyDsdsSlot,
    rawValues,
  };

  if (rawValues['build_fingerprint'] !== undefined) {
    result.buildFingerprint = rawValues['build_fingerprint'];
  }
  if (operatorAlpha !== undefined) result.operatorAlpha = operatorAlpha;
  if (networkType !== undefined) result.networkType = networkType;
  if (multisimConfig !== undefined) result.multisimConfig = multisimConfig;
  if (preferredNetworkMode !== undefined) {
    result.preferredNetworkMode = preferredNetworkMode;
  }
  if (rawValues['private_dns_mode'] !== undefined) {
    result.privateDnsMode = rawValues['private_dns_mode'];
  }

  const boolMappings: Array<[string, keyof DeviceConfigData]> = [
    ['wifi_scan_always_enabled', 'wifiScanAlwaysEnabled'],
    ['ble_scan_always_enabled', 'bleScanAlwaysEnabled'],
    ['mobile_data_always_on', 'mobileDataAlwaysOn'],
    ['doze_always_on', 'dozeAlwaysOn'],
    ['doze_pulse_on_pick_up', 'dozePulseOnPickUp'],
    ['doze_tap_gesture', 'dozeTapGesture'],
    ['adaptive_connectivity_enabled', 'adaptiveConnectivityEnabled'],
  ];

  for (const [rawKey, field] of boolMappings) {
    const parsed = parseBoolFlag(rawValues[rawKey]);
    if (parsed !== undefined) {
      (result[field] as boolean) = parsed;
    }
  }

  return result;
}

/** Parses `dumpsys sensorservice` sensor list lines into a numeric sensor ID -> name map. */
export function parseSensors(raw: string): Record<number, string> {
  const result: Record<number, string> = {};
  for (const line of normalizeText(raw).split('\n')) {
    const match = line.match(/^\s*(0x[0-9a-fA-F]+)\)\s*([^|\n]+)/);
    if (!match) continue;
    const id = Number.parseInt(match[1], 16);
    const name = match[2].trim();
    if (Number.isFinite(id) && name) {
      result[id] = name;
    }
  }
  return result;
}
