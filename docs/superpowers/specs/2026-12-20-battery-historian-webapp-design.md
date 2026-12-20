# Pixel Battery Historian — Web App Design

**Date:** 2026-12-20
**Workspace:** `d:\Code\Projects\pixel-8`
**Status:** Approved

---

## 1. Intent & Why

Diagnosing Android battery drain (especially overnight idle drain) currently requires dumping 20+ MB `dumpsys batterystats` logs via ADB and writing one-off scripts to trace timelines, modem wakeups, wakelocks, and GCM heartbeats.

This project builds a pure client-side, Battery Historian–style web app that lets the user drop raw ADB text dumps into the browser and immediately see:
- An interactive, zoomable timeline of battery %, fuel-gauge mAh, screen, CPU awake, Deep Doze, power save, mobile radio, high-TX power, Wi-Fi, and foreground apps.
- Live forensics for any brushed time window (e.g., an overnight sleep window like `02:05–08:38`), showing drain rate (`%/hr`, `mA`), state percentages, modem/GCM wakeup cadence, wakelocks, jobs, and screen-wake culprits.
- Ranked per-app screen-off and total power consumers, wakelocks, wakeup reasons, 10-day idle trends, and automated root-cause findings.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Zero-backend, upload-only SPA:** Runs 100% in the browser (locally via Vite dev/preview or deployed to any static host). No dump data ever leaves the browser.
- **Flexible drop-in inputs:**
  - Works with a **single `batterystats.txt`** file (minimum required input).
  - Also accepts **multi-file or folder drag-and-drop** containing optional companion dumps: `packages.txt`, `gcm.txt`, `deviceidle.txt`, `power.txt`, `battery.txt`, `device_config.txt`, `sensors.txt`.
  - Files are matched by filename **and** content-header sniffing (so renamed `.txt` files still parse correctly).
  - Includes a **1-click "Copy ADB Capture Command"** helper (PowerShell and Bash variants) on the landing screen so the user can capture all recommended files into a folder in one command.
- **Smooth handling of 20–30 MB dumps:** Parse `batterystats.txt` (~250k+ lines) in a **Web Worker** with progress reporting (target < 3s on desktop), and render the timeline on **HTML5 Canvas 2D** for 60fps zoom, pan, crosshair, and window brushing.
- **Forensic accuracy:** Replicate and generalize all 5 analyses proven during the Pixel 8 investigation:
  1. Wall-clock timeline + hardware rail/fuel-gauge `charge=` mAh curve.
  2. Arbitrary time-window forensics (drain rate, avg mA, boolean state durations, `cp2ap_wakeup` & `GCM_READ` counts and median intervals, wakelocks, jobs, foreground services, temp-whitelists, screen wake reasons, raw event slice).
  3. UID-to-package power attribution (Total vs Screen-Off/Doze, component breakdown, network bytes/packets, per-UID wakelocks/jobs).
  4. Kernel wakelocks, partial wakelocks, wakeup reasons, and 10-day `Daily stats` idle-rate trend.
  5. Optional companion insights (`GcmService` heartbeat/outage/high-priority push spam, `deviceidle` Doze settings & user whitelist, `power` active wakelocks/suspend blockers, radio/SIM config, and automated anomaly rules).

### Non-Goals (v1)
- No backend server, no live ADB/WebUSB execution, no database or cloud persistence.
- No binary protobuf decoding (`PowerStats` ODPM proto files or full Android `bugreport.zip` extraction in v1).
- No modifying device settings or generating ADB mutation scripts.
- No committing real personal phone dumps into the repository (real dumps contain device IDs, IP addresses, and personal app lists; tests use small synthetic fixtures only).

### Anti-Goals
- Freezing or crashing the browser tab when loading a 25 MB `batterystats.txt`.
- Empty or broken screens when optional companion files are omitted (optional sections degrade gracefully with a subtle prompt listing which file unlocks them).
- False-positive root-cause claims — specifically, flagging a stale BatteryStats partial wakelock timer (e.g., `AudioMix` showing `running for 54002331ms`) as an active CPU blocker when CPU awake % is low or `power.txt` confirms `PowerManagerService.WakeLocks: ref count=0`.

