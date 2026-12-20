export const SYNTHETIC_BATTERYSTATS = `Battery History [Format: 2] (102% used, 4207KB used of 4096KB, 32766 strings using 2706KB):
  12-18 13:06:22.368 TIME: 2026-12-18-13-06-22
  12-18 13:06:22.368 064 status=charging health=good plug=ac temp=372 volt=4223 charge=2786 +running +wake_lock +screen +plugged phone_signal_strength=good +wifi +charging wifi_suppl=completed +cellular_high_tx_power +top=u0a456:"com.example.app"
  12-20 02:05:35.754 044 status=discharging plug=none temp=290 volt=3890 charge=1950 -screen -plugged -wifi -charging wifi_suppl=disconnected -wake_lock=1000:"deviceidle_going_idle" +mobile_radio device_idle=full +cellular_high_tx_power -top=u0a456:"com.example.app"
  12-20 03:32:34.344 041 charge=1890 +running +cellular_high_tx_power
  12-20 03:32:34.360 041 wake_reason=0:"399 cp2ap_wakeup"
  12-20 03:32:34.361 041 -mobile_radio -cellular_high_tx_power wakeupap=u0a137:""
  12-20 03:32:34.403 041 +wake_lock=u0a137:"GCM_READ" +mobile_radio +job=u0a456:"com.example.app/.SyncJob"
  12-20 03:32:45.147 041 +running +wake_lock=1000:"*alarm*:TIME_TICK" -sensor -mobile_radio wake_reason=0:"299 rtc-alarm0" -state=10137:"sensor:0x101000e"
  12-20 03:38:44.137 041 +running wake_reason=0:"299 rtc-alarm0" +tmpwhitelist=u0a153:"198ca9 TIME TRIGGER ALLOW IDLE ACTION/u0/0x6055" +fg=u0a153:"com.example.cam"
  12-20 07:11:45.276 033 charge=1520 +screen screenwake=u0a291:"com.example.social:screenwaker" display_state_changed=-1:"display=0 state=ON reason=DEFAULT_POLICY" +top=u0a291:"com.example.social"
  12-20 07:11:55.000 033 -screen -top=u0a291:"com.example.social"
  12-20 08:38:10.000 031 charge=1430 +screen +audio +sensor +wifi_scan +power_save
  12-20 10:42:17.528 019

Daily stats:
  Current start time: 2026-12-20-01-01-15
  Daily from 2026-12-19-01-03-47 to 2026-12-20-01-01-15:
    Discharge step durations:
        Discharge total time: 15h 52m 38s 600ms  (from 129 steps)
        Discharge screen off device idle time: 2d 6h 21m 12s 400ms  (from 3 steps)
        Discharge screen on time: 5h 2m 38s 300ms  (from 6 steps)

Statistics since last charge:
  Start clock time: 2026-12-18-13-06-22
  Estimated battery capacity: 4170 mAh
  Last learned battery capacity: 4178 mAh
  Time on battery: 18h 46m 20s 397ms (90.8%) realtime, 6h 32m 39s 217ms (34.9%) uptime
  Time on battery screen off: 15h 0m 2s 331ms (79.9%) realtime, 2h 46m 21s 168ms (14.8%) uptime
  Discharge: 4738 mAh
  Screen off discharge: 1684 mAh
  Screen on discharge: 3054 mAh
  Device deep doze discharge: 1770 mAh
  Total partial wakelock time: 15h 0m 2s 301ms
  Cellular Statistics:
     Cellular kernel active time: 12h 52m 15s 863ms (68.6%)
     Cellular Battery drain: 916mAh
     Cellular data received: 1.17GB
     Cellular data sent: 137.49MB
     Cellular Radio Access Technology:
       oos 2h 12m 33s 868ms (11.8%)
       lte 16h 33m 46s 289ms (88.2%)
  Wifi Statistics:
     WiFi Scan time:  23m 37s 238ms (2.1%)
     WiFi Idle time:   11h 46m 7s 645ms (62.7%)
     WiFi Battery drain: 102mAh
     Wifi states:
       disconn 16h 55m 10s 237ms (90.1%)
       sta 1h 51m 10s 160ms (9.9%)
  Estimated power use (mAh):
    Capacity: 4170, Computed drain: 4215, actual drain: 4215
    Global
    mobile_radio: 1054 apps: 934
      (on battery, screen off/doze)
      cpu: 205 apps: 231 duration: 3h 22m 52s 35ms
      mobile_radio: 514 apps: 468
      wifi: 75.6 apps: 10.6
      wakelock: 53.1 apps: 53.1 duration: 1h 51m 29s 132ms
    UID u0a456: 349 fg: 170 (38m 39s 623ms) bg: 89.4 (9m 35s 593ms) cached: 65.9 (6h 56m 43s 798ms)
      screen=23.8 cpu=49.1 mobile_radio=189 wifi=12.4 wakelock=34.1 (7h 4m 21s 415ms) camera=0.0 audio=1.2 video=0.5 GPU=2.73 gnss=0.8 sensors=0.4
      (on battery, screen off/doze) cpu=3.02 cpu:bg=3.02 mobile_radio=92.7 mobile_radio:bg=61.0 mobile_radio:cached=31.7 wifi=2.1 wakelock=25.0 (6h 11m 8s 183ms) GPU=0.539
  All kernel wake locks:
  Kernel Wake lock s5100_wake_lock: 37m 1s 235ms (6561 times) realtime
  All partial wake locks:
  Wake lock u0a285 AudioMix: 7h 14m 30s 58ms (0 times) max=54002331 actual=54002331 (running for 54002331ms) realtime
  All wakeup reasons:
  Wakeup reason 399 cp2ap_wakeup: 2h 35m 23s 478ms (1044 times) realtime

  u0a456:
    Mobile network: 854.96KB received, 120.50KB sent (packets 900 received, 450 sent)
    Wi-Fi network: 45.10MB received, 3.20MB sent (packets 12000 received, 6000 sent)
    Wake lock *job*/com.example.app/.SyncJob: 1m 12s 500ms (14 times) realtime
    Job com.example.app/.SyncJob: 1m 15s 0ms (14 times) realtime
`;

