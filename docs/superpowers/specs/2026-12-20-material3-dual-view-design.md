# Material 3 Redesign & Dual-View (Statistical / Advanced) Design

**Date:** 2026-12-20
**Workspace:** `d:\Code\Projects\pixel-8`
**Status:** Approved

---

## 1. Intent & Why

The current Battery Historian web app works well for engineers, but drops every visitor straight into a dark telemetry UI filled with Android jargon (`u0a290`, `cp2ap_wakeup`, `GCM_READ`, `mAh`, `DSDS`, 9-lane timeline).

This upgrade transforms the app into an approachable, Pixel-native **Material 3 (Material You)** web app usable by anyone — technical or not — by introducing:
- A complete **Material 3 Light & Dark** design system (pure CSS tokens, zero new npm dependencies).
- Two top-level views via an M3 segmented switch:
  1. **Statistical View (default):** Instant plain-English answers to *"what's using my battery most and how do I fix it?"* with friendly app names, `%` shares, an SVG category donut chart, Active vs Background bars, and plain-language action cards.
  2. **Advanced View:** The complete existing Battery Historian experience (9-swimlane Canvas 2D timeline, Window Forensics, Apps, Wakelocks & Wakeups, GCM & System) restyled in Material 3 with Light/Dark support.
- A friendlier onboarding landing screen with a **3-step capture guide** and a **"Try Demo Report"** button (100% anonymized synthetic demo dataset) so anyone can explore both views without plugging in a phone first.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Pure CSS Material 3 (Approach A):** Zero new runtime dependencies (no `@material/web`, no MUI, no charting library). Official M3 tonal color roles in both Light and Dark themes (`data-theme="light" | "dark"`), M3 shape tokens (`8px / 12px / 16px / 24px / 9999px`), tonal containers, and state-layer interactions.
- **Theme switching + Canvas sync:** Defaults to `localStorage` (`pbh-theme`) or system `prefers-color-scheme`, toggleable from the top app bar. `TimelineCanvas` reads active theme colors so the Canvas 2D timeline renders with crisp contrast in both Light and Dark mode.
- **Default Statistical View for non-technical users:**
  - **Battery Story Hero Card:** Plain-English summary of overnight/idle drain and key stats (Battery Capacity/Health, Overnight Drop, Screen-On Time, Active vs Sleep Split).
  - **Friendly App Name Resolution:** Maps ~60 common Android packages + system UIDs to recognizable names (`com.zhiliaoapp.musically` → `TikTok`, `com.android.vending` → `Google Play Store`, `1000` → `Android System`, etc.) with a smart fallback formatter for unknown packages.
  - **What Used Your Battery Most:** Visual ranked bar list showing `%` share of measured app drain, stacked Active vs Background bar, toggle between `All Usage` and `While Asleep / Background`, and `Show all` expansion.
  - **Where Power Went (SVG Donut Chart):** Aggregates power components into 5 clear categories (`Mobile Signal`, `Screen & Display`, `Apps & Processing`, `Camera, Audio & Video`, `Wi-Fi & Location`) in an accessible inline SVG donut + percentage legend.
  - **Top Things to Fix:** Plain-English action cards translated from automated `findings`, each with an `"Inspect in Advanced View →"` deep-link button that switches to Advanced View on the relevant technical tab (`window`, `apps`, `wakelocks`, or `gcm`).
  - **Recent Sleep Drain Trend:** Friendly multi-day card with a plain healthy-baseline reference (`< 1%/hr` is typical healthy sleep drain).
- **Zero regression in Advanced View:** All existing parser & analysis unit tests stay green unmodified, and every Advanced feature (zoom/pan/brush, Window Forensics, Apps, Wakelocks, GCM & System, single-file degradation) continues working cleanly. `tests/appSmoke.test.tsx` is updated to click the `Advanced` segmented toggle when asserting the 5 Advanced tabs, plus adds new tests for the default Statistical View, Light/Dark theme toggle, and Demo Report loader.
- **Try Demo Report:** Bundled anonymized multi-hour synthetic demo bundle (`src/data/demoCapture.ts`) loadable in one click from the landing screen (strictly anonymized — zero personal device IDs, IPs, or personal data).