---

## 3. Approaches Considered

1. **Approach A — Static Vite + React + TypeScript SPA, Web Worker parser, custom Canvas 2D timeline (Chosen)**
   - *How:* Pure static build with React + TypeScript + Vite + Vitest. A Web Worker parses uploaded files off the main thread into compact interval/metric structures. A custom Canvas 2D component renders the synced battery curve + boolean/categorical swimlanes with zoom, pan, crosshair, and drag-brush selection. React renders reactive forensics cards, tables, and automated findings.
   - *Tradeoffs:* Requires a lightweight Vite build step, but keeps dependencies tiny (no charting library), handles 100k+ history events smoothly at 60fps, and enables fast unit tests on every parser.
2. **Approach B — Vanilla HTML/JS (zero build step)**
   - *How:* Plain `.html`/`.js`/`.css` files using Canvas 2D.
   - *Tradeoffs:* No bundler, but browsers restrict Web Workers on `file://` anyway (still needing a local server) and managing synced brush state, multi-tab sortable tables, and parser unit tests in vanilla DOM code becomes brittle quickly.
3. **Approach C — Vite + React + ECharts / Plotly**
   - *How:* Same SPA + Web Worker, delegating the timeline to a charting library.
   - *Tradeoffs:* Less initial drawing code, but Battery Historian's stacked boolean swimlanes + synced battery curve + custom brush forensics over 50k+ intervals fight generic chart libraries and add ~1 MB of bundle weight.

**Decision:** User selected **Approach A**.

---

## 4. Constraints & Input Specifications

