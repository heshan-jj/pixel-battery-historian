import { formatUid } from '../parsers/textUtils';
import type { Finding, ParsedBundle, WindowForensicsResult } from '../types/battery';
import { countOverlappingIntervals } from './windowForensics';

function formatDurationShort(ms: number): string {
  const totalMin = Math.round(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function isGmsUid(uid: string, uidPackages: Record<string, string[]>): boolean {
  if (uidPackages[uid]?.includes('com.google.android.gms')) return true;
  if (/^u0a\d+$/.test(uid)) {
    const numericUid = String(10000 + Number(uid.slice(3)));
    if (uidPackages[numericUid]?.includes('com.google.android.gms')) return true;
  }
  return false;
}

/** Runs all 8 automated battery diagnostics against a parsed dump bundle. */
export function runDiagnostics(
  bundle: ParsedBundle,
  overnight: WindowForensicsResult | null,
): Finding[] {
  const findings: Finding[] = [];
  const { summary, partialWakeLocks, history } = bundle.batteryStats;

  // 1. High Idle Drain
  if (overnight?.pctPerHour !== undefined && overnight.pctPerHour > 1.0) {
    const parts = [
      `${overnight.pctPerHour.toFixed(2)}%/hr`,
      overnight.avgMa !== undefined ? `${overnight.avgMa.toFixed(1)} mA` : 'avg current n/a',
    ];
    if (overnight.levelDelta !== undefined) parts.push(`${overnight.levelDelta}% dropped`);
    if (overnight.chargeDeltaMah !== undefined) parts.push(`${overnight.chargeDeltaMah} mAh`);
    parts.push(`over ${formatDurationShort(overnight.durationMs)}`);

    findings.push({
      id: 'high-idle-drain',
      severity: 'critical',
      title: 'High overnight idle drain',
      evidence: `Overnight idle drain measured ${parts.join(', ')} (threshold: > 1.0%/hr).`,
      recommendation:
        'Review modem/cellular wakeups, background wakelock pollers, and screen-waker findings below for the primary drain source.',
    });
  }

  // 2. Modem / Cellular Heartbeat Loop
  if (overnight && overnight.durationMs > 0) {
    const mobileRadioRatio = overnight.stateDurationsMs.mobile_radio / overnight.durationMs;
    const wifiRatio = overnight.stateDurationsMs.wifi_connected / overnight.durationMs;
    const highRadio = mobileRadioRatio > 0.4;
    const fastGcm =
      overnight.gcmReadMedianSec !== undefined &&
      overnight.gcmReadMedianSec < 300 &&
      overnight.gcmReadCount >= 5;
    const fastCp2ap =
      overnight.cp2apMedianSec !== undefined &&
      overnight.cp2apMedianSec < 300 &&
      overnight.cp2apCount >= 5;
    const serverHbFast =
      bundle.gcm?.serverHbMedianIntervalSec !== undefined &&
      bundle.gcm.serverHbMedianIntervalSec < 300;

    if ((highRadio || fastGcm || fastCp2ap) && (wifiRatio < 0.2 || serverHbFast)) {
      const triggers: string[] = [];
      if (highRadio) triggers.push(`mobile radio active ${(mobileRadioRatio * 100).toFixed(1)}%`);
      if (fastGcm) {
        triggers.push(
          `GCM_READ median ${Math.round(overnight.gcmReadMedianSec!)}s (${overnight.gcmReadCount} locks)`,
        );
      }
      if (fastCp2ap) {
        triggers.push(
          `cp2ap_wakeup median ${Math.round(overnight.cp2apMedianSec!)}s (${overnight.cp2apCount} wakes)`,
        );
      }
      const context: string[] = [];
      if (wifiRatio < 0.2) context.push(`Wi-Fi connected ${(wifiRatio * 100).toFixed(1)}%`);
      if (serverHbFast) {
        context.push(
          `GCM server HB median ${Math.round(bundle.gcm!.serverHbMedianIntervalSec!)}s`,
        );
      }

      findings.push({
        id: 'modem-heartbeat-loop',
        severity: 'critical',
        title: 'Modem / cellular heartbeat loop',
        evidence: `${triggers.join('; ')} while ${context.join('; ')}.`,
        recommendation:
          'Check cellular signal stability and Wi-Fi overnight connectivity; frequent FCM/carrier heartbeat drops keep the cellular radio in high-power tail states.',
      });
    }
  }

  // 3. Stopped-App HIGH-Priority Push Spam
  const spam = (bundle.gcm?.stoppedAppHighPriSpam ?? [])
    .filter((entry) => entry.count >= 3)
    .sort((a, b) => b.count - a.count || a.pkg.localeCompare(b.pkg));
  if (spam.length > 0) {
    const summaryText = spam
      .slice(0, 5)
      .map((s) => `${s.pkg} (${s.count})`)
      .join(', ');
    findings.push({
      id: 'stopped-app-push-spam',
      severity: 'warning',
      title: 'Stopped-app HIGH-priority push spam',
      evidence: `FCM failed to deliver HIGH-priority broadcasts to stopped packages: ${summaryText}.`,
      recommendation:
        'Open, disable notifications, or uninstall the listed apps if they were force-stopped or restricted so they stop waking the device for undeliverable pushes.',
    });
  }

  // 4. Screen-Waker App
  if (overnight) {
    const screenWakers = overnight.screenWakes.filter((sw) => sw.count >= 5);
    if (screenWakers.length > 0) {
      const top = screenWakers
        .slice(0, 5)
        .map((sw) => `${formatUid(sw.uid, bundle.uidPackages)} ${sw.name} (${sw.count}x)`)
        .join(', ');
      findings.push({
        id: 'screen-waker',
        severity: 'warning',
        title: 'Repeated overnight screen wakes',
        evidence: `Screen-wake tags firing >= 5 times overnight: ${top}.`,
        recommendation:
          'Disable wake-screen notifications or restrict background activity for the listed apps.',
      });
    }
  }

  // 5. Frequent Overnight Poller
  if (overnight) {
    const totalsByUid = new Map<string, number>();
    for (const wl of overnight.wakeLocks) {
      if (!wl.uid.startsWith('u0a') || isGmsUid(wl.uid, bundle.uidPackages)) continue;
      totalsByUid.set(wl.uid, (totalsByUid.get(wl.uid) ?? 0) + wl.count);
    }
    const pollers = [...totalsByUid.entries()]
      .filter(([, count]) => count > 20)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (pollers.length > 0) {
      const top = pollers
        .slice(0, 5)
        .map(([uid, count]) => `${formatUid(uid, bundle.uidPackages)} (${count} locks)`)
        .join(', ');
      findings.push({
        id: 'overnight-poller',
        severity: 'warning',
        title: 'Frequent overnight wakelock poller',
        evidence: `Non-GMS user apps acquiring > 20 wake_locks overnight: ${top}.`,
        recommendation:
          'Set battery usage to Restricted for the listed apps or inspect their scheduled jobs and push behavior.',
      });
    }
  }

  // 6. Disconnected Wi-Fi Scan Waste
  if (summary.wifiDisconnPct > 70) {
    const globalWifiMah = summary.globalScreenOffWifiMah ?? 0;
    const wifiDrainMah = summary.wifiDrainMah ?? 0;
    let wifiConnMgrCount = 0;
    let wifiScanCount = 0;
    if (overnight) {
      for (const wl of overnight.wakeLocks) {
        if (wl.name.includes('WifiConnectivityManager')) wifiConnMgrCount += wl.count;
      }
      wifiScanCount = countOverlappingIntervals(
        history.intervals.wifi_scan,
        overnight.startTs,
        overnight.endTs,
      );
    }

    const reasons: string[] = [];
    if (globalWifiMah > 50) reasons.push(`screen-off Wi-Fi drain ${globalWifiMah.toFixed(1)} mAh`);
    if (wifiDrainMah > 50) reasons.push(`total Wi-Fi drain ${wifiDrainMah.toFixed(1)} mAh`);
    if (wifiConnMgrCount > 15) {
      reasons.push(`${wifiConnMgrCount} WifiConnectivityManager wake_locks overnight`);
    }
    if (wifiScanCount > 15) reasons.push(`${wifiScanCount} wifi_scan intervals overnight`);

    if (reasons.length > 0) {
      findings.push({
        id: 'wifi-scan-waste',
        severity: 'warning',
        title: 'Disconnected Wi-Fi scan waste',
        evidence: `Wi-Fi was disconnected ${summary.wifiDisconnPct.toFixed(1)}% of the time with ${reasons.join(', ')}.`,
        recommendation:
          'Disable Wi-Fi scanning in Location services or turn off Wi-Fi when out of range of saved networks.',
      });
    }
  }

  // 7. Stale / Leaked BatteryStats Partial Wakelock
  if (summary.screenOffMs > 0) {
    const powerRefZero =
      bundle.power?.suspendBlockers.some(
        (b) => b.name === 'PowerManagerService.WakeLocks' && b.refCount === 0,
      ) ?? false;
    const overnightAwakeRatio =
      overnight && overnight.durationMs > 0
        ? overnight.stateDurationsMs.running / overnight.durationMs
        : undefined;
    const summaryAwakeRatio = summary.screenOffUptimeMs / summary.screenOffMs;
    const lowCpuAwake =
      (overnightAwakeRatio !== undefined && overnightAwakeRatio < 0.2) ||
      (!bundle.power && summaryAwakeRatio < 0.2);

    if (powerRefZero || lowCpuAwake) {
      const staleLocks = partialWakeLocks.filter(
        (wl) => wl.runningForMs !== undefined && wl.runningForMs >= 0.9 * summary.screenOffMs,
      );
      if (staleLocks.length > 0) {
        const lockList = staleLocks
          .map((wl) => {
            const pct = ((wl.runningForMs! / summary.screenOffMs) * 100).toFixed(0);
            const owner = wl.uid ? `${formatUid(wl.uid, bundle.uidPackages)} ` : '';
            return `${owner}${wl.name} (${formatDurationShort(wl.runningForMs!)}, ${pct}% of screen-off)`;
          })
          .join(', ');
        const proof: string[] = [];
        if (powerRefZero) proof.push('power.txt shows PowerManagerService.WakeLocks: ref count=0');
        if (overnightAwakeRatio !== undefined && overnightAwakeRatio < 0.2) {
          proof.push(`overnight CPU awake was ${(overnightAwakeRatio * 100).toFixed(1)}%`);
        } else if (!bundle.power && summaryAwakeRatio < 0.2) {
          proof.push(`screen-off CPU awake was ${(summaryAwakeRatio * 100).toFixed(1)}%`);
        }

        findings.push({
          id: 'stale-wakelock-timer',
          severity: 'info',
          title: 'Stale BatteryStats wakelock timer leak',
          evidence: `Detected stale BatteryStats timer leak (not an active CPU hold): ${lockList}; ${proof.join(' and ')}.`,
          recommendation:
            'This is a stale BatteryStats timer leak rather than an active CPU blocker. Reboot the device to clear the leaked accounting timer.',
        });
      }
    }
  }

  // 8. Radio / SIM Config Hints
  const radioHints: string[] = [];
  const radioRecs: string[] = [];
  if (bundle.deviceConfig?.has5gNr) {
    radioHints.push('5G NR preferred network mode is enabled');
    radioRecs.push('test LTE-only mode if 5G coverage is weak');
  }
  if (bundle.deviceConfig?.hasEmptyDsdsSlot) {
    radioHints.push('DSDS dual-SIM mode is active with an empty/unknown slot');
    radioRecs.push('disable the unused SIM slot if not needed');
  }
  if (summary.cellularOosPct > 5) {
    radioHints.push(`cellular out-of-service time was ${summary.cellularOosPct.toFixed(1)}%`);
    radioRecs.push('use Wi-Fi Calling or Airplane mode in dead zones to curb cell searches');
  }
  if (radioHints.length > 0) {
    findings.push({
      id: 'radio-config-hints',
      severity: 'info',
      title: 'Radio and SIM configuration hints',
      evidence: `${radioHints.join('; ')}.`,
      recommendation: `Consider these low-risk checks: ${radioRecs.join('; ')}.`,
    });
  }

  return findings;
}
