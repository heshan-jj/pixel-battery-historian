function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function buildDemoBatteryStats(): string {
  const lines: string[] = [
    'Battery History [Format: 2] (42% used, 1280KB used of 4096KB, 14200 strings using 910KB):',
    '  12-19 19:50:00.000 TIME: 2026-12-19-19-50-00',
    '  12-19 19:50:00.000 074 status=charging health=good plug=ac temp=348 volt=4210 charge=3120 +running +plugged phone_signal_strength=great +wifi wifi_suppl=completed',
    '  12-19 20:03:00.000 078 status=discharging plug=none temp=350 volt=4222 charge=3310 -plugged +screen +top=u0a290:"com.instagram.android" wifi_suppl=completed',
    '  12-19 20:32:00.000 071 charge=3010 +top=u0a456:"com.zhiliaoapp.musically" +audio',
    '  12-19 21:05:00.000 063 charge=2680 -audio -screen -running +power_save',
    '  12-19 22:15:00.000 058 charge=2460 +running +screen +top=u0a285:"com.whatsapp"',
    '  12-19 22:45:00.000 053 charge=2250 -screen -running',
    '  12-20 01:45:00.000 048 charge=2060 +running +screen +top=u0a290:"com.instagram.android" wifi_suppl=disconn +mobile_radio',
    '  12-20 02:05:00.000 044 charge=1950 -screen -running device_idle=full +power_save +mobile_radio +cellular_high_tx_power',
  ];

  // Generate 6.5h overnight (02:05 -> 08:35): 44% -> 30% with 2-min GCM heartbeats,
  // 6-min Life360 polls, and 11 brief 10s Snapchat screen wakes.
  const startMin = 2 * 60 + 5; // 02:05
  const endMin = 8 * 60 + 35; // 08:35
  const totalMin = endMin - startMin; // 390 min
  let snapCount = 0;

  for (let offset = 2; offset <= totalMin; offset += 2) {
    const absMin = startMin + offset;
    const hh = pad2(Math.floor(absMin / 60));
    const mm = pad2(absMin % 60);
    const frac = offset / totalMin;
    const lvl = Math.round(44 - frac * 14);
    const chg = Math.round(1950 - frac * 600);
    const lvlStr = String(lvl).padStart(3, '0');

    // 2-minute cellular modem wakeup + GCM_READ heartbeat
    lines.push(
      `  12-20 ${hh}:${mm}:00.000 ${lvlStr} charge=${chg} +running +mobile_radio +cellular_high_tx_power wake_reason=0:"399 cp2ap_wakeup"`,
    );
    lines.push(
      `  12-20 ${hh}:${mm}:00.120 ${lvlStr} +wake_lock=u0a137:"GCM_READ"`,
    );
    lines.push(
      `  12-20 ${hh}:${mm}:02.200 ${lvlStr} -running -cellular_high_tx_power`,
    );

    // Every 6 minutes: Life360 background poll
    if (offset % 6 === 0) {
      lines.push(
        `  12-20 ${hh}:${mm}:30.000 ${lvlStr} +running wake_reason=0:"299 rtc-alarm0" +wake_lock=u0a322:"PendingIntentClient" +sensor`,
      );
      lines.push(
        `  12-20 ${hh}:${mm}:33.500 ${lvlStr} -running -sensor`,
      );
    }

    // Every 24 minutes: disconnected Wi-Fi scan
    if (offset % 24 === 0) {
      lines.push(
        `  12-20 ${hh}:${mm}:40.000 ${lvlStr} +running +wifi_scan +wake_lock=1000:"*walarm*:WifiConnectivityManager Restart Scan"`,
      );
      lines.push(
        `  12-20 ${hh}:${mm}:42.000 ${lvlStr} -running -wifi_scan`,
      );
    }

    // ~11 brief 10s Snapchat screen wakes across the night
    if (offset % 34 === 0 && snapCount < 11) {
      snapCount++;
      lines.push(
        `  12-20 ${hh}:${mm}:45.000 ${lvlStr} +running +screen screenwake=u0a291:"snapchat:screenwaker" +top=u0a291:"com.snapchat.android"`,
      );
      lines.push(
        `  12-20 ${hh}:${mm}:55.000 ${lvlStr} -screen -running`,
      );
    }
  }

  // Morning active usage (08:38 -> 10:15): 30% -> 18%
  lines.push(
    '  12-20 08:38:00.000 030 charge=1350 +running +screen device_idle=off +top=u0a290:"com.instagram.android"',
    '  12-20 09:20:00.000 023 charge=1040 +top=u0a456:"com.zhiliaoapp.musically" +audio',
    '  12-20 09:50:00.000 020 charge=900 -audio +top=u0a285:"com.whatsapp"',
    '  12-20 10:15:00.000 018 charge=810 -screen -running -mobile_radio',
    '',
    'Daily stats:',
    '  Daily from 2026-12-15-01-00-00 to 2026-12-16-01-00-00:',
    '    Discharge step durations:',
    '        Discharge screen off device idle time: 2d 1h 0m 0s 0ms  (from 8 steps)',
    '  Daily from 2026-12-16-01-00-00 to 2026-12-17-01-00-00:',
    '    Discharge step durations:',
    '        Discharge screen off device idle time: 1d 18h 30m 0s 0ms  (from 7 steps)',
    '  Daily from 2026-12-17-01-00-00 to 2026-12-18-01-00-00:',
    '    Discharge step durations:',
    '        Discharge screen off device idle time: 2d 4h 10m 0s 0ms  (from 6 steps)',
    '  Daily from 2026-12-18-01-00-00 to 2026-12-19-01-00-00:',
    '    Discharge step durations:',
    '        Discharge screen off device idle time: 2d 6h 20m 0s 0ms  (from 5 steps)',
    '  Daily from 2026-12-19-01-00-00 to 2026-12-20-01-00-00:',
    '    Discharge step durations:',
    '        Discharge screen off device idle time: 1d 22h 40m 0s 0ms  (from 9 steps)',
    '',
    'Statistics since last charge:',
    '  Estimated battery capacity: 4220 mAh',
    '  Last learned battery capacity: 4240 mAh',
    '  Time on battery: 14h 12m 0s 0ms (91.2%) realtime, 4h 22m 0s 0ms (30.8%) uptime',
    '  Time on battery screen off: 10h 45m 0s 0ms (75.7%) realtime, 1h 12m 0s 0ms (11.2%) uptime',
    '  Discharge: 2500 mAh',
    '  Screen off discharge: 1120 mAh',
    '  Screen on discharge: 1380 mAh',
    '  Device deep doze discharge: 600 mAh',
    '  Start clock time: 2026-12-19-20-03-00',
    '  Screen on: 3h 27m 0s 0ms (24.3%) 48x',
    '  Total partial wakelock time: 10h 45m 0s 0ms',
    '  Cellular Statistics:',
    '     Cellular kernel active time: 9h 18m 0s 0ms (65.5%)',
    '     Cellular Battery drain: 780mAh',
    '     Cellular data received: 840.20MB',
    '     Cellular data sent: 94.10MB',
    '     Cellular Radio Access Technology:',
    '       oos 1h 15m 0s 0ms (8.8%)',
    '       lte 12h 57m 0s 0ms (91.2%)',
    '  Wifi Statistics:',
    '     WiFi Scan time:  19m 40s 0ms (2.3%)',
    '     WiFi Idle time:   8h 20m 0s 0ms (58.7%)',
    '     WiFi Battery drain: 88mAh',
    '     Wifi states:',
    '       disconn 11h 52m 0s 0ms (83.6%)',
    '       sta 2h 20m 0s 0ms (16.4%)',
    '  Estimated power use (mAh):',
    '    Capacity: 4220, Computed drain: 2500, actual drain: 2500',
    '    Global',
    '    mobile_radio: 780 apps: 690',
    '      (on battery, screen off/doze)',
    '      cpu: 142 apps: 155 duration: 1h 50m 0s 0ms',
    '      mobile_radio: 412 apps: 376',
    '      wifi: 64.2 apps: 11.4',
    '      wakelock: 42.0 apps: 42.0 duration: 1h 15m 0s 0ms',
    '  UID u0a290: 540 fg: 380 (1h 15m 0s 0ms) bg: 110 (45m 0s 0ms) cached: 50 (6h 0m 0s 0ms)',
    '      screen=92.0 cpu=108.0 audio=76.0 (55m 0s 0ms) video=38.0 (48m 0s 0ms) mobile_radio=214.0 wifi=4.0 GPU=8.0',
    '      (on battery, screen off/doze) cpu=14.0 cpu:bg=14.0 mobile_radio=126.0 mobile_radio:bg=82.0 mobile_radio:cached=44.0 wifi=2.0 GPU=1.0',
    '  UID u0a456: 342 fg: 205 (48m 0s 0ms) bg: 82 (15m 0s 0ms) cached: 55 (5h 0m 0s 0ms)',
    '      screen=46.0 cpu=58.0 audio=42.0 (35m 0s 0ms) video=14.0 (22m 0s 0ms) mobile_radio=152.0 wakelock=26.0 (5h 22m 0s 0ms) GPU=4.0',
    '      (on battery, screen off/doze) cpu=4.5 cpu:bg=4.5 mobile_radio=88.0 mobile_radio:bg=56.0 mobile_radio:cached=32.0 wakelock=21.0 (5h 22m 0s 0ms) GPU=0.5',
    '  UID u0a285: 184 fg: 64 (25m 0s 0ms) bg: 52 (1h 10m 0s 0ms) cached: 68 (9h 0m 0s 0ms)',
    '      screen=22.0 cpu=26.0 audio=8.0 (6m 0s 0ms) mobile_radio=98.0 wakelock=24.0 (5h 22m 0s 0ms) wifi=4.0 GPU=2.0',
    '      (on battery, screen off/doze) cpu=6.0 cpu:bg=6.0 mobile_radio=64.0 mobile_radio:bg=42.0 mobile_radio:cached=22.0 wakelock=20.0 (5h 22m 0s 0ms)',
    '  UID 1000: 158 bg: 158',
    '      cpu=142.0 mobile_radio=4.0 wifi=2.0 GPU=10.0',
    '      (on battery, screen off/doze) cpu=54.0 cpu:bg=54.0 GPU=4.0',
    '  UID u0a291: 116 fg: 32 (8m 0s 0ms) bg: 38 (28m 0s 0ms) cached: 46 (8h 0m 0s 0ms)',
    '      screen=18.0 cpu=22.0 camera=36.0 (2m 20s 0ms) mobile_radio=34.0 wakelock=4.0 (3m 10s 0ms) GPU=2.0',
    '      (on battery, screen off/doze) cpu=8.0 cpu:bg=8.0 camera=18.0 mobile_radio=22.0 wakelock=2.0 (2m 0s 0ms)',
    '  UID u0a137: 78 bg: 78',
    '      cpu=26.0 mobile_radio=44.0 gnss=4.0 (5m 0s 0ms) wifi=2.0 wakelock=2.0 (2m 0s 0ms)',
    '      (on battery, screen off/doze) cpu=12.0 mobile_radio=28.0 gnss=1.0 wifi=1.0',
    '  UID u0a322: 56 bg: 56',
    '      cpu=18.0 mobile_radio=22.0 gnss=10.0 (12m 0s 0ms) sensors=2.0 wakelock=4.0 (4m 20s 0ms)',
    '      (on battery, screen off/doze) cpu=12.0 mobile_radio=16.0 gnss=6.0 sensors=1.5 wakelock=3.5 (3m 50s 0ms)',
    '  All kernel wake locks:',
    '  Kernel Wake lock PowerManagerService.WakeLocks: 54m 12s 0ms (2410 times) realtime',
    '  Kernel Wake lock s5100_wake_lock: 31m 18s 0ms (4820 times) realtime',
    '  Kernel Wake lock rmnet16: 26m 42s 0ms (1890 times) realtime',
    '  Kernel Wake lock alarmtimer.1.auto: 11m 05s 0ms (340 times) realtime',
    '  All partial wake locks:',
    '  Wake lock u0a285 AudioMix: 5h 22m 30s 0ms (0 times) max=38700000 actual=38700000 (running for 38700000ms) realtime',
    '  Wake lock u0a456 AudioMix: 5h 22m 30s 0ms (0 times) max=38700000 actual=38700000 (running for 38700000ms) realtime',
    '  Wake lock u0a322 CollectionLib-SigCollector: 2m 15s 0ms (65 times) max=3500 actual=210000 realtime',
    '  Wake lock u0a291 *job*e/com.snapchat.android/androidx.work.impl.background.systemjob.SystemJobService: 1m 48s 0ms (42 times) max=40000 actual=160000 realtime',
    '  All wakeup reasons:',
    '  Wakeup reason 399 cp2ap_wakeup: 1h 52m 10s 0ms (610 times) realtime',
    '  Wakeup reason 299 rtc-alarm0: 14m 20s 0ms (240 times) realtime',
    '  Wakeup reason Abort: Device alarmtimer.1.auto failed to suspend: error -16: 28m 15s 0ms (210 times) realtime',
    '  u0a290:',
    '    Mobile network: 420.50MB received, 24.80MB sent (packets 310200 received, 84200 sent)',
    '    Wi-Fi network: 42.10MB received, 3.20MB sent (packets 31200 received, 9400 sent)',
    '  u0a456:',
    '    Mobile network: 310.20MB received, 18.40MB sent (packets 228100 received, 61400 sent)',
    '  u0a285:',
    '    Mobile network: 45.60MB received, 28.10MB sent (packets 42100 received, 38900 sent)',
  );

  return lines.join('\n');
}

