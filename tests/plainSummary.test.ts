import { describe, it, expect } from 'vitest';
import {
  resolveFriendlyAppName,
  resolveFriendlyPackageName,
} from '../src/analysis/friendlyApps';
import {
  buildBatteryStory,
  buildCategoryBreakdown,
  buildTopAppsStats,
  toPlainActionCards,
} from '../src/analysis/plainSummary';
import { getDemoFiles } from '../src/data/demoCapture';
import { parseBundle } from '../src/parsers/index';
import { computeWindowForensics } from '../src/analysis/windowForensics';
import type { ParsedBundle, UidPowerComponents, WindowForensicsResult } from '../src/types/battery';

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

function makeMinimalBundle(): ParsedBundle {
  return {
    loadedFiles: [{ name: 'batterystats.txt', kind: 'batterystats', sizeBytes: 100 }],
    uidPackages: {
      u0a290: ['com.instagram.android'],
      u0a456: ['com.zhiliaoapp.musically'],
      u0a285: ['com.whatsapp'],
      u0a169: ['com.android.vending'],
      u0a999: ['com.acme.sleep_tracker.android'],
    },
    batteryStats: {
      history: {
        startTs: 0,
        endTs: 0,
        samples: [],
        intervals: {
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
        },
        topAppIntervals: [],
        events: [],
        traceLines: [],
      },
      dailyIdle: [],
      summary: {
        learnedCapacityMah: 4178,
        timeOnBatteryMs: 18 * 3600_000,
        timeOnBatteryUptimeMs: 6 * 3600_000,
        screenOffMs: 14 * 3600_000,
        screenOffUptimeMs: 2 * 3600_000,
        screenOnMs: 4 * 3600_000,
        dischargeMah: 3000,
        screenOffDischargeMah: 1200,
        screenOnDischargeMah: 1800,
        totalPartialWakelockMs: 0,
        cellularActiveMs: 0,
        cellularDrainMah: 600,
        cellularOosMs: 0,
        cellularOosPct: 0,
        cellularRxBytes: 0,
        cellularTxBytes: 0,
        wifiScanMs: 0,
        wifiIdleMs: 0,
        wifiDrainMah: 100,
        wifiDisconnPct: 80,
      },
      uids: [
        {
          uid: 'u0a290',
          totalMah: 500,
          screenOffMah: 150,
          components: { ...emptyComponents(), screen: 100, cpu: 100, mobile_radio: 200, audio: 60, video: 40 },
          screenOffComponents: { ...emptyComponents(), cpu: 20, mobile_radio: 130 },
          mobileRxBytes: 0,
          mobileTxBytes: 0,
          mobileRxPackets: 0,
          mobileTxPackets: 0,
          wifiRxBytes: 0,
          wifiTxBytes: 0,
          wakeLocks: [],
          jobs: [],
        },
        {
          uid: 'u0a456',
          totalMah: 300,
          screenOffMah: 210,
          components: { ...emptyComponents(), screen: 40, cpu: 60, mobile_radio: 180, wakelock: 20 },
          screenOffComponents: { ...emptyComponents(), mobile_radio: 190, wakelock: 20 },
          mobileRxBytes: 0,
          mobileTxBytes: 0,
          mobileRxPackets: 0,
          mobileTxPackets: 0,
          wifiRxBytes: 0,
          wifiTxBytes: 0,
          wakeLocks: [],
          jobs: [],
        },
      ],
      kernelWakeLocks: [],
      partialWakeLocks: [],
      wakeupReasons: [],
      scrapedUidPackages: {},
    },
    battery: { level: 30, health: 'Good', tempC: 31.2 },
    overnightWindow: null,
    findings: [],
  };
}