### Non-Goals
- No backend server, cloud storage, or live WebUSB/ADB execution.
- No custom Material You wallpaper color extraction or dynamic seed color picker in v1 (one crisp Pixel blue/tonal M3 palette in Light & Dark).
- Do not fabricate a battery health `%` from an assumed Pixel 8 design capacity (4575 mAh) since users may upload dumps from any Android model; display learned capacity in `mAh` alongside Android's reported health status (`Good`, etc.).

### Anti-Goals
- Hiding or dumbing down the Advanced View — technical users must still have 1-click access to the full Battery Historian timeline and raw logs.
- Low-contrast Canvas lines/text in Light mode.
- Leaking raw jargon (`u0a456`, `cp2ap_wakeup`, `ref count=0`) into Statistical View headlines or primary labels.

---

## 3. Approaches Considered

1. **Approach A — Pure CSS Material 3 Design System + Lightweight Inline SVG Charts (Chosen)**
   - *How:* Define M3 Light & Dark tonal tokens in `src/styles.css`, build `StatisticalView` + `friendlyApps.ts` + `plainSummary.ts` + `demoCapture.ts` in React/TypeScript, and sync `TimelineCanvas` colors to the active theme.
   - *Tradeoffs:* Zero added npm bloat, fast builds, clean React 19 + Vitest/jsdom testing, full control over Pixel Material You aesthetics and Canvas contrast.
2. **Approach B — `@material/web` Web Components**
   - *Tradeoffs:* Maintenance-mode package, Shadow DOM event interop friction with React 19 & jsdom, still needs custom CSS for cards/tables/charts/Canvas.
3. **Approach C — MUI (`@mui/material`)**
   - *Tradeoffs:* Ships Material 2 defaults, adds ~300+ kB + Emotion runtime, requires rewriting all existing controls.

**Decision:** User selected **Approach A**.

---

## 4. Detailed Architecture & Component Design

### New & Updated Modules
```text
src/
├── analysis/
│   ├── friendlyApps.ts          # ~60 common package/UID -> friendly name map + smart fallback
│   └── plainSummary.ts          # Plain-English Battery Story, 5-category power rollup, plain-language finding translator + target Advanced tab mapping
├── data/
│   └── demoCapture.ts           # Rich anonymized 16h synthetic demo dump (evening + 6.5h overnight + morning + companion dumps)
├── components/
│   ├── StatisticalView.tsx      # Hero Battery Story, Top Drainers (All vs Background), SVG Donut ("Where Power Went"), Plain Action Cards, Sleep Trend
│   ├── DropZone.tsx             # M3 landing screen: friendly 3-step guide, drop card, "Try Demo Report" button, collapsible ADB script
│   ├── TimelineCanvas.tsx       # Reads theme palette (Light / Dark) for bg, gridlines, text, curves, swimlane tracks, crosshair
│   └── ... (existing 5 Advanced tabs inherit M3 tokens cleanly)
├── App.tsx                      # M3 Top App Bar, Segmented View Switch (Statistical | Advanced), Theme Toggle (Light/Dark), Demo loader, deep-link from Statistical -> Advanced tab
└── styles.css                   # Full M3 Light & Dark tonal token system + M3 components + Statistical View layouts
```