- **Environment:** Workspace `d:\Code\Projects\pixel-8` (currently empty; Node 24.16 / npm 12.1 available). Pure static output (`dist/`).
- **Encoding hygiene:** Windows PowerShell `Out-File -Encoding utf8` produces UTF-8 with BOM (`\uFEFF`) and CRLF (`\r\n`). All parsers must strip leading BOM and normalize `\r\n` / `\r` to `\n`.
- **Input file formats (verified against real Pixel 8 Android DP21 dumps):**
  1. **`batterystats.txt` (required):**
     - `Battery History [Format: 2]` lines: `MM-DD HH:MM:SS.mmm LLL [key=val | +flag | -flag | ...]`
       - Year anchor comes from the first `TIME: YYYY-MM-DD-HH-MM-SS` line (or `Start clock time:` under `Statistics since last charge:`, falling back to current year; handle Dec→Jan year rollover monotonically).
       - Format 1 (`+10d0h... (2) LLL ...` with `TIME:`/`RESET:TIME:` anchors): support as best-effort fallback; if unrecognized, surface a clear user-facing error instead of crashing.
       - Key history tokens tracked: battery level (`LLL`), `charge=<mAh>`, `volt=<mV>`, `temp=<tenths °C>`, `plug=ac|usb|wireless|none`, `status=charging|discharging|not-charging|full`, `device_idle=full|light|off`, `phone_signal_strength=<str>`, `wifi_suppl=<str>`, boolean flags (`±screen`, `±running`, `±wake_lock`, `±mobile_radio`, `±cellular_high_tx_power`, `±power_save`, `±wifi_scan`, `±audio`, `±sensor`, `±plugged`), and event tokens (`wake_reason=<uid>:"<name>"`, `+wake_lock=<uid>:"<name>"`, `+job=<uid>:"<name>"`, `+fg=<uid>:"<name>"`, `+top=<uid>:"<pkg>"`, `+tmpwhitelist=<uid>:"<reason>"`, `screenwake=<uid>:"<reason>"`).
       - Note: distinguish boolean `+wake_lock` (bare flag) from `+wake_lock=<uid>:"<name>"` (named wakelock acquisition).
     - `Discharge step durations:` & `Daily stats:` (multi-day `Daily from ...` blocks with `Discharge screen off device idle time:` to compute daily `%/hr` idle trend).
     - `Statistics since last charge:` — summary metrics (`Estimated/Last learned battery capacity`, `Time on battery`, `Time on battery screen off`, `Discharge`, `Screen on/off/deep doze discharge`, `Total partial wakelock time`, `Cellular Statistics` [active time, Rx/Tx, drain mAh, `oos` time, data RX/TX], `Wifi Statistics` [active/scan/idle time, drain mAh, `disconn` %]), `Estimated power use (mAh):` per-UID total and `(on battery, screen off/doze)` sub-lines, `All kernel wake locks:`, `All partial wake locks:` (capturing `(running for <ms>ms)`), `All wakeup reasons:`, and per-UID detailed blocks (`Mobile network:`, `Wi-Fi network:`, `Wake lock`, `Job`, `Sensor`).
  2. **`packages.txt` (optional):** `package:<pkg> uid:<int>` → maps `u0a<uid-10000>` and numeric UIDs (`0`, `1000`, `1001`, `1041`, `1046`, `-5`, etc.) to package names. When absent, fall back to package names scraped from `batterystats.txt` (`+top=`, `+fg=`, `+job=`) and well-known system UIDs.
  3. **`gcm.txt` (optional):** `dumpsys activity service com.google.android.gms/.gcm.GcmService` → connected host/port, heartbeat alarm & adaptive heartbeat intervals per network type (0=mobile, 1=Wi-Fi), recent `Received Server HB` timestamps (to verify heartbeat spacing), `24-Hour Hourly Activity & Anomaly Summary`, `Outage & Incident History`, and `Failed to broadcast to stopped app <pkg> (... priority=HIGH)` counts.
  4. **`deviceidle.txt` (optional):** Doze settings (`inactive_to`, etc.), `Idling history`, and `Whitelist user apps:`.
  5. **`power.txt` (optional):** `mWakefulness`, `Wake Locks: size=N` list, `Suspend Blockers: size=N` ref counts (used to cross-check stale partial wakelocks).
  6. **`battery.txt` (optional):** Current level, charge counter (`uAh`), voltage, temp, health, plug state.
  7. **`device_config.txt` (optional):** Labeled `key=value` lines emitted by the built-in capture script (build fingerprint, `operator_alpha`, `network_type`, `multisim_config`, `preferred_network_mode`, `wifi_scan_always_enabled`, `ble_scan_always_enabled`, `mobile_data_always_on`, `private_dns_mode`, `doze_always_on`, `doze_pulse_on_pick_up`, `doze_tap_gesture`, `adaptive_connectivity_enabled`). For `preferred_network_mode` (comma-separated Android `NETWORK_MODE_*` integers per SIM, e.g. `27,27`), treat any value in `{23,24,25,26,27,28,29,30,31,32,33}` as 5G NR enabled. Treat `multisim_config=dsds` paired with an empty slot in `operator_alpha` (e.g. `,Carrier` or `Carrier,`) or `Unknown` in `network_type` as an inactive/empty SIM slot under DSDS.
  8. **`sensors.txt` (optional):** Output of `dumpsys sensorservice` — maps hex sensor handles (`0x01010001` or `0x1010001`, normalized as integer) to human-readable sensor names (`ICM45631 Accelerometer`, etc.).

### 4.1 Redacted Reference Grammars (Verified on Android DP21 / Pixel 8)

All parsers and unit-test fixtures must match these exact grammars (all identifiers/IPs/IDs anonymized):

