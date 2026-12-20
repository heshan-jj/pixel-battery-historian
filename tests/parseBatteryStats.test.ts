import { describe, expect, it } from 'vitest';
import { parseBatteryStats } from '../src/parsers/parseBatteryStats';
import { parseBundle } from '../src/parsers/index';
import { parseDurationMs } from '../src/parsers/textUtils';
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

describe('parseBatteryStats', () => {
  it('parses full SYNTHETIC_BATTERYSTATS with UTF-8 BOM and CRLF line endings', () => {
    const raw = `\uFEFF${SYNTHETIC_BATTERYSTATS.replace(/\n/g, '\r\n')}`;
    const progress: number[] = [];
    const result = parseBatteryStats(raw, (pct) => progress.push(pct));

    const startTs = Date.UTC(2026, 11, 18, 13, 6, 22, 368);
    const l4Ts = Date.UTC(2026, 11, 20, 2, 5, 35, 754);
    const l5Ts = Date.UTC(2026, 11, 20, 3, 32, 34, 344);
    const l7Ts = Date.UTC(2026, 11, 20, 3, 32, 34, 361);
    const l8Ts = Date.UTC(2026, 11, 20, 3, 32, 34, 403);
    const l9Ts = Date.UTC(2026, 11, 20, 3, 32, 45, 147);
    const l11Ts = Date.UTC(2026, 11, 20, 7, 11, 45, 276);
    const l12Ts = Date.UTC(2026, 11, 20, 7, 11, 55, 0);
    const l13Ts = Date.UTC(2026, 11, 20, 8, 38, 10, 0);
    const endTs = Date.UTC(2026, 11, 20, 10, 42, 17, 528);

    expect(result.history.startTs).toBe(startTs);
    expect(result.history.endTs).toBe(endTs);
    expect(progress[progress.length - 1]).toBe(100);

    // Blank-token line and TIME line are excluded from traceLines.
    expect(result.history.traceLines).toHaveLength(11);

    expect(result.history.samples).toEqual([
      { ts: startTs, level: 64, chargeMah: 2786, voltMv: 4223, tempC: 37.2, plugged: true },
      { ts: l4Ts, level: 44, chargeMah: 1950, voltMv: 3890, tempC: 29, plugged: false },
      { ts: l5Ts, level: 41, chargeMah: 1890, voltMv: 3890, tempC: 29, plugged: false },
      { ts: l11Ts, level: 33, chargeMah: 1520, voltMv: 3890, tempC: 29, plugged: false },
      { ts: l13Ts, level: 31, chargeMah: 1430, voltMv: 3890, tempC: 29, plugged: false },
      { ts: endTs, level: 19, chargeMah: 1430, voltMv: 3890, tempC: 29, plugged: false },
    ]);

    expect(result.history.intervals.screen).toEqual([
      { start: startTs, end: l4Ts },
      { start: l11Ts, end: l12Ts },
      { start: l13Ts, end: endTs },
    ]);
    expect(result.history.intervals.running).toEqual([{ start: startTs, end: endTs }]);
    expect(result.history.intervals.plugged).toEqual([{ start: startTs, end: l4Ts }]);
    expect(result.history.intervals.wifi_connected).toEqual([{ start: startTs, end: l4Ts }]);
    expect(result.history.intervals.doze).toEqual([{ start: l4Ts, end: endTs }]);
    expect(result.history.intervals.mobile_radio).toEqual([
      { start: l4Ts, end: l7Ts },
      { start: l8Ts, end: l9Ts },
    ]);
    expect(result.history.intervals.cellular_high_tx_power).toEqual([
      { start: startTs, end: l7Ts },
    ]);
    expect(result.history.intervals.audio).toEqual([{ start: l13Ts, end: endTs }]);
    expect(result.history.intervals.sensor).toEqual([{ start: l13Ts, end: endTs }]);
    expect(result.history.intervals.wifi_scan).toEqual([{ start: l13Ts, end: endTs }]);
    expect(result.history.intervals.power_save).toEqual([{ start: l13Ts, end: endTs }]);

    expect(result.history.topAppIntervals).toEqual([
      { start: startTs, end: l4Ts, label: 'com.example.app' },
      { start: l11Ts, end: l12Ts, label: 'com.example.social' },
    ]);

    const wakeLocks = result.history.events.filter((e) => e.kind === 'wake_lock');
    expect(wakeLocks).toEqual([
      { ts: l8Ts, kind: 'wake_lock', uid: 'u0a137', name: 'GCM_READ' },
      { ts: l9Ts, kind: 'wake_lock', uid: '1000', name: '*alarm*:TIME_TICK' },
    ]);

    expect(result.history.events.filter((e) => e.kind === 'wake_reason').map((e) => e.name)).toEqual([
      '399 cp2ap_wakeup',
      '299 rtc-alarm0',
      '299 rtc-alarm0',
    ]);
    expect(result.history.events.filter((e) => e.kind === 'job')).toEqual([
      { ts: l8Ts, kind: 'job', uid: 'u0a456', name: 'com.example.app/.SyncJob' },
    ]);
    expect(result.history.events.filter((e) => e.kind === 'fg')).toEqual([
      {
        ts: Date.UTC(2026, 11, 20, 3, 38, 44, 137),
        kind: 'fg',
        uid: 'u0a153',
        name: 'com.example.cam',
      },
    ]);
    expect(result.history.events.filter((e) => e.kind === 'tmpwhitelist')).toEqual([
      {
        ts: Date.UTC(2026, 11, 20, 3, 38, 44, 137),
        kind: 'tmpwhitelist',
        uid: 'u0a153',
        name: '198ca9 TIME TRIGGER ALLOW IDLE ACTION/u0/0x6055',
      },
    ]);
    expect(result.history.events.filter((e) => e.kind === 'screenwake')).toEqual([
      {
        ts: l11Ts,
        kind: 'screenwake',
        uid: 'u0a291',
        name: 'com.example.social:screenwaker',
      },
    ]);

    expect(result.scrapedUidPackages).toEqual({
      u0a456: ['com.example.app'],
      u0a153: ['com.example.cam'],
      u0a291: ['com.example.social'],
    });
  });

  it('handles monotonic Dec 31 -> Jan 1 year rollover in Format 2', () => {
    const dump = `Battery History [Format: 2]:
  12-31 23:55:00.000 TIME: 2026-12-31-23-55-00
  12-31 23:59:00.000 050 -screen
  01-01 00:05:00.000 049 +running
`;
    const result = parseBatteryStats(dump);
    expect(result.history.samples).toHaveLength(2);
    const dec31 = result.history.samples[0].ts;
    const jan01 = result.history.samples[1].ts;
    expect(new Date(dec31).getUTCFullYear()).toBe(2026);
    expect(new Date(jan01).getUTCFullYear()).toBe(2027);
    expect(jan01).toBeGreaterThan(dec31);
    expect(jan01 - dec31).toBe(360_000);
    expect(jan01 - result.history.startTs).toBe(600_000);
  });

  it('falls back to Battery History Format 1 offsets and normalizes WorkManager packages', () => {
    const dump = `Battery History [Format: 1]:
  0 (1) RESET:TIME: 2026-12-19-01-00-00
  0 (2) 080 +running +screen +job=u0a500:"@androidx.work.systemjobscheduler@com.whatsapp/androidx.work.impl.background.systemjob.SystemJobService"
  +1h0m0s0ms (2) 075 -screen
`;
    const result = parseBatteryStats(dump);
    expect(result.history.startTs).toBe(Date.UTC(2026, 11, 19, 1, 0, 0));
    expect(result.history.endTs).toBe(Date.UTC(2026, 11, 19, 2, 0, 0));
    expect(result.history.intervals.screen).toEqual([
      {
        start: Date.UTC(2026, 11, 19, 1, 0, 0),
        end: Date.UTC(2026, 11, 19, 2, 0, 0),
      },
    ]);
    expect(result.scrapedUidPackages.u0a500).toEqual(['com.whatsapp']);
  });

  it('anchors Format 1 offsets without TIME:/RESET:TIME: at 0 (relative < 1e11)', () => {
    const dump = `Battery History (10% used, 40KB used of 4096KB):
  0 (1) 080 +running
  +1h0m0s0ms (2) 075 -running
`;
    const result = parseBatteryStats(dump);
    expect(result.history.startTs).toBe(0);
    expect(result.history.endTs).toBe(3_600_000);
    expect(result.history.endTs).toBeLessThan(1e11);
    expect(result.history.traceLines.map((l) => l.ts)).toEqual([0, 3_600_000]);
  });

  it('parses Daily stats idle discharge duration and %/hr rate', () => {
    const result = parseBatteryStats(SYNTHETIC_BATTERYSTATS);
    expect(result.dailyIdle).toHaveLength(1);
    expect(result.dailyIdle[0].from).toBe('2026-12-19-01-03-47');
    expect(result.dailyIdle[0].to).toBe('2026-12-20-01-01-15');
    expect(result.dailyIdle[0].idleDurationMs).toBe(parseDurationMs('2d 6h 21m 12s 400ms'));
    expect(result.dailyIdle[0].idlePctPerHour).toBeCloseTo(1.84, 2);
    expect(result.dailyIdle[0].steps).toBe(3);
  });

  it('does not double-count state-qualified keys on (on battery, screen off/doze) lines', () => {
    const snippet = `Statistics since last charge:
  Estimated power use (mAh):
    UID u0a456: 200
      cpu=3.02 mobile_radio=92.7 wakelock=25.0 (6h 11m 8s 183ms)
      (on battery, screen off/doze) cpu=3.02 cpu:bg=3.02 mobile_radio=92.7 mobile_radio:bg=61.0 mobile_radio:cached=31.7 wakelock=25.0 (6h 11m 8s 183ms)
`;
    const result = parseBatteryStats(snippet);
    expect(result.uids).toHaveLength(1);
    expect(result.uids[0].screenOffMah).toBeCloseTo(120.72, 2);
    expect(result.uids[0].screenOffComponents.cpu).toBeCloseTo(3.02, 2);
    expect(result.uids[0].screenOffComponents.mobile_radio).toBeCloseTo(92.7, 2);
    expect(result.uids[0].screenOffComponents.wakelock).toBeCloseTo(25.0, 2);
    expect(result.uids[0].screenOffComponents.wakelockDurationMs).toBe(
      parseDurationMs('6h 11m 8s 183ms'),
    );
  });

  it('parses summary, cellular/wifi stats, wakelocks, wakeup reasons, and per-UID details', () => {
    const result = parseBatteryStats(SYNTHETIC_BATTERYSTATS);
    const { summary } = result;

    expect(summary.startClockTime).toBe('2026-12-18-13-06-22');
    expect(summary.estimatedCapacityMah).toBe(4170);
    expect(summary.learnedCapacityMah).toBe(4178);
    expect(summary.timeOnBatteryMs).toBe(parseDurationMs('18h 46m 20s 397ms'));
    expect(summary.timeOnBatteryUptimeMs).toBe(parseDurationMs('6h 32m 39s 217ms'));
    expect(summary.screenOffMs).toBe(parseDurationMs('15h 0m 2s 331ms'));
    expect(summary.screenOffUptimeMs).toBe(parseDurationMs('2h 46m 21s 168ms'));
    expect(summary.dischargeMah).toBe(4738);
    expect(summary.screenOffDischargeMah).toBe(1684);
    expect(summary.screenOnDischargeMah).toBe(3054);
    expect(summary.deepDozeDischargeMah).toBe(1770);
    expect(summary.totalPartialWakelockMs).toBe(parseDurationMs('15h 0m 2s 301ms'));

    expect(summary.cellularActiveMs).toBe(parseDurationMs('12h 52m 15s 863ms'));
    expect(summary.cellularDrainMah).toBe(916);
    expect(summary.cellularOosMs).toBe(parseDurationMs('2h 12m 33s 868ms'));
    expect(summary.cellularOosPct).toBeCloseTo(11.8, 1);
    expect(summary.cellularRxBytes).toBe(Math.round(1.17 * 1024 ** 3));
    expect(summary.cellularTxBytes).toBe(Math.round(137.49 * 1024 ** 2));

    expect(summary.wifiScanMs).toBe(parseDurationMs('23m 37s 238ms'));
    expect(summary.wifiIdleMs).toBe(parseDurationMs('11h 46m 7s 645ms'));
    expect(summary.wifiDrainMah).toBe(102);
    expect(summary.wifiDisconnPct).toBeCloseTo(90.1, 1);

    expect(summary.globalScreenOffCpuMah).toBe(205);
    expect(summary.globalScreenOffMobileRadioMah).toBe(514);
    expect(summary.globalScreenOffWifiMah).toBe(75.6);
    expect(summary.globalScreenOffWakelockMah).toBe(53.1);

    expect(result.kernelWakeLocks).toEqual([
      {
        name: 's5100_wake_lock',
        durationMs: parseDurationMs('37m 1s 235ms'),
        count: 6561,
      },
    ]);
    expect(result.partialWakeLocks).toEqual([
      {
        uid: 'u0a285',
        name: 'AudioMix',
        durationMs: parseDurationMs('7h 14m 30s 58ms'),
        count: 0,
        maxMs: 54002331,
        actualMs: 54002331,
        runningForMs: 54002331,
      },
    ]);
    expect(result.wakeupReasons).toEqual([
      {
        name: '399 cp2ap_wakeup',
        durationMs: parseDurationMs('2h 35m 23s 478ms'),
        count: 1044,
      },
    ]);

    const u456 = result.uids.find((u) => u.uid === 'u0a456');
    expect(u456).toBeDefined();
    expect(u456?.totalMah).toBe(349);
    expect(u456?.fgMah).toBe(170);
    expect(u456?.fgDurationMs).toBe(parseDurationMs('38m 39s 623ms'));
    expect(u456?.bgMah).toBe(89.4);
    expect(u456?.bgDurationMs).toBe(parseDurationMs('9m 35s 593ms'));
    expect(u456?.cachedMah).toBe(65.9);
    expect(u456?.cachedDurationMs).toBe(parseDurationMs('6h 56m 43s 798ms'));
    expect(u456?.components).toEqual({
      screen: 23.8,
      cpu: 49.1,
      mobile_radio: 189,
      wifi: 12.4,
      wakelock: 34.1,
      wakelockDurationMs: parseDurationMs('7h 4m 21s 415ms'),
      camera: 0,
      audio: 1.2,
      video: 0.5,
      gpu: 2.73,
      gnss: 0.8,
      sensors: 0.4,
    });
    // All top-level keys on SYNTHETIC_BATTERYSTATS line 61: cpu + mobile_radio + wifi + wakelock + GPU
    expect(u456?.screenOffMah).toBeCloseTo(123.359, 3);
    expect(u456?.mobileRxBytes).toBe(Math.round(854.96 * 1024));
    expect(u456?.mobileTxBytes).toBe(Math.round(120.5 * 1024));
    expect(u456?.mobileRxPackets).toBe(900);
    expect(u456?.mobileTxPackets).toBe(450);
    expect(u456?.wifiRxBytes).toBe(Math.round(45.1 * 1024 ** 2));
    expect(u456?.wifiTxBytes).toBe(Math.round(3.2 * 1024 ** 2));
    expect(u456?.wakeLocks).toEqual([
      {
        uid: 'u0a456',
        name: '*job*/com.example.app/.SyncJob',
        durationMs: parseDurationMs('1m 12s 500ms'),
        count: 14,
      },
    ]);
    expect(u456?.jobs).toEqual([
      {
        name: 'com.example.app/.SyncJob',
        durationMs: parseDurationMs('1m 15s 0ms'),
        count: 14,
      },
    ]);
  });

  it('ignores other parenthesized power sub-headers under Global and UID blocks', () => {
    const snippet = `Statistics since last charge:
  Estimated power use (mAh):
    Global
    mobile_radio: 1054 apps: 934
      (on battery, screen on)
      cpu: 999 apps: 999
      mobile_radio: 888 apps: 888
      wifi: 777 apps: 777
      wakelock: 666 apps: 666
      (on battery, screen off/doze)
      cpu: 205 apps: 231 duration: 3h 22m 52s 35ms
      mobile_radio: 514 apps: 468
      wifi: 75.6 apps: 10.6
      wakelock: 53.1 apps: 53.1 duration: 1h 51m 29s 132ms
      (not on battery, screen on)
      cpu: 111 apps: 111
      mobile_radio: 222 apps: 222
      wifi: 333 apps: 333
      wakelock: 444 apps: 444
      (not on battery, screen off/doze)
      cpu: 12 apps: 12
      mobile_radio: 34 apps: 34
      wifi: 56 apps: 56
      wakelock: 78 apps: 78
    UID u0a456: 349
      screen=23.8 cpu=49.1 mobile_radio=189 wifi=12.4 wakelock=34.1 (7h 4m 21s 415ms)
      (on battery, screen on) screen=99 cpu=88 mobile_radio=77 wifi=66 wakelock=55
      (on battery, screen off/doze) cpu=3.02 mobile_radio=92.7 wifi=2.1 wakelock=25.0 (6h 11m 8s 183ms)
      (not on battery, screen on) screen=11 cpu=22 mobile_radio=33 wifi=44 wakelock=55
      (not on battery, screen off/doze) cpu=1.5 mobile_radio=2.5 wifi=3.5 wakelock=4.5
`;
    const result = parseBatteryStats(snippet);
    expect(result.summary.globalScreenOffCpuMah).toBe(205);
    expect(result.summary.globalScreenOffMobileRadioMah).toBe(514);
    expect(result.summary.globalScreenOffWifiMah).toBe(75.6);
    expect(result.summary.globalScreenOffWakelockMah).toBe(53.1);

    expect(result.uids).toHaveLength(1);
    const uid = result.uids[0];
    expect(uid.components.screen).toBe(23.8);
    expect(uid.components.cpu).toBe(49.1);
    expect(uid.components.mobile_radio).toBe(189);
    expect(uid.components.wifi).toBe(12.4);
    expect(uid.components.wakelock).toBe(34.1);
    expect(uid.components.wakelockDurationMs).toBe(parseDurationMs('7h 4m 21s 415ms'));

    expect(uid.screenOffMah).toBeCloseTo(122.82, 2);
    expect(uid.screenOffComponents.cpu).toBeCloseTo(3.02, 2);
    expect(uid.screenOffComponents.mobile_radio).toBeCloseTo(92.7, 2);
    expect(uid.screenOffComponents.wifi).toBeCloseTo(2.1, 2);
    expect(uid.screenOffComponents.wakelock).toBeCloseTo(25.0, 2);
    expect(uid.screenOffComponents.wakelockDurationMs).toBe(
      parseDurationMs('6h 11m 8s 183ms'),
    );
  });
});

