import { describe, expect, it } from 'vitest';
import {
  formatUid,
  normalizeText,
  parseBytes,
  parseDurationMs,
} from '../src/parsers/textUtils';
import { classifyFile } from '../src/parsers/classifyFiles';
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

  it('returns unknown for unrecognized files', () => {
    expect(classifyFile('notes.txt', 'hello world\njust some random notes')).toBe('unknown');
  });
});