### 4.1 Material 3 Theme & Token System
- Root attribute: `<html data-theme="light">` or `<html data-theme="dark">` managed in `App.tsx` via `useEffect`, initialized from `localStorage.getItem('pbh-theme')` or `window.matchMedia?.('(prefers-color-scheme: dark)').matches`, falling back safely to `'light'` when `matchMedia` is unavailable (e.g. jsdom).
- Core M3 tokens defined for both `[data-theme="light"]` and `[data-theme="dark"]`:
  - Primary (`--md-sys-color-primary`, `on-primary`, `primary-container`, `on-primary-container`) — Pixel blue tonal seed (`#1a56db` / `#a8c7fa`).
  - Surfaces (`--md-sys-color-surface`, `surface-container-lowest`, `surface-container-low`, `surface-container`, `surface-container-high`, `surface-container-highest`, `on-surface`, `on-surface-variant`, `outline`, `outline-variant`).
  - Semantic containers (`error`/`error-container`, `warn`/`warn-container`, `ok`/`ok-container`, `tertiary`/`tertiary-container`).
  - Existing CSS vars (`--bg`, `--surface`, `--surface-2`, `--border`, `--text`, `--text-muted`, `--accent`, `--critical`, `--warning`, `--info`, `--ok`) alias directly to the M3 tokens so all existing Advanced tabs restyle automatically in both themes.

### 4.2 Friendly App Name Resolver (`src/analysis/friendlyApps.ts`)
- `resolveFriendlyAppName(uid: string, uidPackages: Record<string, string[]>): { name: string; packageName?: string; isSystem: boolean }`
  - Checks curated map for system UIDs (`1000` → `Android System`, `0` → `System Kernel`, `1001` → `Mobile Radio`, `1041` → `Audio Service`, `1046` → `Media Service`, `-5` → `Mobile Network / Tethering`) and ~60 popular Android packages (`com.instagram.android` → `Instagram`, `com.zhiliaoapp.musically` → `TikTok`, `com.whatsapp` → `WhatsApp`, `com.snapchat.android` → `Snapchat`, `com.reddit.frontpage` → `Reddit`, `com.google.android.gms` → `Google Play Services`, `com.android.vending` → `Google Play Store`, `com.life360.android.safetymapd` → `Life360`, `com.ezviz` → `EZVIZ`, etc.).
  - Fallback for unknown packages: takes the most meaningful dot-separated segment (skipping generic suffixes like `android`, `app`, `mobile`, `client`, `frontpage`, `passenger`, `overseas`), splits underscores/camelCase, and Title-Cases it (`com.example.sleep_tracker` → `Sleep Tracker`).

### 4.3 Plain-English Summary & Category Rollup (`src/analysis/plainSummary.ts`)
- **`buildBatteryStory(bundle, overnight)`:**
  - Produces `{ headline: string; subtext: string; tone: 'ok' | 'warn' | 'critical'; metrics: { healthLabel: string; overnightLabel: string; screenTimeLabel: string; sleepShareLabel: string } }`.
  - If `overnight?.pctPerHour` exists:
    - `> 1.5%/hr` → `tone: 'critical'`, headline like `"Heavy overnight battery drain (${pctPerHour}%/hr)"` with plain-English cause summary (e.g., naming cellular wakeups and/or top background app).
    - `1.0–1.5%/hr` → `tone: 'warn'`, `"Moderate overnight drain (${pctPerHour}%/hr)"`.
    - `<= 1.0%/hr` → `tone: 'ok'`, `"Overnight battery drain looks healthy (${pctPerHour}%/hr)"`.
  - If no `overnight` window (`null`): summarizes total screen-on vs screen-off discharge cleanly (`tone: 'ok'` unless critical findings exist).
- **`buildCategoryBreakdown(bundle)`:**
  - Computed strictly from already-parsed `ParsedBundle` fields (no changes to `src/types/battery.ts` or `src/parsers/parseBatteryStats.ts`):
    1. `mobile` — **Mobile Signal**: `Math.max(sum(uid.components.mobile_radio), summary.cellularDrainMah ?? 0)`
    2. `screen` — **Screen & Display**: `sum(uid.components.screen)`
    3. `processing` — **Apps & Processing**: `sum(uid.components.cpu + uid.components.gpu + uid.components.wakelock)`
    4. `media` — **Camera, Audio & Video**: `sum(uid.components.camera + uid.components.audio + uid.components.video)`
    5. `wifi_loc` — **Wi-Fi & Location**: `Math.max(sum(uid.components.wifi), summary.wifiDrainMah ?? 0) + sum(uid.components.gnss + uid.components.sensors)`
  - Filters out 0-mAh categories, sorts descending, computes `pct` summing cleanly to 100%.