const DEMO_PACKAGES = [
  'package:com.instagram.android uid:10290',
  'package:com.zhiliaoapp.musically uid:10456',
  'package:com.whatsapp uid:10285',
  'package:com.snapchat.android uid:10291',
  'package:com.google.android.gms uid:10137',
  'package:com.life360.android.safetymapd uid:10322',
  'package:com.ezviz uid:10410',
  'package:io.heckel.ntfy uid:10352',
].join('\n');

const DEMO_GCM = `SERVICE com.google.android.gms/.gcm.GcmService 1a2b3c4 pid=4200 user=0
  Client:
    connected=mtalk.google.com/2001:db8::bc,port=5228
    Heartbeat: alarm(03:00 initial: 190s)
    Adaptive Heartbeat type 0: false
    Adaptive Heartbeat type 1: true
    Network type: 1
    HB algorithm: FastSlowHeartbeatAlgorithm{interval_range: [110000, 1730000], heartbeat_interval: 830000, phase: 1}
    12-20 03:10:00.000 net=0: Received Server HB, interval received: 0
    12-20 03:12:01.600 net=0: Received Server HB, interval received: 0
    12-20 03:14:03.200 net=0: Received Server HB, interval received: 0
    12-20 03:16:04.800 net=0: Received Server HB, interval received: 0
    12-20 03:20:00.000 net=0: Failed to broadcast to stopped app com.ezviz (id=0:demo1 time=6ms priority=HIGH)
    12-20 03:24:00.000 net=0: Failed to broadcast to stopped app com.ezviz (id=0:demo2 time=5ms priority=HIGH)
    12-20 03:28:00.000 net=0: Failed to broadcast to stopped app com.ezviz (id=0:demo3 time=6ms priority=HIGH)
    12-20 03:32:00.000 net=0: Failed to broadcast to stopped app com.ezviz (id=0:demo4 time=7ms priority=HIGH)
    12-20 03:36:00.000 net=0: Failed to broadcast to stopped app com.ezviz (id=0:demo5 time=5ms priority=HIGH)
    12-20 03:40:00.000 net=0: Failed to broadcast to stopped app com.ezviz (id=0:demo6 time=6ms priority=HIGH)
    --- 24-Hour Hourly Activity & Anomaly Summary ---
    Hour (UTC)  | Conns | Drops | Primary Error               | HiPri | Delay | MaxLat | HB>2s
    12-19 20:00 |     6 |     6 | HEARTBEAT_ACK_TIMEOUT       |    18 |    18 |   940s |     0
    12-20 00:00 |     0 |     0 | NONE                        |    14 |    14 |    12s |     0
    --- Outage & Incident History (Last 10 Episodes) ---
    [INCIDENT #1] 12-19 20:15:00.000 UTC (Duration: 12s, RESOLVED)
      Root Failure: ERR_IO_RST_HB
      Network Path: WIFI(1) -> MOBILE(0)
`;