export const SYNTHETIC_PACKAGES = `Packages:
  Package [com.example.app] (1a2b3c4):
    package:com.example.app uid:10456
  Package [com.example.audio] (2b3c4d5):
    package:com.example.audio uid:10285
  Package [com.example.gcm] (3c4d5e6):
    package:com.example.gcm uid:10137
  Package [com.example.social] (4d5e6f7):
    package:com.example.social uid:10291
  Package [com.example.cam] (5e6f7a8):
    package:com.example.cam uid:10153
`;

export const SYNTHETIC_GCM = `SERVICE com.google.android.gms/.gcm.GcmService 3ac20c1 pid=23261 user=0
  Client:
    connected=mtalk.google.com/2001:db8::bc,port=5228
    Heartbeat: alarm(03:02 initial: 190s)
    Adaptive Heartbeat type 0: false
    Adaptive Heartbeat type 1: true
    HB algorithm: FastSlowHeartbeatAlgorithm{interval_range: [110000, 1730000], heartbeat_interval: 830000, phase: 1}
    12-20 10:10:58.783 net=0: Received Server HB, interval received: 0
    12-20 10:13:00.371 net=0: Received Server HB, interval received: 0
    12-20 10:24:40.603 net=0: Failed to broadcast to stopped app com.example.cam (id=1001 time=5ms priority=HIGH)
    12-20 10:25:40.603 net=0: Failed to broadcast to stopped app com.example.cam (id=1002 time=4ms priority=HIGH)
    --- 24-Hour Hourly Activity & Anomaly Summary ---
    Hour (UTC)  | Conns | Drops | Primary Error               | HiPri | Delay | MaxLat | HB>2s
    12-19 19:00 |    10 |    10 | HEARTBEAT_ACK_TIMEOUT       |    23 |    23 |  1068s |     0
    --- Outage & Incident History (Last 10 Episodes) ---
    [INCIDENT #10] 12-19 20:15:56.096 UTC (Duration: 14s, RESOLVED)
      Root Failure: ERR_IO_RST_HB
      Network Path: WIFI(1) -> MOBILE(0)
`;

export const SYNTHETIC_DEVICEIDLE = `  Settings:
    inactive_to=+30m0s0ms
    sensing_to=+4m0s0ms
  Whitelist user apps:
    com.example.social
    com.example.app
  Whitelist system apps:
    com.android.providers.downloads
  Idling history:
    deep-idle: -6h12m30s100ms (no activity)
    deep-maint: -4h10m00s000ms (maintenance)
    normal: -1h05m12s000ms (screen on)
`;

export const SYNTHETIC_POWER = `POWER MANAGER (dumpsys power)

Power Manager State:
  mWakefulness=Dozing
  mWakefulnessChanging=false

Wake Locks: size=1
  PARTIAL_WAKE_LOCK 'AudioMix' ACQ=-7h14m30s58ms (uid=10285 pid=1234)

Suspend Blockers: size=2
  PowerManagerService.WakeLocks: ref count=0
  PowerManagerService.Display: ref count=0
`;

export const SYNTHETIC_BATTERY = `Current Battery Service state:
  AC powered: false
  USB powered: false
  Wireless powered: false
  status: 2
  health: 2
  present: true
  level: 20
  scale: 100
  voltage: 3903
  temperature: 337
  Charge counter: 920000
`;

export const SYNTHETIC_DEVICE_CONFIG = `# device_config.txt
build_fingerprint=google/shiba/shiba:15/AP3A.241105.007/1234567:user/release-keys
operator_alpha=,Carrier
network_type=Unknown,LTE
multisim_config=dsds
preferred_network_mode=27,27
wifi_scan_always_enabled=1
ble_scan_always_enabled=0
mobile_data_always_on=1
private_dns_mode=opportunistic
doze_always_on=1
doze_pulse_on_pick_up=0
doze_tap_gesture=1
adaptive_connectivity_enabled=1
`;

export const SYNTHETIC_SENSORS = `Sensor List:
0x01010001) ICM45631 Accelerometer    | Invensense | ver: 1 | type: android.sensor.accelerometer(1)
0x0101000e) Significant Motion         | Google     | ver: 1 | type: android.sensor.significant_motion(17)
`;
