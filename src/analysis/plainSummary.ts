import type { ParsedBundle, WindowForensicsResult } from '../types/battery';
import { resolveFriendlyAppName, resolveFriendlyPackageName } from './friendlyApps';

export type AdvancedTabKey = 'overview' | 'window' | 'apps' | 'wakelocks' | 'gcm';

export interface BatteryStory {
  headline: string;
  subtext: string;
  tone: 'ok' | 'warn' | 'critical';
  metrics: {
    healthLabel: string;
    overnightLabel: string;
    screenTimeLabel: string;
    sleepShareLabel: string;
  };
}

export interface PowerCategoryRow {
  id: 'mobile' | 'screen' | 'processing' | 'media' | 'wifi_loc';
  label: string;
  mah: number;
  pct: number;
  colorVar: string;
}

export interface TopAppStatRow {
  uid: string;
  name: string;
  packageName?: string;
  isSystem: boolean;
  totalMah: number;
  activeMah: number;
  backgroundMah: number;
  displayMah: number;
  sharePct: number;
  backgroundRatio: number;
}

export interface PlainActionCard {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  plainSummary: string;
  actionStep: string;
  targetTab: AdvancedTabKey;
}

function formatHoursMinutes(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0m';
  const totalMin = Math.round(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function buildBatteryStory(
  bundle: ParsedBundle,
  overnight: WindowForensicsResult | null,
): BatteryStory {
  const { summary } = bundle.batteryStats;
  const capacity = summary.learnedCapacityMah ?? summary.estimatedCapacityMah;
  const healthText = bundle.battery?.health;

  let healthLabel = 'Not reported';
  if (capacity && healthText) {
    healthLabel = `${Math.round(capacity).toLocaleString('en-US')} mAh · ${healthText}`;
  } else if (capacity) {
    healthLabel = `${Math.round(capacity).toLocaleString('en-US')} mAh`;
  } else if (healthText) {
    healthLabel = healthText;
  }

  const screenTimeLabel = formatHoursMinutes(summary.screenOnMs);

  const onMah = summary.screenOnDischargeMah ?? 0;
  const offMah = summary.screenOffDischargeMah ?? 0;
  const totalSplit = onMah + offMah;
  const sleepShareLabel =
    totalSplit > 0
      ? `${Math.round((onMah / totalSplit) * 100)}% active · ${Math.round((offMah / totalSplit) * 100)}% asleep`
      : '—';

  const topBg = buildTopAppsStats(bundle, 'background')[0];
  const hasModemLoop = bundle.findings.some((f) => f.id === 'modem-heartbeat-loop');

  if (overnight && overnight.pctPerHour !== undefined) {
    const rate = overnight.pctPerHour;
    const rateStr = `${rate.toFixed(1)}%/hr`;
    const dropPart =
      overnight.levelDelta !== undefined ? `-${overnight.levelDelta}% (${rateStr})` : rateStr;
    const overnightLabel = dropPart;

    const causes: string[] = [];
    if (hasModemLoop) causes.push('frequent mobile signal wakeups');
    if (topBg && topBg.backgroundMah >= 20) causes.push(`${topBg.name} in the background`);
    const causeSuffix =
      causes.length > 0 ? ` — driven mostly by ${causes.join(' and ')}.` : '.';

    if (rate > 1.5) {
      return {
        headline: `Heavy overnight battery drain (${rateStr})`,
        subtext: `Your phone lost ${overnight.levelDelta ?? '?'}% over ${formatHoursMinutes(overnight.durationMs)} while asleep — about ${Math.max(2, Math.round(rate / 0.6))}× normal standby drain${causeSuffix}`,
        tone: 'critical',
        metrics: { healthLabel, overnightLabel, screenTimeLabel, sleepShareLabel },
      };
    }
    if (rate > 1.0) {
      return {
        headline: `Moderate overnight drain (${rateStr})`,
        subtext: `Your phone lost ${overnight.levelDelta ?? '?'}% over ${formatHoursMinutes(overnight.durationMs)} while asleep — slightly above the healthy <1%/hr range${causeSuffix}`,
        tone: 'warn',
        metrics: { healthLabel, overnightLabel, screenTimeLabel, sleepShareLabel },
      };
    }
    return {
      headline: `Overnight battery drain looks healthy (${rateStr})`,
      subtext: `Your phone only lost ${overnight.levelDelta ?? 0}% over ${formatHoursMinutes(overnight.durationMs)} of sleep. Standby efficiency is in good shape.`,
      tone: 'ok',
      metrics: { healthLabel, overnightLabel, screenTimeLabel, sleepShareLabel },
    };
  }

  const hasCritical = bundle.findings.some((f) => f.severity === 'critical');
  const hasWarn = bundle.findings.some((f) => f.severity === 'warning');
  const topAll = buildTopAppsStats(bundle, 'all')[0];
  return {
    headline: topAll
      ? `${topAll.name} used the most battery (${Math.round(topAll.sharePct)}% of app power)`
      : 'Battery report loaded',
    subtext:
      totalSplit > 0
        ? `Across ${formatHoursMinutes(summary.timeOnBatteryMs)} on battery, ${Math.round((offMah / totalSplit) * 100)}% of discharge happened with the screen off.`
        : 'Switch to Advanced View anytime to inspect the full minute-by-minute timeline.',
    tone: hasCritical ? 'critical' : hasWarn ? 'warn' : 'ok',
    metrics: {
      healthLabel,
      overnightLabel: 'No 2h+ sleep span',
      screenTimeLabel,
      sleepShareLabel,
    },
  };
}

export function buildCategoryBreakdown(bundle: ParsedBundle): PowerCategoryRow[] {
  const { uids, summary } = bundle.batteryStats;

  let uidMobile = 0;
  let screen = 0;
  let processing = 0;
  let media = 0;
  let uidWifi = 0;
  let locSensors = 0;

  for (const u of uids) {
    const c = u.components;
    uidMobile += c.mobile_radio;
    screen += c.screen;
    processing += c.cpu + c.gpu + c.wakelock;
    media += c.camera + c.audio + c.video;
    uidWifi += c.wifi;
    locSensors += c.gnss + c.sensors;
  }

  const raw: Array<Omit<PowerCategoryRow, 'pct'>> = [
    {
      id: 'mobile',
      label: 'Mobile Signal',
      mah: Math.max(uidMobile, summary.cellularDrainMah ?? 0),
      colorVar: 'var(--cat-mobile)',
    },
    {
      id: 'processing',
      label: 'Apps & Processing',
      mah: processing,
      colorVar: 'var(--cat-processing)',
    },
    {
      id: 'screen',
      label: 'Screen & Display',
      mah: screen,
      colorVar: 'var(--cat-screen)',
    },
    {
      id: 'media',
      label: 'Camera, Audio & Video',
      mah: media,
      colorVar: 'var(--cat-media)',
    },
    {
      id: 'wifi_loc',
      label: 'Wi-Fi & Location',
      mah: Math.max(uidWifi, summary.wifiDrainMah ?? 0) + locSensors,
      colorVar: 'var(--cat-wifi)',
    },
  ];

  const nonZero = raw.filter((r) => r.mah > 0.05).sort((a, b) => b.mah - a.mah);
  const total = nonZero.reduce((sum, r) => sum + r.mah, 0);
  if (total <= 0) return [];

  return nonZero.map((r) => ({
    ...r,
    pct: (r.mah / total) * 100,
  }));
}

export function buildTopAppsStats(
  bundle: ParsedBundle,
  mode: 'all' | 'background',
): TopAppStatRow[] {
  const rows = bundle.batteryStats.uids
    .map((u) => {
      const info = resolveFriendlyAppName(u.uid, bundle.uidPackages);
      const totalMah = Math.max(0, u.totalMah);
      const backgroundMah = Math.max(0, u.screenOffMah);
      const activeMah = Math.max(0, totalMah - backgroundMah);
      const displayMah = mode === 'all' ? totalMah : backgroundMah;
      return {
        uid: u.uid,
        name: info.name,
        packageName: info.packageName,
        isSystem: info.isSystem,
        totalMah,
        activeMah,
        backgroundMah,
        displayMah,
        sharePct: 0,
        backgroundRatio: totalMah > 0 ? Math.min(1, backgroundMah / totalMah) : 0,
      };
    })
    .filter((r) => r.displayMah > 0.05)
    .sort((a, b) => b.displayMah - a.displayMah);

  const sumDisplay = rows.reduce((s, r) => s + r.displayMah, 0);
  if (sumDisplay <= 0) return [];

  return rows.map((r) => ({
    ...r,
    sharePct: (r.displayMah / sumDisplay) * 100,
  }));
}

export function toPlainActionCards(
  bundle: ParsedBundle,
  overnight: WindowForensicsResult | null,
): PlainActionCard[] {
  return bundle.findings.map((f): PlainActionCard => {
    switch (f.id) {
      case 'high-idle-drain': {
        const rate = overnight?.pctPerHour?.toFixed(1);
        const drop = overnight?.levelDelta;
        return {
          id: f.id,
          severity: f.severity,
          title: 'Too much battery lost while sleeping',
          plainSummary:
            rate && drop !== undefined
              ? `Your phone lost ${drop}% overnight (${rate}%/hr). Healthy standby drain is usually under 1%/hr.`
              : f.evidence,
          actionStep:
            'Address the mobile signal and background app items below to bring overnight loss under 5%.',
          targetTab: 'window',
        };
      }
      case 'modem-heartbeat-loop': {
        const mobPct =
          overnight && overnight.durationMs > 0
            ? Math.round((overnight.stateDurationsMs.mobile_radio / overnight.durationMs) * 100)
            : undefined;
        const sec = overnight?.gcmReadMedianSec ?? bundle.gcm?.serverHbMedianIntervalSec;
        return {
          id: f.id,
          severity: f.severity,
          title: 'Mobile data kept waking your phone all night',
          plainSummary:
            mobPct !== undefined && sec !== undefined
              ? `Without Wi-Fi, your cellular modem stayed active ${mobPct}% of the night receiving check-in pings every ~${Math.round(sec)}s.`
              : 'Your cellular connection kept waking the phone repeatedly while idle without Wi-Fi.',
          actionStep:
            'Keep Wi-Fi connected overnight, or turn on Airplane Mode (+ Wi-Fi if you still want messages) while sleeping.',
          targetTab: bundle.gcm ? 'gcm' : 'window',
        };
      }
      case 'stopped-app-push-spam': {
        const top = bundle.gcm?.stoppedAppHighPriSpam[0];
        const appName = top ? resolveFriendlyPackageName(top.pkg) : 'A closed app';
        return {
          id: f.id,
          severity: f.severity,
          title: `${appName} notifications are waking your phone`,
          plainSummary: top
            ? `${appName} received ${top.count} high-priority server alerts even while closed, waking your network radio each time.`
            : f.evidence,
          actionStep: `Open ${appName} and disable push/motion alerts inside its settings, or uninstall it if unused.`,
          targetTab: 'gcm',
        };
      }
      case 'screen-waker': {
        const topWake = overnight?.screenWakes[0];
        let appName = 'An app';
        if (topWake) {
          const resolved = resolveFriendlyAppName(topWake.uid, bundle.uidPackages);
          if (resolved.packageName || resolved.isSystem) {
            appName = resolved.name;
          } else {
            const prefix = topWake.name.split(':')[0]?.trim();
            appName = prefix ? resolveFriendlyPackageName(prefix) : resolved.name;
          }
        }
        return {
          id: f.id,
          severity: f.severity,
          title: `${appName} kept turning your screen on overnight`,
          plainSummary: topWake
            ? `${appName} lit up your screen ${topWake.count} times while you were asleep.`
            : f.evidence,
          actionStep: `In ${appName}'s notification settings, turn off "Wake Screen" and set its Android battery mode to Restricted.`,
          targetTab: 'window',
        };
      }
      case 'overnight-poller': {
        const isGmsUid = (uid: string): boolean => {
          const direct = bundle.uidPackages[uid] ?? [];
          if (direct.includes('com.google.android.gms')) return true;
          const m = /^u0a(\d+)$/.exec(uid);
          if (m) {
            const numeric = String(10000 + Number(m[1]));
            if ((bundle.uidPackages[numeric] ?? []).includes('com.google.android.gms')) return true;
          }
          return false;
        };
        const countsByUid = new Map<string, number>();
        for (const w of overnight?.wakeLocks ?? []) {
          if (!w.uid.startsWith('u0a') || isGmsUid(w.uid)) continue;
          countsByUid.set(w.uid, (countsByUid.get(w.uid) ?? 0) + w.count);
        }
        let topUid: string | null = null;
        let topCount = 0;
        for (const [uid, count] of countsByUid.entries()) {
          if (count > topCount) {
            topUid = uid;
            topCount = count;
          }
        }
        const appName = topUid
          ? resolveFriendlyAppName(topUid, bundle.uidPackages).name
          : 'A background app';
        return {
          id: f.id,
          severity: f.severity,
          title: `${appName} checked in repeatedly overnight`,
          plainSummary: topUid
            ? `${appName} woke your phone ${topCount} times during sleep to run background checks.`
            : f.evidence,
          actionStep: `Set ${appName} to Restricted battery usage (Settings → Apps → ${appName} → App battery usage) or disable its sleep/background tracking.`,
          targetTab: 'wakelocks',
        };
      }
      case 'wifi-scan-waste':
        return {
          id: f.id,
          severity: f.severity,
          title: 'Wi-Fi spent hours scanning with no network connected',
          plainSummary: `Wi-Fi was disconnected ${bundle.batteryStats.summary.wifiDisconnPct.toFixed(0)}% of the time but kept scanning in the background.`,
          actionStep:
            'Turn Wi-Fi off when away from known networks, and disable "Wi-Fi scanning" under Settings → Location → Location services.',
          targetTab: 'window',
        };
      case 'stale-wakelock-timer': {
        const { summary, partialWakeLocks } = bundle.batteryStats;
        const staleLocks = partialWakeLocks.filter(
          (w) =>
            w.runningForMs !== undefined &&
            summary.screenOffMs > 0 &&
            w.runningForMs >= 0.9 * summary.screenOffMs,
        );
        const lockNames = Array.from(new Set(staleLocks.map((w) => w.name))).slice(0, 2);
        let asleepPct: number | null = null;
        if (overnight && overnight.durationMs > 0) {
          asleepPct = Math.max(
            0,
            Math.min(100, Math.round((1 - overnight.stateDurationsMs.running / overnight.durationMs) * 100)),
          );
        } else if (summary.screenOffMs > 0) {
          asleepPct = Math.max(
            0,
            Math.min(100, Math.round((1 - summary.screenOffUptimeMs / summary.screenOffMs) * 100)),
          );
        }
        const plainSummary =
          lockNames.length > 0 && asleepPct !== null
            ? `Android reported a stuck timer (${lockNames.join(', ')}), but your CPU was actually asleep ${asleepPct}% of the time — this is a harmless stats glitch.`
            : f.evidence;
        return {
          id: f.id,
          severity: 'info',
          title: 'Stuck battery timer (not actually draining your CPU)',
          plainSummary,
          actionStep: 'Restart your phone once to clear the stuck battery counter.',
          targetTab: 'wakelocks',
        };
      }
      case 'radio-config-hints': {
        const steps: string[] = [];
        if (bundle.deviceConfig?.has5gNr) {
          steps.push('switch Preferred Network Type from 5G to LTE (4G) in SIM settings');
        }
        if (bundle.deviceConfig?.hasEmptyDsdsSlot) {
          steps.push('disable the unused second SIM slot');
        }
        if (bundle.batteryStats.summary.cellularOosPct > 5) {
          steps.push('enable Wi-Fi Calling or use Airplane Mode with Wi-Fi in weak-signal areas');
        }
        const actionStep =
          steps.length > 0
            ? `${steps[0][0].toUpperCase()}${steps[0].slice(1)}${steps.length > 1 ? `, and ${steps.slice(1).join(', ')}` : ''}.`
            : f.recommendation;
        return {
          id: f.id,
          severity: f.severity,
          title: 'Cellular settings can be tuned for better battery',
          plainSummary: f.evidence,
          actionStep,
          targetTab: bundle.deviceConfig ? 'gcm' : 'overview',
        };
      }
      default:
        return {
          id: f.id,
          severity: f.severity,
          title: f.title,
          plainSummary: f.evidence,
          actionStep: f.recommendation,
          targetTab: 'overview',
        };
    }
  });
}