const DEMO_DEVICEIDLE = `  Settings:
    inactive_to=+10s0ms
  Idling history:
      deep-idle: -8h10m0s0ms
     deep-maint: -6h10m0s0ms
      deep-idle: -6h08m40s0ms
         normal: -1h37m0s0ms (unlocked)
  Whitelist user apps:
    io.heckel.ntfy
    com.akylas.enforcedoze
`;

const DEMO_POWER = `POWER MANAGER (dumpsys power)
  mWakefulness=Dozing
Wake Locks: size=1
  DOZE_WAKE_LOCK 'dream:doze' ACQ=-1m10s0ms (uid=1000)
Suspend Blockers: size=2
  PowerManagerService.WakeLocks: ref count=0 []
  PowerManagerService.Display: ref count=0 []
`;

const DEMO_BATTERY = `Current Battery Service state:
  AC powered: false
  USB powered: false
  Wireless powered: false
  Charge counter: 810000
  status: 3
  health: 2
  present: true
  level: 18
  scale: 100
  voltage: 3820
  temperature: 304
`;

const DEMO_DEVICE_CONFIG = `build_fingerprint=demo/pixel_demo/demo:15/AP4A.250105.002/1000000:user/release-keys
operator_alpha=,DemoLTE
network_type=Unknown,LTE
multisim_config=dsds
preferred_network_mode=27,27
wifi_scan_always_enabled=1
ble_scan_always_enabled=0
mobile_data_always_on=0
private_dns_mode=opportunistic
doze_always_on=0
doze_pulse_on_pick_up=1
doze_tap_gesture=0
adaptive_connectivity_enabled=1
`;

const DEMO_SENSORS = `SensorService Version: v1
Sensor List:
0x01010001) ICM45631 Accelerometer    | Invensense      | ver: 1
0x01010005) TMD3719 Ambient Light     | AMS             | ver: 1
0x0101000e) Significant Motion (wake-up) | Google       | ver: 1
`;

export function getDemoFiles(): Array<{ name: string; text: string }> {
  return [
    { name: 'batterystats.txt', text: buildDemoBatteryStats() },
    { name: 'packages.txt', text: DEMO_PACKAGES },
    { name: 'gcm.txt', text: DEMO_GCM },
    { name: 'deviceidle.txt', text: DEMO_DEVICEIDLE },
    { name: 'power.txt', text: DEMO_POWER },
    { name: 'battery.txt', text: DEMO_BATTERY },
    { name: 'device_config.txt', text: DEMO_DEVICE_CONFIG },
    { name: 'sensors.txt', text: DEMO_SENSORS },
  ];
}