#### `batterystats.txt` — Battery History `[Format: 2]`
```text
Battery History [Format: 2] (102% used, 4207KB used of 4096KB, 32766 strings using 2706KB):
  12-18 13:06:22.368 TIME: 2026-12-18-13-06-22
  12-18 13:06:22.368 064 status=charging health=good plug=ac temp=372 volt=4223 charge=2786 +running +wake_lock +screen +plugged phone_signal_strength=good +wifi +charging wifi_suppl=completed +cellular_high_tx_power
  12-20 02:05:35.754 044 -wake_lock=1000:"deviceidle_going_idle" +mobile_radio device_idle=full +cellular_high_tx_power
  12-20 03:32:34.344 041 +running +cellular_high_tx_power
  12-20 03:32:34.360 041 wake_reason=0:"399 cp2ap_wakeup"
  12-20 03:32:34.361 041 -mobile_radio -cellular_high_tx_power wakeupap=u0a137:""
  12-20 03:32:34.403 041 +wake_lock=u0a137:"GCM_READ" +mobile_radio
  12-20 03:32:45.147 041 +running +wake_lock=1000:"*alarm*:TIME_TICK" -sensor -mobile_radio wake_reason=0:"299 rtc-alarm0" -state=10137:"sensor:0x101000e"
  12-20 03:38:44.137 041 +running wake_reason=0:"299 rtc-alarm0" +tmpwhitelist=u0a153:"198ca9 TIME TRIGGER ALLOW IDLE ACTION/u0/0x6055"
  12-20 07:11:45.276 033 +screen screenwake=u0a291:"snapchat:screenwaker" display_state_changed=-1:"display=0 state=ON reason=DEFAULT_POLICY"
```
- Note: `TIME:` lines omit the 3-digit battery level; blank-token lines like `  12-20 10:42:17.528 019` occur frequently and carry no state change. `GCM_READ` appears on `+wake_lock=u0a137:"GCM_READ"`; modem/alarm IRQs appear on `wake_reason=0:"399 cp2ap_wakeup"` and `wake_reason=0:"299 rtc-alarm0"`.

#### `batterystats.txt` — `Daily stats:`
```text
Daily stats:
  Current start time: 2026-12-20-01-01-15
  ...
  Daily from 2026-12-19-01-03-47 to 2026-12-20-01-01-15:
    Discharge step durations:
        Discharge total time: 15h 52m 38s 600ms  (from 129 steps)
        Discharge screen off device idle time: 2d 6h 21m 12s 400ms  (from 3 steps)
        Discharge screen on time: 5h 2m 38s 300ms  (from 6 steps)
```
- Note: `Discharge screen off device idle time` is Android's extrapolated time to discharge 100% battery in deep idle — convert to `%/hr` as `100 / durationHours`.

#### `batterystats.txt` — `Statistics since last charge:` (Connectivity, Power Use, Wakelocks)
```text
Statistics since last charge:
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
      screen=23.8 cpu=49.1 ... mobile_radio=189 ... wakelock=34.1 (7h 4m 21s 415ms) ... GPU=2.73
      (on battery, screen off/doze) cpu=3.02 cpu:bg=3.02 ... mobile_radio=92.7 mobile_radio:bg=61.0 mobile_radio:cached=31.7 ... wakelock=25.0 (6h 11m 8s 183ms) ... GPU=0.539
  All kernel wake locks:
  Kernel Wake lock s5100_wake_lock: 37m 1s 235ms (6561 times) realtime
  All partial wake locks:
  Wake lock u0a285 AudioMix: 7h 14m 30s 58ms (0 times) max=54002331 actual=54002331 (running for 54002331ms) realtime
  All wakeup reasons:
  Wakeup reason 399 cp2ap_wakeup: 2h 35m 23s 478ms (1044 times) realtime
```
- Note on `(on battery, screen off/doze)` parsing: component keys appear both as top-level totals (`mobile_radio=92.7`, `cpu=3.02`) and state breakdowns (`mobile_radio:bg=61.0`, `mobile_radio:cached=31.7`). Sum only top-level keys (without `:`) so components are never double-counted.