describe('parseBundle', () => {
  it('resolves scraped package names from a single batterystats.txt upload', () => {
    const bundle = parseBundle([{ name: 'batterystats.txt', text: SYNTHETIC_BATTERYSTATS }]);
    expect(bundle.loadedFiles).toEqual([
      { name: 'batterystats.txt', kind: 'batterystats', sizeBytes: SYNTHETIC_BATTERYSTATS.length },
    ]);
    expect(bundle.uidPackages.u0a456).toEqual(['com.example.app']);
    expect(bundle.uidPackages.u0a153).toEqual(['com.example.cam']);
    expect(bundle.uidPackages.u0a291).toEqual(['com.example.social']);
    expect(bundle.gcm).toBeUndefined();
    expect(bundle.overnightWindow).toEqual({
      start: Date.UTC(2026, 11, 20, 2, 5, 35, 754),
      end: Date.UTC(2026, 11, 20, 8, 38, 10, 0),
    });
    expect(bundle.findings.map((f) => [f.id, f.severity])).toEqual([
      ['high-idle-drain', 'critical'],
      ['wifi-scan-waste', 'warning'],
      ['stale-wakelock-timer', 'info'],
      ['radio-config-hints', 'info'],
    ]);
  });

  it('merges optional companions and prioritizes packages.txt entries first', () => {
    const customPackages = `    package:com.priority.app uid:10456\n${SYNTHETIC_PACKAGES}`;
    const bundle = parseBundle([
      { name: 'renamed-a.txt', text: SYNTHETIC_BATTERYSTATS },
      { name: 'renamed-b.txt', text: customPackages },
      { name: 'renamed-c.txt', text: SYNTHETIC_GCM },
      { name: 'renamed-d.txt', text: SYNTHETIC_DEVICEIDLE },
      { name: 'renamed-e.txt', text: SYNTHETIC_POWER },
      { name: 'renamed-f.txt', text: SYNTHETIC_BATTERY },
      { name: 'renamed-g.txt', text: SYNTHETIC_DEVICE_CONFIG },
      { name: 'renamed-h.txt', text: SYNTHETIC_SENSORS },
    ]);

    expect(bundle.uidPackages.u0a456).toEqual(['com.priority.app', 'com.example.app']);
    expect(bundle.uidPackages.u0a285).toEqual(['com.example.audio']);
    expect(bundle.gcm?.connectedEndpoint).toBe('mtalk.google.com/2001:db8::bc,port=5228');
    expect(bundle.deviceIdle?.inactiveTimeout).toBe('+30m0s0ms');
    expect(bundle.power?.wakefulness).toBe('Dozing');
    expect(bundle.battery?.level).toBe(20);
    expect(bundle.deviceConfig?.has5gNr).toBe(true);
    expect(bundle.sensors?.[0x01010001]).toBe('ICM45631 Accelerometer');
  });

  it('throws a descriptive error when no valid batterystats dump is present', () => {
    expect(() => parseBundle([{ name: 'bad.txt', text: 'not a dump' }])).toThrow(
      'No valid batterystats.txt found. Please upload a dumpsys batterystats text dump.',
    );
    expect(() => parseBundle([{ name: 'batterystats.txt', text: 'not a dump' }])).toThrow(
      'No valid batterystats.txt found. Please upload a dumpsys batterystats text dump.',
    );
  });
});