function makeOvernight(pctPerHour: number, levelDelta: number): WindowForensicsResult {
  return {
    startTs: 1_700_000_000_000,
    endTs: 1_700_000_000_000 + 6 * 3600_000,
    durationMs: 6 * 3600_000,
    levelStart: 44,
    levelEnd: 44 - levelDelta,
    levelDelta,
    chargeDeltaMah: levelDelta * 42,
    pctPerHour,
    avgMa: Math.round((levelDelta * 42) / 6),
    stateDurationsMs: {
      screen: 0,
      running: 18 * 60_000,
      doze: 5.5 * 3600_000,
      power_save: 6 * 3600_000,
      mobile_radio: 4.5 * 3600_000,
      cellular_high_tx_power: 3 * 3600_000,
      wifi_connected: 0,
      wifi_scan: 0,
      audio: 0,
      sensor: 0,
      plugged: 0,
    },
    cp2apCount: 250,
    gcmReadCount: 180,
    cp2apMedianSec: 95,
    gcmReadMedianSec: 121.6,
    wakeReasons: [],
    wakeLocks: [{ uid: 'u0a322', name: 'PendingIntentClient', count: 50 }],
    jobs: [],
    fgs: [],
    tmpWhitelists: [],
    screenWakes: [{ uid: 'u0a291', name: 'snapchat:screenwaker', count: 11 }],
    topApps: [],
    events: [],
    traceLines: [],
  };
}

describe('resolveFriendlyAppName', () => {
  it('resolves curated popular packages, system UIDs, and unknown fallback names cleanly', () => {
    const map: Record<string, string[]> = {
      u0a456: ['com.zhiliaoapp.musically'],
      u0a169: ['com.android.vending'],
      u0a999: ['com.acme.sleep_tracker.android'],
    };

    expect(resolveFriendlyAppName('u0a456', map)).toEqual({
      name: 'TikTok',
      packageName: 'com.zhiliaoapp.musically',
      isSystem: false,
    });
    expect(resolveFriendlyAppName('u0a169', map).name).toBe('Google Play Store');
    expect(resolveFriendlyAppName('1000', map)).toEqual({
      name: 'Android System',
      isSystem: true,
    });
    expect(resolveFriendlyAppName('-5', map)).toEqual({
      name: 'Mobile Network / Tethering',
      isSystem: true,
    });
    expect(resolveFriendlyAppName('u0a999', map).name).toBe('Sleep Tracker');
    expect(resolveFriendlyAppName('u0a777', map).name).toBe('App u0a777');
    expect(resolveFriendlyPackageName('com.ezviz')).toBe('EZVIZ');
  });
});

describe('buildBatteryStory', () => {
  it('classifies critical, warn, ok, and null overnight states without inventing Pixel-8-only health %', () => {
    const bundle = makeMinimalBundle();
    const crit = buildBatteryStory(bundle, makeOvernight(2.14, 13));
    expect(crit.tone).toBe('critical');
    expect(crit.headline).toMatch(/2\.1%\/hr/);
    expect(crit.metrics.healthLabel).toContain('4,178 mAh');
    expect(crit.metrics.healthLabel).toContain('Good');
    expect(crit.metrics.healthLabel).not.toContain('%');

    const warn = buildBatteryStory(bundle, makeOvernight(1.25, 8));
    expect(warn.tone).toBe('warn');

    const ok = buildBatteryStory(bundle, makeOvernight(0.55, 3));
    expect(ok.tone).toBe('ok');

    const none = buildBatteryStory(bundle, null);
    expect(none.tone).toBe('ok');
    expect(none.metrics.overnightLabel).toMatch(/No 2h\+/i);
  });
});

