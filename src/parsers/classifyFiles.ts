import type { DumpKind } from '../types/battery';
import { normalizeText } from './textUtils';

const DEVICE_CONFIG_KEYS = [
  'build_fingerprint=',
  'operator_alpha=',
  'network_type=',
  'multisim_config=',
  'preferred_network_mode=',
  'wifi_scan_always_enabled=',
  'ble_scan_always_enabled=',
  'mobile_data_always_on=',
  'private_dns_mode=',
  'doze_always_on=',
  'doze_pulse_on_pick_up=',
  'doze_tap_gesture=',
  'adaptive_connectivity_enabled=',
];

/** Classifies an uploaded ADB dump by content header sniffing, falling back to filename. */
export function classifyFile(filename: string, headText: string): DumpKind {
  const head = normalizeText(headText);

  if (
    head.includes('Battery History [Format:') ||
    head.includes('Statistics since last charge:') ||
    head.includes('Discharge step durations:') ||
    (head.includes('Daily stats:') && head.includes('Daily from ')) ||
    (head.includes('Estimated power use (mAh):') && head.includes('Time on battery:'))
  ) {
    return 'batterystats';
  }

  if (
    head.includes('com.google.android.gms/.gcm.GcmService') ||
    head.includes('FastSlowHeartbeatAlgorithm') ||
    head.includes('24-Hour Hourly Activity & Anomaly Summary') ||
    head.includes('Received Server HB')
  ) {
    return 'gcm';
  }

  if (
    head.includes('POWER MANAGER (dumpsys power)') ||
    head.includes('mWakefulness=') ||
    head.includes('PowerManagerService.WakeLocks:') ||
    (head.includes('Wake Locks: size=') && head.includes('Suspend Blockers:'))
  ) {
    return 'power';
  }

  if (
    head.includes('Current Battery Service state:') ||
    (head.includes('AC powered:') && head.includes('USB powered:')) ||
    (head.includes('Charge counter:') && head.includes('voltage:') && head.includes('level:'))
  ) {
    return 'battery';
  }

  if (
    head.includes('Whitelist user apps:') ||
    head.includes('Whitelist system apps:') ||
    head.includes('DEVICE IDLE CONTROLLER') ||
    (head.includes('Idling history:') && head.includes('deep-idle:')) ||
    (head.includes('Settings:') && head.includes('inactive_to='))
  ) {
    return 'deviceidle';
  }

  if (/^\s*package:\S+\s+uid:-?\d+/m.test(head)) {
    return 'packages';
  }

  if (
    head.includes('Sensor List:') ||
    /^0x[0-9a-fA-F]+\)\s+.+\|/m.test(head)
  ) {
    return 'sensors';
  }

  if (head.includes('build_fingerprint=')) {
    return 'device_config';
  }
  let configHits = 0;
  for (const key of DEVICE_CONFIG_KEYS) {
    if (head.includes(key)) {
      configHits++;
      if (configHits >= 2) return 'device_config';
    }
  }

  const base = filename.split(/[/\\]/).pop()?.toLowerCase() ?? '';
  if (base.startsWith('batterystats')) return 'batterystats';
  if (base.startsWith('packages')) return 'packages';
  if (base.startsWith('gcm')) return 'gcm';
  if (base.startsWith('deviceidle') || base.startsWith('device_idle')) return 'deviceidle';
  if (base.startsWith('power')) return 'power';
  if (base.startsWith('battery')) return 'battery';
  if (base.startsWith('device_config') || base.startsWith('deviceconfig')) return 'device_config';
  if (base.startsWith('sensors') || base.startsWith('sensorservice')) return 'sensors';

  return 'unknown';
}
