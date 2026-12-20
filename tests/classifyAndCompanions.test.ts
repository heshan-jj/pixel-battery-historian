import { describe, expect, it } from 'vitest';
import {
  formatUid,
  normalizeText,
  parseBytes,
  parseDurationMs,
} from '../src/parsers/textUtils';
import { classifyFile } from '../src/parsers/classifyFiles';
import {
  parseBattery,
  parseDeviceConfig,
  parseDeviceIdle,
  parsePackages,
  parsePower,
  parseSensors,
} from '../src/parsers/parseCompanions';
import {
  SYNTHETIC_BATTERY,
  SYNTHETIC_BATTERYSTATS,
  SYNTHETIC_DEVICEIDLE,
  SYNTHETIC_DEVICE_CONFIG,
  SYNTHETIC_GCM,
  SYNTHETIC_PACKAGES,
  SYNTHETIC_POWER,
  SYNTHETIC_SENSORS,
} from './fixtures/syntheticDumps';

function withBomAndCrlf(text: string): string {
  return '\uFEFF' + text.replace(/\n/g, '\r\n');
}

describe('textUtils', () => {
  it('normalizeText strips leading BOM and normalizes CRLF/CR to LF', () => {
    const raw = '\uFEFFline1\r\nline2\rline3\n';
    expect(normalizeText(raw)).toBe('line1\nline2\nline3\n');
  });

  it('parseDurationMs parses compound and simple Android durations', () => {
    expect(parseDurationMs('2d 6h 21m 12s 400ms')).toBe(195672400);
    expect(parseDurationMs('18h 46m 20s 397ms')).toBe(67580397);
    expect(parseDurationMs('54002331ms')).toBe(54002331);
    expect(parseDurationMs('37m 1s 235ms')).toBe(2221235);
    expect(parseDurationMs('0ms')).toBe(0);
    expect(parseDurationMs('+30m0s0ms')).toBe(1800000);
    expect(parseDurationMs('-6h12m30s100ms')).toBe(22350100);
    expect(parseDurationMs('100mAh')).toBe(0);
    expect(parseDurationMs('')).toBe(0);
  });

  it('parseBytes parses GB, MB, KB, and B values', () => {
    expect(parseBytes('1.17GB')).toBe(Math.round(1.17 * 1024 * 1024 * 1024));
    expect(parseBytes('137.49MB')).toBe(Math.round(137.49 * 1024 * 1024));
    expect(parseBytes('854.96KB')).toBe(Math.round(854.96 * 1024));
    expect(parseBytes('0B')).toBe(0);
    expect(parseBytes('512B')).toBe(512);
  });

  it('formatUid resolves mapped packages and well-known system UIDs', () => {
    const uidMap: Record<string, string[]> = {
      u0a456: ['com.example.app'],
      u0a100: ['com.example.a', 'com.example.b'],
    };
    expect(formatUid('u0a456', uidMap)).toContain('com.example.app');
    expect(formatUid('u0a100', uidMap)).toContain('com.example.a');
    expect(formatUid('0', uidMap)).toMatch(/root/i);
    expect(formatUid('1000', uidMap)).toMatch(/system/i);
    expect(formatUid('1001', uidMap)).toMatch(/radio|phone/i);
    expect(formatUid('1002', uidMap)).toMatch(/bluetooth/i);
    expect(formatUid('1010', uidMap)).toMatch(/wifi/i);
    expect(formatUid('1041', uidMap)).toMatch(/audioserver/i);
    expect(formatUid('1046', uidMap)).toMatch(/mediaserver/i);
    expect(formatUid('1047', uidMap)).toMatch(/cameraserver/i);
    expect(formatUid('1073', uidMap)).toMatch(/network_stack/i);
    expect(formatUid('2000', uidMap)).toMatch(/shell/i);
    expect(formatUid('-5', uidMap)).toMatch(/tethering/i);
    expect(formatUid('u0a999', uidMap)).toBe('u0a999');
  });
});