describe('buildCategoryBreakdown', () => {
  it('aggregates 5 human categories using summary cellular/wifi floors and handles empty data', () => {
    const bundle = makeMinimalBundle();
    const rows = buildCategoryBreakdown(bundle);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));

    // mobile_radio sum is 380, cellularDrainMah is 600 -> uses 600
    expect(byId.mobile.mah).toBe(600);
    expect(byId.screen.mah).toBe(140);
    expect(byId.processing.mah).toBe(180);
    expect(byId.media.mah).toBe(100);
    // wifi sum is 0, wifiDrainMah is 100 -> uses 100
    expect(byId.wifi_loc.mah).toBe(100);
    expect(rows.reduce((s, r) => s + r.pct, 0)).toBeCloseTo(100, 0);

    const empty = makeMinimalBundle();
    empty.batteryStats.uids = [];
    empty.batteryStats.summary.cellularDrainMah = 0;
    empty.batteryStats.summary.wifiDrainMah = 0;
    expect(buildCategoryBreakdown(empty)).toEqual([]);
  });
});

describe('buildTopAppsStats', () => {
  it('ranks by all vs background drain and avoids NaN on zero totals', () => {
    const bundle = makeMinimalBundle();
    const all = buildTopAppsStats(bundle, 'all');
    expect(all[0].name).toBe('Instagram');
    expect(all[0].activeMah).toBe(350);
    expect(all[0].backgroundMah).toBe(150);
    expect(all[0].sharePct).toBeCloseTo(62.5, 1);

    const bg = buildTopAppsStats(bundle, 'background');
    expect(bg[0].name).toBe('TikTok');
    expect(bg[0].backgroundRatio).toBeCloseTo(0.7, 2);

    const empty = makeMinimalBundle();
    empty.batteryStats.uids = [];
    expect(buildTopAppsStats(empty, 'all')).toEqual([]);
  });
});

