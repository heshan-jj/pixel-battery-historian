# VoltTrace

**Client-side Android Battery Historian & plain-English battery insights — built with Material 3.**

[![Live App](https://img.shields.io/badge/Live%20App-volttrace--app.vercel.app-000000?logo=vercel)](https://volttrace-app.vercel.app)
![100% Client-Side](https://img.shields.io/badge/Privacy-100%25%20Client--Side-15803d)
![Material 3](https://img.shields.io/badge/UI-Material%203%20(Light%20%26%20Dark)-1a56db)
![React + TypeScript](https://img.shields.io/badge/Stack-React%2019%20%2B%20TypeScript%20%2B%20Vite-3178c6)
![Zero Runtime Chart Deps](https://img.shields.io/badge/Dependencies-React%20Only-535e78)

**Try it online:** [https://volttrace-app.vercel.app](https://volttrace-app.vercel.app) — click **Try Demo Report** or drop your own Android ADB battery logs (everything runs locally in your browser).

VoltTrace turns raw Android `adb shell dumpsys` battery logs into two purpose-built views so anyone — from everyday users to Android engineers — can see what is draining their battery in seconds. Works with **any Android phone via ADB** (tested on Google Pixel).

---

## Screenshots

### Statistical View (Light & Dark Material 3)
| Light Mode | Dark Mode |
| --- | --- |
| ![VoltTrace Statistical View — Light Mode](docs/screenshots/statistical-light.png) | ![VoltTrace Statistical View — Dark Mode](docs/screenshots/statistical-dark.png) |

### Advanced View (Interactive Battery Historian Timeline)
![VoltTrace Advanced View — Timeline & Forensics](docs/screenshots/advanced-view.png)

---

## Two Views, One Report

### 1. Statistical View (Default — Plain English)
Designed for quick, jargon-free answers:
- **Battery Story Hero Card:** Overnight drain rate (`%/hr`), total drop, and a clear status verdict.
- **Where Your Battery Went:** Interactive donut breakdown across *Mobile Network & Signal*, *Background Processing*, *Screen & Display*, *Wi-Fi*, and *Camera, GPS & Audio*.
- **Top Draining Apps:** Friendly app names with an **All Usage** vs. **Background Only** toggle.
- **Daily Idle Trend:** Multi-day idle drain bar chart highlighting abnormal nights.
- **Recommended Fixes:** Actionable, plain-English cards with one-click deep links into the exact Advanced View tab.

### 2. Advanced View (Full Battery Historian)
Designed for deep forensic debugging:
- **Interactive Timeline Canvas:** Zoom, pan, and brush-select any time window across battery level, screen, CPU running, Doze, Wi-Fi, mobile radio, and top app tracks.
- **5 Forensic Tabs:**
  - **Overview:** Automated diagnostic findings, KPIs, and daily idle stats.
  - **Window Forensics:** Exact drain, state durations, wakeups, and screen-wakers for the overnight or brushed window.
  - **Apps:** Sortable, searchable per-UID power attribution with expandable details.
  - **Wakelocks:** Partial/kernel wakelock tables with stale-timer detection.
  - **GCM & Radio:** Push heartbeat intervals, stopped-app high-priority spam, and cellular/radio configuration hints.

---

## Quick Start

```bash
git clone https://github.com/heshan-jj/pixel-battery-historian.git
cd pixel-battery-historian
npm install
npm run dev
```

Open `http://localhost:5173/` and either:
- Click **Try Demo Report** to explore a complete anonymized capture right away, or
- Drop your own ADB capture files/folder onto the page.

---

## Capturing Logs from Your Android Phone (3 Steps)

1. **Enable USB Debugging** in *Settings → Developer options* and connect your phone via USB.
2. **Capture the battery dump** using ADB:

### Quick 1-File Capture (minimum required)
```bash
adb shell dumpsys batterystats > batterystats.txt
```

### Full 8-File Forensic Bundle (recommended for GCM, radio & package names)

**PowerShell (Windows):**
```powershell
mkdir -Force battery-capture | Out-Null
adb shell dumpsys batterystats | Out-File -Encoding utf8 battery-capture/batterystats.txt
adb shell pm list packages -U | Out-File -Encoding utf8 battery-capture/packages.txt
adb shell dumpsys activity service com.google.android.gms/.gcm.GcmService | Out-File -Encoding utf8 battery-capture/gcm.txt
adb shell dumpsys deviceidle | Out-File -Encoding utf8 battery-capture/deviceidle.txt
adb shell dumpsys power | Out-File -Encoding utf8 battery-capture/power.txt
adb shell dumpsys battery | Out-File -Encoding utf8 battery-capture/battery.txt
adb shell dumpsys telephony.registry | Out-File -Encoding utf8 battery-capture/device_config.txt
adb shell dumpsys sensorservice | Out-File -Encoding utf8 battery-capture/sensors.txt
```

**Bash (macOS / Linux):**
```bash
mkdir -p battery-capture
adb shell dumpsys batterystats > battery-capture/batterystats.txt
adb shell pm list packages -U > battery-capture/packages.txt
adb shell dumpsys activity service com.google.android.gms/.gcm.GcmService > battery-capture/gcm.txt
adb shell dumpsys deviceidle > battery-capture/deviceidle.txt
adb shell dumpsys power > battery-capture/power.txt
adb shell dumpsys battery > battery-capture/battery.txt
adb shell dumpsys telephony.registry > battery-capture/device_config.txt
adb shell dumpsys sensorservice > battery-capture/sensors.txt
```

3. **Drag and drop** `batterystats.txt` or the entire `battery-capture/` folder into VoltTrace.

---

## Privacy

**100% client-side.** All parsing and analysis run locally in your browser via a Web Worker. No battery logs, package lists, or device identifiers are ever uploaded to a server.

---

## Development

```bash
npm run dev     # Start Vite dev server
npm test        # Run Vitest unit & smoke test suite
npm run build   # Type-check (tsc --noEmit) and build production bundle to dist/
```

---

## License

MIT