describe('classifyFile', () => {
  it('classifies all 8 dump kinds by content header sniffing even when renamed and encoded with BOM+CRLF', () => {
    expect(classifyFile('renamed-1.txt', withBomAndCrlf(SYNTHETIC_BATTERYSTATS))).toBe('batterystats');
    expect(classifyFile('renamed-2.txt', withBomAndCrlf(SYNTHETIC_PACKAGES))).toBe('packages');
    expect(classifyFile('renamed-3.txt', withBomAndCrlf(SYNTHETIC_GCM))).toBe('gcm');
    expect(classifyFile('renamed-4.txt', withBomAndCrlf(SYNTHETIC_DEVICEIDLE))).toBe('deviceidle');
    expect(classifyFile('renamed-5.txt', withBomAndCrlf(SYNTHETIC_POWER))).toBe('power');
    expect(classifyFile('renamed-6.txt', withBomAndCrlf(SYNTHETIC_BATTERY))).toBe('battery');
    expect(classifyFile('renamed-7.txt', withBomAndCrlf(SYNTHETIC_DEVICE_CONFIG))).toBe('device_config');
    expect(classifyFile('renamed-8.txt', withBomAndCrlf(SYNTHETIC_SENSORS))).toBe('sensors');
  });

  it('classifies by filename when headText is empty or minimal', () => {
    expect(classifyFile('batterystats.txt', '')).toBe('batterystats');
    expect(classifyFile('packages.txt', '')).toBe('packages');
    expect(classifyFile('gcm.txt', '')).toBe('gcm');
    expect(classifyFile('deviceidle.txt', '')).toBe('deviceidle');
    expect(classifyFile('power.txt', '')).toBe('power');
    expect(classifyFile('battery.txt', '')).toBe('battery');
    expect(classifyFile('device_config.txt', '')).toBe('device_config');
    expect(classifyFile('sensors.txt', '')).toBe('sensors');
  });

  it('classifies a renamed Format-1 batterystats dump without [Format:', () => {
    const dump = 'Battery History (10% used, 40KB used of 4096KB):\n  0 (1) 080 +running\n';
    expect(classifyFile('renamed-f1.txt', dump)).toBe('batterystats');
  });

  it('returns unknown for unrecognized files', () => {
    expect(classifyFile('notes.txt', 'hello world\njust some random notes')).toBe('unknown');
  });
});

describe('parsePackages', () => {
  it('maps uid >= 10000 under both u0aN and numeric uid, deduplicated, with BOM+CRLF', () => {
    const dup = withBomAndCrlf(
      SYNTHETIC_PACKAGES + '\n    package:com.example.app uid:10456\n    package:com.android.phone uid:1001\n',
    );
    const map = parsePackages(dup);
    expect(map['u0a456']).toEqual(['com.example.app']);
    expect(map['10456']).toEqual(['com.example.app']);
    expect(map['u0a285']).toEqual(['com.example.audio']);
    expect(map['10285']).toEqual(['com.example.audio']);
    expect(map['1001']).toEqual(['com.android.phone']);
    expect(map['u0a-8999']).toBeUndefined();
  });

  it('returns empty map for empty input', () => {
    expect(parsePackages('')).toEqual({});
  });
});

describe('parseBattery', () => {
  it('parses SYNTHETIC_BATTERY with BOM+CRLF', () => {
    const data = parseBattery(withBomAndCrlf(SYNTHETIC_BATTERY));
    expect(data).toEqual({
      level: 20,
      chargeCounterMah: 920,
      voltageMv: 3903,
      tempC: 33.7,
      health: 'Good',
      status: 'Charging',
      plugged: 'None',
    });
  });

  it('maps plugged sources, health codes, and status codes', () => {
    expect(parseBattery('  USB powered: true\n  status: 3\n  health: 3\n')).toEqual({
      plugged: 'USB',
      status: 'Discharging',
      health: 'Overheat',
    });
    expect(parseBattery('  AC powered: true\n  status: 4\n  health: 5\n')).toEqual({
      plugged: 'AC',
      status: 'Not charging',
      health: 'Over voltage',
    });
    expect(parseBattery('  Wireless powered: true\n  status: 5\n  health: 7\n')).toEqual({
      plugged: 'Wireless',
      status: 'Full',
      health: 'Cold',
    });
    expect(parseBattery('  Dock powered: true\n  health: 99\n')).toEqual({
      plugged: 'Dock',
      health: '99',
    });
    expect(parseBattery('')).toEqual({});
  });
});