describe('toPlainActionCards', () => {
  it('maps findings to plain-English copy and accurate Advanced target tabs', () => {
    const bundle = makeMinimalBundle();
    bundle.findings = [
      { id: 'high-idle-drain', severity: 'critical', title: 'High overnight idle drain', evidence: '2.1%/hr', recommendation: 'Check wakeups' },
      { id: 'modem-heartbeat-loop', severity: 'critical', title: 'Modem loop', evidence: '121s', recommendation: 'Use Wi-Fi' },
      { id: 'stopped-app-push-spam', severity: 'warning', title: 'Push spam', evidence: 'com.ezviz (10x)', recommendation: 'Disable in app' },
      { id: 'screen-waker', severity: 'warning', title: 'Screen wakes', evidence: 'snapchat:screenwaker', recommendation: 'Disable wake screen' },
      { id: 'stale-wakelock-timer', severity: 'info', title: 'Stale AudioMix', evidence: 'runningForMs', recommendation: 'Reboot' },
    ];
    const noGcmCards = toPlainActionCards(bundle, makeOvernight(2.1, 13));
    const modemNoGcm = noGcmCards.find((c) => c.id === 'modem-heartbeat-loop');
    expect(modemNoGcm?.targetTab).toBe('window');

    bundle.gcm = {
      wifiIntervalsMs: [830000],
      serverHbTimestamps: [],
      serverHbMedianIntervalSec: 121.6,
      hourlySummary: [],
      incidents: [],
      stoppedAppHighPriSpam: [{ pkg: 'com.ezviz', count: 10 }],
    };
    const withGcmCards = toPlainActionCards(bundle, makeOvernight(2.1, 13));
    expect(withGcmCards.find((c) => c.id === 'modem-heartbeat-loop')?.targetTab).toBe('gcm');
    expect(withGcmCards.find((c) => c.id === 'stopped-app-push-spam')?.plainSummary).toContain('EZVIZ');
    expect(withGcmCards.find((c) => c.id === 'screen-waker')?.title).toContain('Snapchat');
    expect(withGcmCards.find((c) => c.id === 'stale-wakelock-timer')?.targetTab).toBe('wakelocks');
  });

  it('derives stale-wakelock-timer lock name and actual asleep % instead of hardcoding AudioMix/94%', () => {
    const bundle = makeMinimalBundle();
    bundle.batteryStats.partialWakeLocks = [
      { uid: 'u0a285', name: 'SyncLoop', durationMs: 13 * 3600_000, count: 0, runningForMs: 13.5 * 3600_000 },
    ];
    bundle.findings = [
      { id: 'stale-wakelock-timer', severity: 'info', title: 'Stale timer', evidence: 'SyncLoop running for 13.5h', recommendation: 'Reboot' },
    ];
    const overnight = makeOvernight(1.2, 7);
    // 18% CPU awake -> 82% asleep
    overnight.stateDurationsMs.running = 0.18 * overnight.durationMs;
    const cards = toPlainActionCards(bundle, overnight);
    const stale = cards[0];
    expect(stale.plainSummary).toContain('SyncLoop');
    expect(stale.plainSummary).toContain('82%');
    expect(stale.plainSummary).not.toContain('94%');
    expect(stale.plainSummary.toLowerCase()).not.toContain('audio');
  });

  it('aggregates overnight-poller counts per UID and excludes GMS keyed under numeric UID', () => {
    const bundle = makeMinimalBundle();
    bundle.uidPackages = {
      '10137': ['com.google.android.gms'],
      u0a290: ['com.instagram.android'],
      u0a322: ['com.life360.android.safetymapd'],
    };
    bundle.findings = [
      { id: 'overnight-poller', severity: 'warning', title: 'Frequent poller', evidence: 'Life360', recommendation: 'Restrict' },
    ];
    const overnight = makeOvernight(1.5, 9);
    overnight.wakeLocks = [
      { uid: 'u0a137', name: 'GCM_READ', count: 60 }, // GMS (numeric-keyed) must be ignored
      { uid: 'u0a290', name: 'SingleTag', count: 15 }, // 15 total
      { uid: 'u0a322', name: 'TagA', count: 10 },
      { uid: 'u0a322', name: 'TagB', count: 10 },
      { uid: 'u0a322', name: 'TagC', count: 10 }, // 30 total -> true top poller!
    ];
    const cards = toPlainActionCards(bundle, overnight);
    expect(cards[0].title).toContain('Life360');
    expect(cards[0].plainSummary).toContain('30 times');
  });

  it('tailors radio-config-hints actionStep to only the conditions that actually triggered', () => {
    const bundle = makeMinimalBundle();
    bundle.batteryStats.summary.cellularOosPct = 12.5;
    bundle.deviceConfig = {
      has5gNr: false,
      hasEmptyDsdsSlot: false,
      rawValues: {},
    };
    bundle.findings = [
      { id: 'radio-config-hints', severity: 'info', title: 'Radio hints', evidence: '12.5% OOS', recommendation: 'Check signal' },
    ];
    const cards = toPlainActionCards(bundle, null);
    expect(cards[0].actionStep).not.toMatch(/5G/i);
    expect(cards[0].actionStep).not.toMatch(/second SIM/i);
    expect(cards[0].actionStep).toMatch(/signal|Wi-Fi Calling|Airplane/i);
  });
});

describe('getDemoFiles', () => {
  it('parses cleanly through real parseBundle with rich overnight, apps, categories, and zero personal IDs', () => {
    const files = getDemoFiles();
    expect(files.length).toBeGreaterThanOrEqual(7);
    const joined = files.map((f) => f.text).join('\n');
    expect(joined).not.toMatch(/39131FDJH009AF|Dialog|2402:4000/);

    const bundle = parseBundle(files);
    expect(bundle.overnightWindow).not.toBeNull();
    const overnightDurH = (bundle.overnightWindow!.end - bundle.overnightWindow!.start) / 3600_000;
    expect(overnightDurH).toBeGreaterThanOrEqual(4);

    const overnight = computeWindowForensics(
      bundle,
      bundle.overnightWindow!.start,
      bundle.overnightWindow!.end,
    );
    expect(buildCategoryBreakdown(bundle).length).toBeGreaterThanOrEqual(4);
    expect(buildTopAppsStats(bundle, 'all').length).toBeGreaterThanOrEqual(5);
    expect(toPlainActionCards(bundle, overnight).length).toBeGreaterThanOrEqual(5);
  });
});