#### `gcm.txt` (`dumpsys activity service com.google.android.gms/.gcm.GcmService`)
```text
SERVICE com.google.android.gms/.gcm.GcmService 3ac20c1 pid=23261 user=0
  Client:
    connected=mtalk.google.com/2001:db8::bc,port=5228
    Heartbeat: alarm(03:02 initial: 190s)
    Adaptive Heartbeat type 0: false
    Adaptive Heartbeat type 1: true
    HB algorithm: FastSlowHeartbeatAlgorithm{..., interval_range: [110000, 1730000], ..., heartbeat_interval: 830000, phase: 1}
    12-20 10:10:58.783 net=0: Received Server HB, interval received: 0
    12-20 10:13:00.371 net=0: Received Server HB, interval received: 0
    12-20 10:24:40.603 net=0: Failed to broadcast to stopped app com.example.cam (id=... time=5ms priority=HIGH)
    --- 24-Hour Hourly Activity & Anomaly Summary ---
    Hour (UTC)  | Conns | Drops | Primary Error               | HiPri | Delay | MaxLat | HB>2s
    12-19 19:00 |    10 |    10 | HEARTBEAT_ACK_TIMEOUT       |    23 |    23 |  1068s |     0
    --- Outage & Incident History (Last 10 Episodes) ---
    [INCIDENT #10] 12-19 20:15:56.096 UTC (Duration: 14s, RESOLVED)
      Root Failure: ERR_IO_RST_HB
      Network Path: WIFI(1) -> MOBILE(0)
```

#### `sensors.txt` (`dumpsys sensorservice`), `power.txt`, `deviceidle.txt`, `battery.txt`, `packages.txt`
- `sensors.txt`: `0x01010001) ICM45631 Accelerometer    | Invensense | ...`
- `power.txt`: `mWakefulness=Dozing`, `Wake Locks: size=1`, `PowerManagerService.WakeLocks: ref count=0 []`
- `deviceidle.txt`: `Whitelist user apps:` followed by indented package names until next header; `Idling history:` (`deep-idle:`, `deep-maint:`, `normal:`).
- `battery.txt`: `level: 20`, `Charge counter: 920000`, `voltage: 3903`, `temperature: 337`, `health: 2`, `status: 2`.
- `packages.txt`: `package:com.example.app uid:10285`.

---

## 5. Architecture & UI Structure

### Data Flow
```text
File Drop / File Picker
   │
   ▼
File Classifier (filename + header sniffing)
   │  (passes File/ArrayBuffer handles to Web Worker)
   ▼
Web Worker (`src/worker/parseWorker.ts`)
   ├── parsePackages()
   ├── parseBatteryStats()  [single streaming pass over lines]
   ├── parseGcm() / parseDeviceIdle() / parsePower() / parseBattery() / parseDeviceConfig() / parseSensors()
   ├── detectOvernightWindow()  [finds longest screen-off / deep-idle span]
   └── runDiagnostics()         [rule-based automated findings]
   │  (posts progress % + final ParsedBundle)
   ▼
Main Thread (React + Canvas 2D)
   ├── TimelineCanvas  (zoom / pan / brush / crosshair — reads compact intervals)
   ├── WindowForensics (computes metrics over [brushStart, brushEnd] via binary search)
   └── Tabs: Overview & Findings | Window Forensics | Apps | Wakelocks & Wakeups | GCM & System
```

### Timeline View (Always Visible Above Tabs)
- **Top panel (~140px):** Dual-axis line chart — Battery `%` (0–100%, primary) and Fuel-Gauge `charge` (mAh, secondary), with subtle green background shading while charging (`+plugged`).
- **Swimlanes (~24px each, synced X-axis):**
  1. `Screen ON`
  2. `CPU Awake` (`+running`)
  3. `Deep Doze` (`device_idle=full`)
  4. `Power Save` (`+power_save`)
  5. `Mobile Radio` (`+mobile_radio`)
  6. `High-TX Power` (`+cellular_high_tx_power`)
  7. `Wi-Fi Connected` (`wifi_suppl=completed`)
  8. `Top App` (colored segments for foreground apps while screen is on)
  9. `Wakeups` (vertical density ticks for `cp2ap_wakeup` & `rtc-alarm0`)