describe('parsePower', () => {
  it('parses SYNTHETIC_POWER with BOM+CRLF', () => {
    const data = parsePower(withBomAndCrlf(SYNTHETIC_POWER));
    expect(data).toEqual({
      wakefulness: 'Dozing',
      wakeLocks: ["PARTIAL_WAKE_LOCK 'AudioMix' ACQ=-7h14m30s58ms (uid=10285 pid=1234)"],
      suspendBlockers: [
        { name: 'PowerManagerService.WakeLocks', refCount: 0 },
        { name: 'PowerManagerService.Display', refCount: 0 },
      ],
    });
  });

  it('parses suspend blockers with trailing brackets and handles empty sections', () => {
    const raw = [
      'mWakefulness=Awake',
      'Wake Locks: size=0',
      'Suspend Blockers: size=1',
      '  PowerManagerService.WakeLocks: ref count=2 []',
    ].join('\n');
    expect(parsePower(raw)).toEqual({
      wakefulness: 'Awake',
      wakeLocks: [],
      suspendBlockers: [{ name: 'PowerManagerService.WakeLocks', refCount: 2 }],
    });
  });
});

describe('parseDeviceIdle', () => {
  it('parses SYNTHETIC_DEVICEIDLE with BOM+CRLF', () => {
    const data = parseDeviceIdle(withBomAndCrlf(SYNTHETIC_DEVICEIDLE));
    expect(data).toEqual({
      inactiveTimeout: '+30m0s0ms',
      userWhitelist: ['com.example.social', 'com.example.app'],
      idlingHistory: [
        { state: 'deep-idle', offset: '-6h12m30s100ms', reason: 'no activity' },
        { state: 'deep-maint', offset: '-4h10m00s000ms', reason: 'maintenance' },
        { state: 'normal', offset: '-1h05m12s000ms', reason: 'screen on' },
      ],
    });
  });

  it('handles idlingHistory entries without reason and empty input', () => {
    const raw = '  Idling history:\n    normal: -10m0s0ms\n';
    expect(parseDeviceIdle(raw)).toEqual({
      userWhitelist: [],
      idlingHistory: [{ state: 'normal', offset: '-10m0s0ms' }],
    });
    expect(parseDeviceIdle('')).toEqual({ userWhitelist: [], idlingHistory: [] });
  });
});

describe('parseDeviceConfig', () => {
  it('parses SYNTHETIC_DEVICE_CONFIG with BOM+CRLF and detects 5G NR & empty DSDS slot', () => {
    const data = parseDeviceConfig(withBomAndCrlf(SYNTHETIC_DEVICE_CONFIG));
    expect(data.buildFingerprint).toBe(
      'google/shiba/shiba:15/AP3A.241105.007/1234567:user/release-keys',
    );
    expect(data.operatorAlpha).toBe(',Carrier');
    expect(data.networkType).toBe('Unknown,LTE');
    expect(data.multisimConfig).toBe('dsds');
    expect(data.preferredNetworkMode).toBe('27,27');
    expect(data.has5gNr).toBe(true);
    expect(data.hasEmptyDsdsSlot).toBe(true);
    expect(data.wifiScanAlwaysEnabled).toBe(true);
    expect(data.bleScanAlwaysEnabled).toBe(false);
    expect(data.mobileDataAlwaysOn).toBe(true);
    expect(data.privateDnsMode).toBe('opportunistic');
    expect(data.dozeAlwaysOn).toBe(true);
    expect(data.dozePulseOnPickUp).toBe(false);
    expect(data.dozeTapGesture).toBe(true);
    expect(data.adaptiveConnectivityEnabled).toBe(true);
    expect(data.rawValues['preferred_network_mode']).toBe('27,27');
  });

  it('distinguishes preferred_network_mode=9,9 (non-5G) and non-empty DSDS, and ignores non-kv lines', () => {
    const raw = [
      '# comment=ignored',
      'Some connectivity status line without kv',
      'multisim_config=dsds',
      'operator_alpha=CarrierA,CarrierB',
      'network_type=LTE,LTE',
      'preferred_network_mode=9,9',
    ].join('\n');
    const data = parseDeviceConfig(raw);
    expect(data.has5gNr).toBe(false);
    expect(data.hasEmptyDsdsSlot).toBe(false);
    expect(data.rawValues['comment']).toBeUndefined();
  });
});

describe('parseSensors', () => {
  it('parses SYNTHETIC_SENSORS into numeric id -> name map with BOM+CRLF', () => {
    const sensors = parseSensors(withBomAndCrlf(SYNTHETIC_SENSORS));
    expect(sensors).toEqual({
      [0x01010001]: 'ICM45631 Accelerometer',
      [0x0101000e]: 'Significant Motion',
    });
  });

  it('returns empty map for empty input', () => {
    expect(parseSensors('')).toEqual({});
  });
});