- **`buildTopAppsStats(bundle, mode: 'all' | 'background')`:**
  - Computes each UID's total mAh, screen-off (background) mAh, active (screen-on = `max(0, total - screenOff)`) mAh, percentage share of the mode's total across all UIDs, `backgroundRatio`, friendly name, and `isSystem`.
  - Sorts descending by active mode's mAh (`totalMah` or `screenOffMah`), filtering out `<= 0` entries.
- **`toPlainActionCards(bundle, overnight)`:**
  - Maps each `Finding` in `bundle.findings` to a plain-English card `{ id, severity, title, plainSummary, actionStep, targetTab: 'overview' | 'window' | 'apps' | 'wakelocks' | 'gcm' }` using friendly app names instead of raw UIDs/package IDs:
    - `high-idle-drain` → `targetTab: 'window'`
    - `modem-heartbeat-loop` → `targetTab: 'gcm'` (if `bundle.gcm` exists, else `'window'`)
    - `stopped-app-push-spam` → `targetTab: 'gcm'`
    - `screen-waker` → `targetTab: 'window'`
    - `overnight-poller` → `targetTab: 'wakelocks'`
    - `wifi-scan-waste` → `targetTab: 'window'`
    - `stale-wakelock-timer` → `targetTab: 'wakelocks'`
    - `radio-config-hints` → `targetTab: 'gcm'`

### 4.4 Demo Report (`src/data/demoCapture.ts`)
- Exports `getDemoFiles(): Array<{ name: string; text: string }>` containing realistic, 100% anonymized synthetic dumps (`batterystats.txt`, `packages.txt`, `gcm.txt`, `deviceidle.txt`, `power.txt`, `battery.txt`, `device_config.txt`, `sensors.txt`) spanning an evening session (`78% → 44%`), a 6.5h overnight sleep window (`44% → 30%`, with 2-minute cellular heartbeats, screen-waker notifications, and background polling), and a morning session (`30% → 18%`), using recognizable popular app package IDs (e.g. `com.instagram.android`, `com.zhiliaoapp.musically`, `com.whatsapp`, `com.snapchat.android`, `com.life360.android.safetymapd`, `com.ezviz`) and RFC-reserved `2001:db8::bc` / generic carrier `"DemoLTE"` / generic build `"demo/pixel8/demo:15/..."` with zero personal identifiers.
- Clicking **"Try Demo Report"** on the landing screen feeds `getDemoFiles()` straight through the real `parseBundle` pipeline (or Worker) so the demo exercises the exact real app code and lands in **Statistical View**.

### 4.5 Theme-Aware `TimelineCanvas`
- `TimelineCanvasProps` accepts `theme?: 'light' | 'dark'` (default `'dark'`).
- Inside `draw()`, picks a dedicated `LIGHT_PALETTE` or `DARK_PALETTE` for canvas background, lane alternating fill, gridlines, axis text, battery `%` stroke, `charge` mAh stroke, charging shade, brush overlay, and crosshair so Light mode has high-contrast dark text on soft tonal M3 surface and Dark mode retains crisp bright lines on dark M3 surface.

---

## 5. Left to the Builder

- Exact SVG icon paths (inline crisp 18–20px Material-style SVGs, no external icon font network request so app stays 100% offline-capable).
- Exact spacing, card shadows/tonal elevations, responsive grid breakpoints, and donut SVG stroke width/radius.
- Exact wording tweaks for friendly headlines as long as they stay jargon-free and accurate to the underlying numbers.