- **Controls:**
  - Mouse wheel = zoom around cursor; drag = pan (or drag-brush when Brush mode is active / `Shift + drag`).
  - Quick range buttons: `Full`, `Last 24h`, `Longest Idle (Overnight)`, `Reset Zoom`.
  - Hover crosshair shows exact wall-clock timestamp, `%`, `mAh`, active states, and top app.
  - Selecting a brush window highlights the band on the canvas and immediately updates the **Window Forensics** tab (with a badge showing the active range and a "Clear selection" button).

### Forensics Tabs
1. **Overview & Findings:**
   - Top KPI strip: Battery Health (`learned mAh` / `%`), Total & Screen-Off Discharge, Overnight Idle Rate (`%/hr`, `mA`), Cellular vs Wi-Fi Drain, Build/Carrier info.
   - **Automated Findings** (severity: `critical` | `warning` | `info`, each with concrete evidence numbers and actionable fix):
     - *High Idle Drain*: longest deep-idle window > 1.0%/hr.
     - *Modem / Cellular Heartbeat Loop*: overnight `mobile_radio` > 40% OR `GCM_READ` / `cp2ap_wakeup` median interval < 300s while on mobile data.
     - *Stopped-App Push Spam*: `gcm.txt` shows repeated `Failed to broadcast to stopped app <pkg>` with `priority=HIGH`.
     - *Screen-Waker App*: any single app wakes screen ≥ 5× during idle/overnight (e.g., `snapchat:screenwaker`).
     - *Frequent Overnight Sensor/Alarm Poller*: any user app acquires > 20 wakelocks during the idle window (e.g., Life360).
     - *Disconnected Wi-Fi Scan Waste*: Wi-Fi disconnected > 70% of cycle with > 15 idle scans or > 50 mAh screen-off Wi-Fi drain.
     - *Stale/Leaked BatteryStats Wakelock*: partial wakelock marked `running for` ≥ 90% of screen-off time while CPU awake < 20% or `power.txt` shows `PowerManagerService.WakeLocks: ref count=0` (marked `info`/`warning` with clear note that it's a stats timer leak, not active CPU burn).
     - *Radio Config Hints*: 5G enabled (`preferred_network_mode` includes NR) or `dsds` with empty SIM slot, or `oos` > 5%.
   - **Daily Idle Trend** (10-day bar/line mini-chart from `Daily stats` showing deep-idle `%/hr` over recent days).
2. **Window Forensics:**
   - Recomputes on the fly for the active timeline window `[start, end]` (defaults to auto-detected longest overnight idle window, or full timeline if none found).
   - Shows: start→end timestamps, `%` & `mAh` delta, `%/hr`, avg `mA`, state duration horizontal bars (`Screen ON`, `CPU Awake`, `Mobile Radio`, `High-TX`, `Wi-Fi`, `Sensor`, `Audio`), `cp2ap` & `GCM_READ` counts + median intervals, ranked tables for Wakeup Reasons, `+wake_lock`, `+job`, `+fg`, `+tmpwhitelist`, Foreground Apps, and Screen Wake Reasons, plus a paginated/searchable event trace for that window.
3. **Apps:**
   - Sortable/searchable table of UIDs with resolved package names.
   - Filter toggle: `Screen-Off / Doze` (default, since idle drain is the primary question) vs `Total`.
   - Columns: App/Package, Total/Screen-Off mAh, Mobile Radio mAh, CPU mAh, Wakelock mAh & duration, Screen/Camera/Audio/GPU mAh, Mobile/Wi-Fi RX+TX bytes.
   - Click row to expand per-UID wakelocks, jobs, and network packet counts.
4. **Wakelocks & Wakeups:**
   - Three filterable tables: `All Kernel Wake Locks`, `All Partial Wake Locks` (with stale-timer badge if applicable), and `All Wakeup Reasons`.
5. **GCM & System** *(gracefully indicates missing optional files if not uploaded)*:
   - GCM connection & adaptive heartbeat intervals (Mobile vs Wi-Fi), Server HB spacing, 24h hourly drops/latency table, stopped-app push spam summary.
   - Doze (`deviceidle`) settings & user-whitelisted apps.
   - Active `dumpsys power` wakelocks & suspend blockers.
   - Radio/SIM/build configuration from `device_config.txt` and `battery.txt`.

### Overnight / Long-Idle Window Auto-Detection (`detectOvernightWindow`) *(Builder-level call — reviewable)*
Because notifications and screen-waker apps (e.g., 10s `snapchat:screenwaker` pulses) briefly turn the screen on during sleep, a literal uninterrupted `screen=false` interval would fragment the night and miss screen-waker findings. Instead:
1. Extract all **unplugged** (`plugged=false`) intervals where `screen=false`.
2. **Coalesce** consecutive unplugged `screen=false` intervals whenever the gap between them is a brief screen-on pulse **≤ 60 seconds** and the device remained unplugged across the gap.
3. Filter to candidate spans **≥ 2 hours** (7,200s).
4. Pick the **longest** candidate span (if multiple spans are ≥ 4 hours, prefer the most recent one so the user sees last night first). If no candidate is ≥ 2 hours, fall back to the full timeline range.

### Window Forensics Query Performance
To keep brushing/scrubbing instant (< 50ms) without re-parsing the 21 MB text:
- The Worker pre-builds sorted interval arrays (`Float64Array` start/end timestamps or `{ start, end }` tuples) for each boolean state and sorted point-event arrays (`{ ts, type, uid, name }`) for wakeups, wakelocks, jobs, screenwakes, and battery level/charge samples.
- Window Forensics uses binary search over those pre-built arrays to compute exact durations and counts in `[start, end]` in a few milliseconds.
- For the raw event trace viewer in Window Forensics, only the non-empty, interesting lines (events with tokens, capped/paginated to e.g. 500 displayed at a time) are retained as compact records so memory stays well under ~150 MB even for a 25 MB dump.

---

## 6. ADB Capture Command Helper (Built Into Landing Screen)

The landing screen includes a collapsible "How to capture logs from your phone" panel with copyable commands:
- **Minimum (single file):** `adb shell dumpsys batterystats > batterystats.txt`
- **Full capture (recommended, PowerShell & Bash):** creates a `battery-capture` folder and writes `batterystats.txt`, `battery.txt`, `power.txt`, `deviceidle.txt`, `packages.txt`, `gcm.txt`, `sensors.txt` (`dumpsys sensorservice`), and `device_config.txt` in labeled `key=value` format:
```text
# device_config.txt (key=value format emitted by capture command)
build_fingerprint=...
operator_alpha=...
network_type=...
multisim_config=...
preferred_network_mode=...
wifi_scan_always_enabled=...
ble_scan_always_enabled=...
mobile_data_always_on=...
private_dns_mode=...
doze_always_on=...
doze_pulse_on_pick_up=...
doze_tap_gesture=...
adaptive_connectivity_enabled=...
```
`parseDeviceConfig()` parses `key=value` lines primarily (and gracefully skips non-matching lines or optional `dumpsys connectivity` lines if present).

---

## 7. Left to the Builder

- Exact color palette, typography, spacing, and CSS architecture (plain CSS modules or single stylesheet — avoid adding heavy UI component frameworks).
- Exact Canvas 2D rendering helpers, DPR scaling, label formatting, and hit-testing thresholds.
- Exact Vite / Vitest / TypeScript config boilerplate (`tsconfig.json`, `vite.config.ts`).
- Exact threshold tuning for minor UI polish (e.g., minimum pixel width of drawn intervals, table sort defaults, number formatting helpers).
