import { describe, expect, it } from 'vitest';
import { runDiagnostics } from '../src/analysis/diagnostics';
import type { Interval, ParsedBundle, StateKey, WindowForensicsResult } from '../src/types/battery';

const H = 3_600_000;

function emptyStateDurations(): Record<StateKey, number> {
  return {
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

function makeBundle(overrides: Partial<ParsedBundle> = {}): ParsedBundle {
  const base: ParsedBundle = {
    loadedFiles: [],
    uidPackages: {
      u0a100: ['com.google.android.gms'],
      u0a200: ['com.example.poller'],
      u0a285: ['com.example.audio'],
      u0a291: ['com.example.social'],
    },
    batteryStats: {
      history: {
        startTs: 0,
        endTs: 8 * H,
        samples: [],
        intervals: emptyIntervals(),
        topAppIntervals: [],
        events: [],
        traceLines: [],
      },
      dailyIdle: [],
      summary: {
        timeOnBatteryMs: 12 * H,
        timeOnBatteryUptimeMs: 2 * H,
        screenOffMs: 10 * H,
        screenOffUptimeMs: 1 * H,
        screenOnMs: 2 * H,
        totalPartialWakelockMs: 0,
        cellularActiveMs: 0,
        cellularOosMs: 0,
        cellularOosPct: 0,
        cellularRxBytes: 0,
        cellularTxBytes: 0,
        wifiScanMs: 0,
        wifiIdleMs: 0,
        wifiDisconnPct: 10,
      },
      uids: [],
      kernelWakeLocks: [],
      partialWakeLocks: [],
      wakeupReasons: [],
      scrapedUidPackages: {},
    },
    overnightWindow: { start: 0, end: 6 * H },
    findings: [],
  };
  return { ...base, ...overrides };
}

function makeOvernight(overrides: Partial<WindowForensicsResult> = {}): WindowForensicsResult {
  return {
    startTs: 0,
    endTs: 6 * H,
    durationMs: 6 * H,
    levelStart: 80,
    levelEnd: 77,
    levelDelta: 3,
    chargeStartMah: 3200,
    chargeEndMah: 3080,
    chargeDeltaMah: 120,
    pctPerHour: 0.5,
    avgMa: 20,
    stateDurationsMs: {
      ...emptyStateDurations(),
      running: 0.5 * H,
      wifi_connected: 5.5 * H,
      mobile_radio: 0.2 * H,
    },
    cp2apCount: 1,
    gcmReadCount: 1,
    wakeReasons: [],
    wakeLocks: [],
    jobs: [],
    fgs: [],
    tmpWhitelists: [],
    screenWakes: [],
    topApps: [],
    events: [],
    traceLines: [],
    ...overrides,
  };
}

describe('runDiagnostics', () => {
  it('returns no findings for a clean device', () => {
    const bundle = makeBundle();
    const overnight = makeOvernight();
    expect(runDiagnostics(bundle, overnight)).toEqual([]);
  });

  it('Rule 1: flags high-idle-drain (critical) only when pctPerHour > 1.0', () => {
    const bundle = makeBundle();
    expect(runDiagnostics(bundle, makeOvernight({ pctPerHour: 1.0 }))).toEqual([]);

    const findings = runDiagnostics(
      bundle,
      makeOvernight({ pctPerHour: 1.85, avgMa: 74.2, levelDelta: 11, chargeDeltaMah: 445 }),
    );
    const f = findings.find((x) => x.id === 'high-idle-drain');
    expect(f).toBeDefined();
    expect(f?.severity).toBe('critical');
    expect(f?.evidence).toContain('1.85%/hr');
    expect(f?.evidence).toContain('74.2 mA');
    expect(f?.evidence).toContain('11%');
    expect(f?.evidence).toContain('445 mAh');
  });

  it('Rule 2: flags modem-heartbeat-loop (critical) across radio/GCM/cp2ap triggers', () => {
    const bundle = makeBundle();

    // mobile_radio > 40% while wifi_connected < 20%
    const f1 = runDiagnostics(
      bundle,
      makeOvernight({
        stateDurationsMs: {
          ...emptyStateDurations(),
          mobile_radio: 3 * H,
          wifi_connected: 0.5 * H,
        },
      }),
    ).find((x) => x.id === 'modem-heartbeat-loop');
    expect(f1?.severity).toBe('critical');

    // GCM_READ median < 300s && count >= 5 while wifi disconnected
    const f2 = runDiagnostics(
      bundle,
      makeOvernight({
        gcmReadCount: 6,
        gcmReadMedianSec: 180,
        stateDurationsMs: { ...emptyStateDurations(), wifi_connected: 0 },
      }),
    ).find((x) => x.id === 'modem-heartbeat-loop');
    expect(f2?.severity).toBe('critical');

    // cp2ap median < 300s && count >= 5 with gcm.serverHbMedianIntervalSec < 300 even on Wi-Fi
    const bundleWithGcm = makeBundle({
      gcm: {
        wifiIntervalsMs: [],
        serverHbTimestamps: [],
        serverHbMedianIntervalSec: 120,
        hourlySummary: [],
        incidents: [],
        stoppedAppHighPriSpam: [],
      },
    });
    const f3 = runDiagnostics(
      bundleWithGcm,
      makeOvernight({
        cp2apCount: 8,
        cp2apMedianSec: 210,
        stateDurationsMs: { ...emptyStateDurations(), wifi_connected: 5 * H },
      }),
    ).find((x) => x.id === 'modem-heartbeat-loop');
    expect(f3?.severity).toBe('critical');

    // Negative: Wi-Fi connected and no low server HB interval
    expect(
      runDiagnostics(
        bundle,
        makeOvernight({
          cp2apCount: 10,
          cp2apMedianSec: 60,
          stateDurationsMs: { ...emptyStateDurations(), wifi_connected: 5 * H },
        }),
      ).find((x) => x.id === 'modem-heartbeat-loop'),
    ).toBeUndefined();

    // Negative: cp2apCount < 5
    expect(
      runDiagnostics(
        bundle,
        makeOvernight({
          cp2apCount: 4,
          cp2apMedianSec: 60,
          stateDurationsMs: { ...emptyStateDurations(), wifi_connected: 0 },
        }),
      ).find((x) => x.id === 'modem-heartbeat-loop'),
    ).toBeUndefined();
  });

  it('Rule 3: flags stopped-app-push-spam (warning) when any count >= 3', () => {
    const low = makeBundle({
      gcm: {
        wifiIntervalsMs: [],
        serverHbTimestamps: [],
        hourlySummary: [],
        incidents: [],
        stoppedAppHighPriSpam: [{ pkg: 'com.example.cam', count: 2 }],
      },
    });
    expect(runDiagnostics(low, null).find((x) => x.id === 'stopped-app-push-spam')).toBeUndefined();

    const high = makeBundle({
      gcm: {
        wifiIntervalsMs: [],
        serverHbTimestamps: [],
        hourlySummary: [],
        incidents: [],
        stoppedAppHighPriSpam: [
          { pkg: 'com.example.cam', count: 5 },
          { pkg: 'com.example.chat', count: 3 },
        ],
      },
    });
    const f = runDiagnostics(high, null).find((x) => x.id === 'stopped-app-push-spam');
    expect(f?.severity).toBe('warning');
    expect(f?.evidence).toContain('com.example.cam');
    expect(f?.evidence).toContain('5');
    expect(f?.evidence).toContain('com.example.chat');
  });

  it('Rule 4: flags screen-waker (warning) when any (uid, name) has count >= 5', () => {
    const bundle = makeBundle();
    expect(
      runDiagnostics(
        bundle,
        makeOvernight({
          screenWakes: [{ uid: 'u0a291', name: 'com.example.social:screenwaker', count: 4 }],
        }),
      ).find((x) => x.id === 'screen-waker'),
    ).toBeUndefined();

    const f = runDiagnostics(
      bundle,
      makeOvernight({
        screenWakes: [{ uid: 'u0a291', name: 'com.example.social:screenwaker', count: 7 }],
      }),
    ).find((x) => x.id === 'screen-waker');
    expect(f?.severity).toBe('warning');
    expect(f?.evidence).toContain('com.example.social');
    expect(f?.evidence).toContain('7');
  });

  it('Rule 5: flags overnight-poller (warning) for user apps > 20 locks, excluding GMS and system UIDs', () => {
    const bundle = makeBundle();
    const f = runDiagnostics(
      bundle,
      makeOvernight({
        wakeLocks: [
          { uid: 'u0a100', name: 'GCM_READ', count: 50 }, // GMS excluded
          { uid: '1000', name: '*alarm*', count: 50 }, // system UID excluded
          { uid: 'u0a291', name: 'lockA', count: 20 }, // boundary: not > 20
          { uid: 'u0a200', name: 'lockA', count: 12 },
          { uid: 'u0a200', name: 'lockB', count: 9 }, // total 21 > 20
        ],
      }),
    ).find((x) => x.id === 'overnight-poller');
    expect(f?.severity).toBe('warning');
    expect(f?.evidence).toContain('com.example.poller');
    expect(f?.evidence).toContain('21');
    expect(f?.evidence).not.toContain('com.google.android.gms');
    expect(f?.evidence).not.toContain('com.example.social');
  });

  it('Rule 6: flags wifi-scan-waste (warning) when wifiDisconnPct > 70 and drain or scan count crosses threshold', () => {
    const base = makeBundle();
    base.batteryStats.summary.wifiDisconnPct = 85;

    // globalScreenOffWifiMah > 50
    base.batteryStats.summary.globalScreenOffWifiMah = 60;
    expect(runDiagnostics(base, null).find((x) => x.id === 'wifi-scan-waste')?.severity).toBe(
      'warning',
    );

    // wifiDrainMah > 50
    base.batteryStats.summary.globalScreenOffWifiMah = 10;
    base.batteryStats.summary.wifiDrainMah = 70;
    expect(runDiagnostics(base, null).find((x) => x.id === 'wifi-scan-waste')?.severity).toBe(
      'warning',
    );

    // overnight WifiConnectivityManager wake_locks > 15
    base.batteryStats.summary.wifiDrainMah = 10;
    expect(
      runDiagnostics(
        base,
        makeOvernight({
          wakeLocks: [{ uid: '1000', name: 'WifiConnectivityManager', count: 16 }],
        }),
      ).find((x) => x.id === 'wifi-scan-waste')?.severity,
    ).toBe('warning');

    // overnight wifi_scan intervals > 15
    const scanIntervals = Array.from({ length: 16 }, (_, i) => ({
      start: i * 1000,
      end: i * 1000 + 500,
    }));
    base.batteryStats.history.intervals.wifi_scan = scanIntervals;
    expect(
      runDiagnostics(base, makeOvernight()).find((x) => x.id === 'wifi-scan-waste')?.severity,
    ).toBe('warning');

    // Negative when wifiDisconnPct <= 70
    base.batteryStats.summary.wifiDisconnPct = 70;
    base.batteryStats.summary.globalScreenOffWifiMah = 200;
    expect(runDiagnostics(base, makeOvernight()).find((x) => x.id === 'wifi-scan-waste')).toBeUndefined();
  });

  it('Rule 7: flags stale AudioMix as info WITH power.txt refCount=0 and WITHOUT power.txt via CPU awake < 20%', () => {
    const makeStaleBundle = (withPower: boolean, refCount = 0) => {
      const b = makeBundle();
      b.batteryStats.summary.screenOffMs = 10 * H;
      b.batteryStats.summary.screenOffUptimeMs = 1.5 * H; // 15% < 20%
      b.batteryStats.partialWakeLocks = [
        { uid: 'u0a285', name: 'AudioMix', durationMs: 9.5 * H, count: 0, runningForMs: 9.5 * H },
      ];
      if (withPower) {
        b.power = {
          wakefulness: 'Dozing',
          wakeLocks: ["PARTIAL_WAKE_LOCK 'AudioMix'"],
          suspendBlockers: [{ name: 'PowerManagerService.WakeLocks', refCount }],
        };
      }
      return b;
    };

    // Case A: WITH power.txt refCount=0, even while overnight running is 100%
    const fWithPower = runDiagnostics(
      makeStaleBundle(true, 0),
      makeOvernight({ stateDurationsMs: { ...emptyStateDurations(), running: 6 * H } }),
    ).find((x) => x.id === 'stale-wakelock-timer');
    expect(fWithPower?.severity).toBe('info');
    expect(fWithPower?.evidence).toContain('AudioMix');
    expect(fWithPower?.evidence).toContain('ref count=0');
    expect(fWithPower?.recommendation.toLowerCase()).toContain('reboot');

    // Case B: WITHOUT power.txt, overnight running < 20%
    const fNoPowerOvernight = runDiagnostics(
      makeStaleBundle(false),
      makeOvernight({ stateDurationsMs: { ...emptyStateDurations(), running: 0.5 * H } }),
    ).find((x) => x.id === 'stale-wakelock-timer');
    expect(fNoPowerOvernight?.severity).toBe('info');
    expect(fNoPowerOvernight?.evidence).toContain('AudioMix');
    expect(fNoPowerOvernight?.recommendation.toLowerCase()).toContain('reboot');

    // Case C: WITHOUT power.txt, overnight running is 100% or null, fallback to screenOffUptimeMs / screenOffMs < 20%
    const fNoPowerSummary = runDiagnostics(makeStaleBundle(false), null).find(
      (x) => x.id === 'stale-wakelock-timer',
    );
    expect(fNoPowerSummary?.severity).toBe('info');
    expect(fNoPowerSummary?.evidence).toContain('AudioMix');

    // Case D: WITH power.txt refCount=1 AND overnight running >= 20% -> NOT stale
    expect(
      runDiagnostics(
        makeStaleBundle(true, 1),
        makeOvernight({ stateDurationsMs: { ...emptyStateDurations(), running: 5 * H } }),
      ).find((x) => x.id === 'stale-wakelock-timer'),
    ).toBeUndefined();

    // Case E: runningForMs < 90% of screenOffMs -> NOT stale
    const shortLock = makeStaleBundle(true, 0);
    shortLock.batteryStats.partialWakeLocks[0].runningForMs = 8.9 * H;
    expect(runDiagnostics(shortLock, null).find((x) => x.id === 'stale-wakelock-timer')).toBeUndefined();
  });

  it('Rule 8: flags radio-config-hints (info) for 5G NR, empty DSDS slot, and cellular OOS > 5%', () => {
    const boundary = makeBundle({
      deviceConfig: { has5gNr: false, hasEmptyDsdsSlot: false, rawValues: {} },
    });
    boundary.batteryStats.summary.cellularOosPct = 5;
    expect(runDiagnostics(boundary, null).find((x) => x.id === 'radio-config-hints')).toBeUndefined();

    const triggered = makeBundle({
      deviceConfig: { has5gNr: true, hasEmptyDsdsSlot: true, rawValues: {} },
    });
    triggered.batteryStats.summary.cellularOosPct = 11.8;
    const f = runDiagnostics(triggered, null).find((x) => x.id === 'radio-config-hints');
    expect(f?.severity).toBe('info');
    expect(f?.evidence).toContain('5G');
    expect(f?.evidence).toContain('DSDS');
    expect(f?.evidence).toContain('11.8%');
  });
});
