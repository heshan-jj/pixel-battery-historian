# Pixel Battery Historian Web App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a pure client-side, Battery Historian–style React + TypeScript web app in `d:\Code\Projects\pixel-8` that parses 20–30 MB Android ADB battery dumps in a Web Worker and renders an interactive Canvas 2D timeline plus live window forensics, app drain tables, wakelock/wakeup tables, GCM diagnostics, and automated findings.

**Architecture:** A Vite + React + TypeScript SPA with zero backend and zero external charting libraries. Uploaded files (`batterystats.txt` required; 7 optional companion dumps matched by filename and content-header sniffing) are parsed off the main thread in a Web Worker into compact sorted interval arrays and point-event lists. A custom HTML5 Canvas 2D timeline handles zoom, pan, crosshair, and brush selection at 60fps; brushing queries the pre-built arrays via binary search in milliseconds to update the forensics panels.

**Tech Stack:** Vite, React 19, TypeScript, Vitest, `@testing-library/react`, `jsdom`, HTML5 Canvas 2D, Web Workers, plain modular CSS.

**Spec:** [2026-12-20-battery-historian-webapp-design.md](file:///d:/Code/Projects/pixel-8/docs/superpowers/specs/2026-12-20-battery-historian-webapp-design.md)

## Global Constraints

- Pure static client-side SPA (`dist/`); no backend server, no live ADB/WebUSB execution, no database, no data leaves the browser.
- Minimal dependencies: no charting library (custom Canvas 2D timeline) and no heavy UI component library (plain CSS).
- Must accept either a single `batterystats.txt` or a multi-file/folder drop with optional companion dumps (`packages.txt`, `gcm.txt`, `deviceidle.txt`, `power.txt`, `battery.txt`, `device_config.txt`, `sensors.txt`).
- All parsers must strip leading UTF-8 BOM (`\uFEFF`) and normalize `\r\n` / `\r` to `\n`.
- Never commit personal phone dumps into the repository; unit tests use small anonymized synthetic fixtures only.
- Target environment: Node 24 / npm 12 in `d:\Code\Projects\pixel-8`; initialize git repo on Task 1 before first commit.
- Stale partial wakelocks (`running for` ≥ 90% of screen-off time while CPU awake < 20% or `power.txt` shows `PowerManagerService.WakeLocks: ref count=0`) must be flagged as stats timer leaks, never as active CPU blockers.

## Review Focus

- **Windows PowerShell UTF-8 BOM + CRLF input:** Files starting with `\uFEFF` and ending with `\r\n` must classify and parse identically to LF UTF-8 (pinned in Task 1 & Task 3).
- **Dec 31 → Jan 1 year rollover in Format 2 `MM-DD` timestamps:** Timestamps crossing midnight Dec 31 must advance the year monotonically rather than jumping backward 365 days (pinned in Task 3).
- **Single-file upload (`batterystats.txt` only):** UID resolution falls back to packages scraped from history/jobs + system UIDs, optional panels degrade cleanly without crashing, and stale `AudioMix` detection still triggers via low CPU awake % when `power.txt` is absent (pinned in Task 3, Task 4 & Task 7).
- **Token disambiguation & screen-off mAh sum accuracy:** Bare `+wake_lock`/`-wake_lock` flags must not collide with named `+wake_lock=u0a137:"GCM_READ"` acquisitions, and `(on battery, screen off/doze)` totals must sum only top-level component keys (ignoring `:bg`, `:fg`, `:fgs`, `:cached` breakdowns) (pinned in Task 3).
- **Malformed/empty/unsupported input:** Empty files or unrecognized text must surface a clear user-facing error banner rather than crashing the Worker or rendering `NaN` metrics (pinned in Task 3 & Task 7).

---

## File Structure

```text
d:\Code\Projects\pixel-8\
├── package.json
├── tsconfig.json
├── vite.config.ts
├── index.html
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── styles.css
│   ├── types/battery.ts
│   ├── parsers/
│   │   ├── textUtils.ts
│   │   ├── classifyFiles.ts
│   │   ├── parseCompanions.ts
│   │   ├── parseGcm.ts
│   │   ├── parseBatteryStats.ts
│   │   └── index.ts
│   ├── analysis/
│   │   ├── windowForensics.ts
│   │   ├── diagnostics.ts
│   │   └── timelineHelpers.ts
│   ├── worker/parseWorker.ts
│   └── components/
│       ├── DropZone.tsx
│       ├── TimelineCanvas.tsx
│       ├── OverviewTab.tsx
│       ├── WindowForensicsTab.tsx
│       ├── AppsTab.tsx
│       ├── WakelocksTab.tsx
│       └── GcmSystemTab.tsx
└── tests/
    ├── fixtures/syntheticDumps.ts
    ├── classifyAndCompanions.test.ts
    ├── parseGcm.test.ts
    ├── parseBatteryStats.test.ts
    ├── windowForensics.test.ts
    ├── diagnostics.test.ts
    ├── timelineHelpers.test.ts
    └── appSmoke.test.tsx
```

---

### Task 1: Project Scaffold, Shared Types, Text Utilities & File Classifier

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`
- Create: `src/types/battery.ts`
- Create: `src/parsers/textUtils.ts`
- Create: `src/parsers/classifyFiles.ts`
- Create: `tests/fixtures/syntheticDumps.ts`
- Test: `tests/classifyAndCompanions.test.ts`

**Interfaces:**
- Produces in `src/types/battery.ts`: `DumpKind` (`'batterystats' | 'packages' | 'gcm' | 'deviceidle' | 'power' | 'battery' | 'device_config' | 'sensors' | 'unknown'`), `StateKey` (`'screen' | 'running' | 'doze' | 'power_save' | 'mobile_radio' | 'cellular_high_tx_power' | 'wifi_connected' | 'wifi_scan' | 'audio' | 'sensor' | 'plugged'`), `Interval` (`{ start: number; end: number }`), `LabeledInterval` (`{ start: number; end: number; label: string }`), `BatterySample` (`{ ts: number; level: number; chargeMah?: number; voltMv?: number; tempC?: number; plugged: boolean }`), `HistoryEvent` (`{ ts: number; kind: 'wake_reason' | 'wake_lock' | 'job' | 'fg' | 'tmpwhitelist' | 'screenwake'; uid: string; name: string; raw?: string }`), `UidPowerRow`, `WakeLockRow`, `DailyIdleRow`, `BatteryStatsData`, `GcmData`, `DeviceIdleData`, `PowerData`, `BatteryServiceData`, `DeviceConfigData`, `Finding`, `WindowForensicsResult`, `ParsedBundle`.
- Produces in `src/parsers/textUtils.ts`:
  - `normalizeText(raw: string): string`
  - `parseDurationMs(text: string): number` (handles `2d 6h 21m 12s 400ms`, `18h 46m 20s 397ms`, `54002331ms`, `0ms`)
  - `parseBytes(text: string): number` (handles `1.17GB`, `137.49MB`, `854.96KB`, `0B`)
  - `formatUid(uid: string, uidMap: Record<string, string[]>): string`
- Produces in `src/parsers/classifyFiles.ts`:
  - `classifyFile(filename: string, headText: string): DumpKind`

- [ ] **Step 1: Initialize git repo and scaffold Vite + React + TypeScript + Vitest config**

Initialize git (`git init`), create `.gitignore` (`node_modules`, `dist`), `package.json` (deps: `react`, `react-dom`; devDeps: `vite`, `@vitejs/plugin-react`, `typescript`, `@types/react`, `@types/react-dom`, `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`; scripts: `dev`, `build`, `test`), `tsconfig.json`, `vite.config.ts` (with `test: { environment: 'jsdom' }`), and `index.html`, then install packages with `npm install`.

- [ ] **Step 2: Define shared data model in `src/types/battery.ts` and synthetic Android DP21 fixtures in `tests/fixtures/syntheticDumps.ts`**

Create `src/types/battery.ts` exporting all interfaces listed in `Produces`. Create `tests/fixtures/syntheticDumps.ts` with anonymized snippets matching Section 4.1 of the spec (`SAMPLE_BATTERYSTATS`, `SAMPLE_PACKAGES`, `SAMPLE_GCM`, `SAMPLE_DEVICEIDLE`, `SAMPLE_POWER`, `SAMPLE_BATTERY`, `SAMPLE_DEVICE_CONFIG`, `SAMPLE_SENSORS`).

- [ ] **Step 3: Write failing tests for `textUtils` and `classifyFile` in `tests/classifyAndCompanions.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { normalizeText, parseDurationMs, parseBytes } from '../src/parsers/textUtils';
import { classifyFile } from '../src/parsers/classifyFiles';
import { SAMPLE_BATTERYSTATS, SAMPLE_GCM, SAMPLE_PACKAGES } from './fixtures/syntheticDumps';

describe('textUtils', () => {
  it('strips UTF-8 BOM and normalizes CRLF', () => {
    expect(normalizeText('\uFEFFline1\r\nline2\rline3')).toBe('line1\nline2\nline3');
  });

  it('parses Android duration strings and byte sizes', () => {
    expect(parseDurationMs('2d 6h 21m 12s 400ms')).toBe(195672400);
    expect(parseDurationMs('0ms')).toBe(0);
    expect(parseBytes('1.17GB')).toBeCloseTo(1.17 * 1024 ** 3, -3);
    expect(parseBytes('137.49MB')).toBeCloseTo(137.49 * 1024 ** 2, -2);
  });
});

describe('classifyFile', () => {
  it('classifies by header even when renamed and prefixed with UTF-8 BOM + CRLF', () => {
    expect(classifyFile('dump1.txt', '\uFEFF' + SAMPLE_BATTERYSTATS.replace(/\n/g, '\r\n'))).toBe('batterystats');
    expect(classifyFile('mystery.log', SAMPLE_GCM)).toBe('gcm');
    expect(classifyFile('uids.txt', SAMPLE_PACKAGES)).toBe('packages');
  });

  it('returns unknown for unrecognized files', () => {
    expect(classifyFile('notes.txt', 'hello world')).toBe('unknown');
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npx vitest run tests/classifyAndCompanions.test.ts`
Expected: FAIL (modules not found).

- [ ] **Step 5: Implement `src/parsers/textUtils.ts` and `src/parsers/classifyFiles.ts`**

Implement `normalizeText`, `parseDurationMs`, `parseBytes`, `formatUid` (including well-known system UIDs `0`, `1000`, `1001`, `1002`, `1010`, `1041`, `1046`, `1047`, `1073`, `2000`, `-5`), and `classifyFile` (header sniffing first on normalized first 4 KB: `Battery History [Format:` or `Statistics since last charge:` → `batterystats`, `SERVICE com.google.android.gms/.gcm.GcmService` → `gcm`, `Current Battery Service state:` → `battery`, `mWakefulness=` / `POWER MANAGER (dumpsys power)` → `power`, `Whitelist user apps:` / `Idling history:` → `deviceidle`, `SensorService Version:` → `sensors`, `package:` + `uid:` → `packages`, `build_fingerprint=` / `preferred_network_mode=` → `device_config`; then filename fallback).

- [ ] **Step 6: Run tests and verify pass**

Run: `npx vitest run tests/classifyAndCompanions.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

Run: `git add . && git commit -m "chore: scaffold vite react app, shared types, text utils, and file classifier"`

---

### Task 2: Companion File & `GcmService` Parsers

**Files:**
- Create: `src/parsers/parseCompanions.ts`
- Create: `src/parsers/parseGcm.ts`
- Modify: `tests/classifyAndCompanions.test.ts`
- Create: `tests/parseGcm.test.ts`

**Interfaces:**
- Consumes: `src/types/battery.ts`, `normalizeText` from `src/parsers/textUtils.ts`.
- Produces in `src/parsers/parseCompanions.ts`:
  - `parsePackages(raw: string): Record<string, string[]>`
  - `parseBattery(raw: string): BatteryServiceData`
  - `parsePower(raw: string): PowerData`
  - `parseDeviceIdle(raw: string): DeviceIdleData`
  - `parseDeviceConfig(raw: string): DeviceConfigData`
  - `parseSensors(raw: string): Record<number, string>`
- Produces in `src/parsers/parseGcm.ts`:
  - `parseGcm(raw: string): GcmData`

- [ ] **Step 1: Write failing tests for all 6 companion parsers and `parseGcm`**

Add tests in `tests/classifyAndCompanions.test.ts` verifying:
- `parsePackages` maps `uid:10285` → both `u0a285` and `10285`.
- `parseBattery` extracts `level: 20`, `chargeCounterMah: 920`, `voltageMv: 3903`, `tempC: 33.7`, `health: 'Good'`.
- `parsePower` extracts `wakefulness: 'Dozing'`, active `wakeLocks`, and `suspendBlockers` (`PowerManagerService.WakeLocks` refCount `0`).
- `parseDeviceIdle` extracts `userWhitelist` (`io.heckel.ntfy`, `com.akylas.enforcedoze`), `inactiveTimeout`, and `idlingHistory` entries.
- `parseDeviceConfig` parses `key=value` lines, detects `has5gNr: true` for `preferred_network_mode=27,27` (and `false` for `9,9`), and `hasEmptyDsdsSlot: true` for `multisim_config=dsds` + `operator_alpha=,Carrier`.
- `parseSensors` maps `0x01010001` (int `16842753`) → `'ICM45631 Accelerometer'`.

Create `tests/parseGcm.test.ts` verifying `parseGcm(SAMPLE_GCM)` extracts:
- `connectedEndpoint`, `heartbeatAlarmText`, `mobileAdaptiveEnabled: false`, `wifiAdaptiveEnabled: true`, `wifiIntervalsMs` (e.g. `[830000]`),
- `serverHbMedianIntervalSec` (~121.6s from consecutive `Received Server HB` lines),
- `hourlySummary` rows (`hourUtc`, `conns`, `drops`, `primaryError`, `hiPri`, `delay`, `maxLatSec`),
- `incidents` (`id`, `timestampUtc`, `rootFailure`, `networkPath`),
- `stoppedAppHighPriSpam` (e.g. `[{ pkg: 'com.example.cam', count: 3 }]`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/classifyAndCompanions.test.ts tests/parseGcm.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/parsers/parseCompanions.ts` and `src/parsers/parseGcm.ts`**

Implement each parser against the Section 4.1 grammars using `normalizeText`. For `preferred_network_mode`, check membership in `NR_MODES = new Set([23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33])`. For `parseGcm`, compute median spacing between consecutive `Received Server HB` timestamps (ignoring gaps > 3600s).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/classifyAndCompanions.test.ts tests/parseGcm.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

Run: `git add src/parsers/parseCompanions.ts src/parsers/parseGcm.ts tests/classifyAndCompanions.test.ts tests/parseGcm.test.ts && git commit -m "feat: add companion dump and GcmService parsers"`

---

### Task 3: `batterystats.txt` Streaming Parser & Bundle Orchestrator

**Files:**
- Create: `src/parsers/parseBatteryStats.ts`
- Create: `src/parsers/index.ts`
- Test: `tests/parseBatteryStats.test.ts`

**Interfaces:**
- Consumes: `src/types/battery.ts`, `src/parsers/textUtils.ts`, `src/parsers/classifyFiles.ts`, `src/parsers/parseCompanions.ts`, `src/parsers/parseGcm.ts`.
- Produces in `src/parsers/parseBatteryStats.ts`:
  - `parseBatteryStats(raw: string, onProgress?: (pct: number) => void): BatteryStatsData`
- Produces in `src/parsers/index.ts`:
  - `parseBundle(files: Array<{ name: string; text: string }>, onProgress?: (pct: number) => void): ParsedBundle`

- [ ] **Step 1: Write failing tests in `tests/parseBatteryStats.test.ts`**

Pin all core parsing behaviors plus the Review Focus edge cases:
1. Parses `SAMPLE_BATTERYSTATS` (with BOM + CRLF injected) into:
   - `history.startTs`, `history.endTs`, `history.samples` (battery `%` + `chargeMah`),
   - boolean state `intervals` (`screen`, `running`, `doze`, `power_save`, `mobile_radio`, `cellular_high_tx_power`, `wifi_connected`, `wifi_scan`, `audio`, `sensor`, `plugged`),
   - `topAppIntervals` (foreground app while screen on),
   - `events` (`wake_reason`, `wake_lock`, `job`, `fg`, `tmpwhitelist`, `screenwake`),
   - **Token disambiguation test:** bare `+wake_lock` flips boolean flag, while `+wake_lock=u0a137:"GCM_READ"` records a `HistoryEvent` without clearing/corrupting the bare flag.
2. **Dec 31 → Jan 1 rollover test:** `TIME: 2026-12-31-23-55-00` followed by `12-31 23:59:00.000 050 ...` and `01-01 00:05:00.000 049 ...` produces strictly increasing epoch timestamps (`+600000ms` delta, year `2027`).
3. **Daily stats test:** `Discharge screen off device idle time: 2d 6h 21m 12s 400ms` yields `idlePctPerHour ≈ 1.84` (`100 / 54.353`).
4. **Screen-off mAh sum accuracy test:** `(on battery, screen off/doze) cpu=3.02 cpu:bg=3.02 mobile_radio=92.7 mobile_radio:bg=61.0 mobile_radio:cached=31.7 wakelock=25.0 (6h 11m 8s 183ms)` sums to `120.72` (top-level keys only — NOT double-counting `:bg`/`:cached`).
5. **Summary & wakelocks test:** extracts `learnedCapacityMah`, `cellularDrainMah`, `cellularOosPct`, `wifiDrainMah`, `wifiDisconnPct`, `kernelWakeLocks`, `partialWakeLocks` (including `runningForMs: 54002331`), `wakeupReasons`, and per-UID network bytes (`mobileRxBytes`, `mobileTxBytes`).
6. **Single-file UID fallback test:** `parseBundle([{ name: 'batterystats.txt', text: SAMPLE_BATTERYSTATS }])` resolves package names scraped from `+top=`/`+fg=`/`+job=` even without `packages.txt`.
7. **Error handling test:** `parseBundle([{ name: 'bad.txt', text: 'not a dump' }])` throws a descriptive error (`No valid batterystats.txt found`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/parseBatteryStats.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/parsers/parseBatteryStats.ts` and `src/parsers/index.ts`**

Single-pass line scanner over `normalizeText(raw)` (avoiding `.split('\n')` giant-array allocation by scanning `indexOf('\n')` and reporting `onProgress` every ~10k lines):
- State machine switches across sections: `HISTORY` → `DAILY_STATS` → `STATS_SINCE_CHARGE` (connectivity, global power, per-UID power, kernel/partial/wakeup lists, per-UID detail blocks).
- Support Format 2 (`MM-DD HH:MM:SS.mmm LLL ...`) as primary, with monotonic year rollover when month wraps `12 → 1`; include Format 1 (`+XdYh...`) best-effort fallback using `TIME:`/`RESET:TIME:` anchors.
- Cap retained raw trace lines only to lines containing at least one state/event token (skip blank timestamp-only lines like `12-20 10:42:17.528 019`).
- In `parseBundle`, classify all files, require `batterystats`, parse any present companion files, merge `packages.txt` + scraped UID→package names, and attach `detectOvernightWindow` + `runDiagnostics` once Task 4 is added (initially return empty/placeholder arrays or wire in Task 4).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/parseBatteryStats.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

Run: `git add src/parsers/parseBatteryStats.ts src/parsers/index.ts tests/parseBatteryStats.test.ts && git commit -m "feat: add streaming batterystats parser and bundle orchestrator"`

---

### Task 4: Overnight Window Detection, Binary-Search Window Forensics & Automated Diagnostics

**Files:**
- Create: `src/analysis/windowForensics.ts`
- Create: `src/analysis/diagnostics.ts`
- Modify: `src/parsers/index.ts` (wire `overnightWindow` and `findings` into `ParsedBundle`)
- Test: `tests/windowForensics.test.ts`
- Test: `tests/diagnostics.test.ts`

**Interfaces:**
- Consumes: `BatteryStatsData`, `ParsedBundle` from `src/types/battery.ts`.
- Produces in `src/analysis/windowForensics.ts`:
  - `detectOvernightWindow(history: BatteryStatsData['history']): Interval | null`
  - `computeWindowForensics(bundle: ParsedBundle, startTs: number, endTs: number): WindowForensicsResult`
- Produces in `src/analysis/diagnostics.ts`:
  - `runDiagnostics(bundle: ParsedBundle, overnight: WindowForensicsResult | null): Finding[]`

- [ ] **Step 1: Write failing tests in `tests/windowForensics.test.ts` and `tests/diagnostics.test.ts`**

In `tests/windowForensics.test.ts`:
- `detectOvernightWindow`: coalesces unplugged `screen=false` spans across 10s screen-waker pulses (≤ 60s), splits across > 60s screen-on or `+plugged` spans, ignores spans < 2h, and prefers the most recent span ≥ 4h.
- `computeWindowForensics`: given `[startTs, endTs]`, computes exact `levelStart`, `levelEnd`, `chargeDeltaMah`, `pctPerHour`, `avgMa`, clamped state durations (`screen`, `running`, `mobile_radio`, `cellular_high_tx_power`, `wifi_connected`, `sensor`, `audio`), `cp2apCount`, `gcmReadCount`, `cp2apMedianSec`, `gcmReadMedianSec`, ranked `wakeReasons`, `wakeLocks`, `jobs`, `fgs`, `tmpWhitelists`, `screenWakes`, `topApps`, and filtered `events` slice.

In `tests/diagnostics.test.ts` (testing all 8 rules from Section 5):
1. High idle drain (> 1.0%/hr) → `critical`.
2. Modem / GCM heartbeat loop (overnight `mobile_radio` > 40% or `gcmReadMedianSec` < 300s) → `critical`.
3. Stopped-app HIGH-priority push spam (`gcm.txt` `com.example.cam`) → `warning`.
4. Screen-waker app (≥ 5 screen wakes during overnight window) → `warning`.
5. Frequent overnight poller (> 20 wakelocks from a single user app overnight) → `warning`.
6. Disconnected Wi-Fi scan waste (`wifiDisconnPct` > 70% and > 15 idle scans or > 50 mAh screen-off Wi-Fi drain) → `info`/`warning`.
7. **Stale `AudioMix` timer cross-check (both with and without `power.txt`):** partial wakelock with `runningForMs` ≥ 90% of screen-off time while `power.txt` `PowerManagerService.WakeLocks` refCount === 0 (or CPU awake < 20% when `power.txt` omitted) produces an `info` finding explaining it is a stats timer leak, not active CPU drain.
8. Radio config hints (5G NR enabled, DSDS empty slot, or `oos` > 5%) → `info`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/windowForensics.test.ts tests/diagnostics.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/analysis/windowForensics.ts`, `src/analysis/diagnostics.ts`, and wire into `src/parsers/index.ts`**

Use binary search (`lowerBound`) over sorted `Interval[]` and `HistoryEvent[]` so `computeWindowForensics` runs in $O(\log N + K)$ time. Update `parseBundle` in `src/parsers/index.ts` to populate `overnightWindow` and `findings`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/windowForensics.test.ts tests/diagnostics.test.ts tests/parseBatteryStats.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

Run: `git add src/analysis/ src/parsers/index.ts tests/windowForensics.test.ts tests/diagnostics.test.ts && git commit -m "feat: add overnight coalescing detector, window forensics, and diagnostics engine"`

---

### Task 5: Web Worker, Base Styles & DropZone + ADB Capture Helper

**Files:**
- Create: `src/worker/parseWorker.ts`
- Create: `src/components/DropZone.tsx`
- Create: `src/styles.css`

**Interfaces:**
- Consumes: `parseBundle` from `src/parsers/index.ts`, `ParsedBundle` from `src/types/battery.ts`.
- Produces in `src/worker/parseWorker.ts`:
  - Incoming message: `{ type: 'parse'; files: Array<{ name: string; file: File }> }` (reads files via `file.text()` inside the Worker so the main thread never blocks on reading 25 MB!).
  - Outgoing messages: `{ type: 'progress'; pct: number; stage: string }`, `{ type: 'done'; bundle: ParsedBundle }`, `{ type: 'error'; message: string }`.
- Produces in `src/components/DropZone.tsx`:
  - `DropZone({ onFilesSelected, loading, progress, error }: DropZoneProps)` — supports drag-and-drop (files and folders via `webkitGetAsEntry` recursion), file picker (`multiple`), folder picker (`webkitdirectory`), progress bar, error banner, and collapsible **Copy ADB Capture Command** panel with PowerShell and Bash tabs emitting the exact Section 6 `device_config.txt` `key=value` format.

- [ ] **Step 1: Implement `src/worker/parseWorker.ts`**

Wire Worker `onmessage` to read `File` objects with `await file.text()`, post stage/percent progress, call `parseBundle`, and catch/report errors cleanly via `{ type: 'error', message }`.

- [ ] **Step 2: Implement `src/styles.css` and `src/components/DropZone.tsx`**

Create a clean, compact dark-mode-first technical telemetry stylesheet (`src/styles.css`) with CSS custom properties, responsive KPI cards, sortable table styles, severity badges, and timeline layout. Implement `DropZone.tsx` with folder traversal (`FileSystemDirectoryEntry`), single/multi-file drop, progress indicator, error display, and copy-to-clipboard PowerShell & Bash ADB capture snippets.

- [ ] **Step 3: Verify TypeScript compilation**

Run: `npx tsc --noEmit`
Expected: Exit code 0 with zero errors.

- [ ] **Step 4: Commit**

Run: `git add src/worker/parseWorker.ts src/components/DropZone.tsx src/styles.css && git commit -m "feat: add Web Worker parser and DropZone with ADB capture helper"`

---

### Task 6: Interactive Canvas 2D Timeline (`TimelineCanvas`)

**Files:**
- Create: `src/analysis/timelineHelpers.ts`
- Create: `src/components/TimelineCanvas.tsx`
- Test: `tests/timelineHelpers.test.ts`

**Interfaces:**
- Consumes: `BatteryStatsData['history']`, `Interval` from `src/types/battery.ts`.
- Produces in `src/analysis/timelineHelpers.ts`:
  - `tsToX(ts: number, viewStart: number, viewEnd: number, width: number): number`
  - `xToTs(x: number, viewStart: number, viewEnd: number, width: number): number`
  - `zoomRange(viewStart: number, viewEnd: number, fullStart: number, fullEnd: number, anchorTs: number, factor: number): Interval`
  - `panRange(viewStart: number, viewEnd: number, fullStart: number, fullEnd: number, deltaMs: number): Interval`
  - `sampleAtTs(history: BatteryStatsData['history'], ts: number): { level?: number; chargeMah?: number; activeStates: string[]; topApp?: string }`
- Produces in `src/components/TimelineCanvas.tsx`:
  - `TimelineCanvas({ history, overnightWindow, brush, onBrushChange }: TimelineCanvasProps)`

- [ ] **Step 1: Write failing tests for timeline math in `tests/timelineHelpers.test.ts`**

Test `tsToX`/`xToTs` round-trip, `zoomRange` clamping to `[fullStart, fullEnd]` and preserving `anchorTs` screen position, `panRange` clamping to bounds, and `sampleAtTs` binary-search lookup returning accurate battery `%`, `chargeMah`, active boolean states, and `topApp`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/timelineHelpers.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/analysis/timelineHelpers.ts` and `src/components/TimelineCanvas.tsx`**

Implement the pure math helpers, then build `TimelineCanvas.tsx`:
- DPR-aware responsive `<canvas>` (`ResizeObserver`) with left label gutter (~120px) + plot area.
- Top ~140px dual-axis Battery `%` (0–100) + Fuel-Gauge `charge` (mAh) curve with green charging (`plugged`) background bands.
- 9 synced horizontal swimlanes (~24px each): `Screen ON`, `CPU Awake`, `Deep Doze`, `Power Save`, `Mobile Radio`, `High-TX Power`, `Wi-Fi Connected`, `Top App` (hashed palette per package), and `Wakeups` (`cp2ap_wakeup` & `rtc-alarm0` ticks).
- Controls bar: `Pan` / `Brush` mode toggle (`Shift+drag` always brushes), `Full`, `Last 24h`, `Longest Idle (Overnight)`, `Reset Zoom`, and `Clear Brush`.
- Wheel zoom around cursor, horizontal drag pan, drag brush with highlighted overlay, and synced crosshair tooltip using `sampleAtTs`.

- [ ] **Step 4: Run tests and TypeScript check**

Run: `npx vitest run tests/timelineHelpers.test.ts && npx tsc --noEmit`
Expected: PASS and zero TS errors.

- [ ] **Step 5: Commit**

Run: `git add src/analysis/timelineHelpers.ts src/components/TimelineCanvas.tsx tests/timelineHelpers.test.ts && git commit -m "feat: add Canvas 2D Battery Historian timeline with zoom, pan, and brush"`

---

### Task 7: Forensics Tabs, App Wiring & End-to-End Verification

**Files:**
- Create: `src/components/OverviewTab.tsx`
- Create: `src/components/WindowForensicsTab.tsx`
- Create: `src/components/AppsTab.tsx`
- Create: `src/components/WakelocksTab.tsx`
- Create: `src/components/GcmSystemTab.tsx`
- Create: `src/App.tsx`, `src/main.tsx`
- Test: `tests/appSmoke.test.tsx`

**Interfaces:**
- Consumes: `ParsedBundle`, `WindowForensicsResult`, `computeWindowForensics`, `TimelineCanvas`, `DropZone`.
- Produces: Complete wired SPA in `src/App.tsx` with persistent `TimelineCanvas` above the 5 tabs (`Overview & Findings`, `Window Forensics`, `Apps`, `Wakelocks & Wakeups`, `GCM & System`) and top header bar (`Loaded files` pills + `Load new capture` button).

- [ ] **Step 1: Implement the 5 tab components and wire `src/App.tsx` + `src/main.tsx`**

- `OverviewTab.tsx`: KPI strip (learned capacity/health, total & screen-off discharge, overnight `%/hr` & `mA`, cellular vs Wi-Fi drain, build/carrier), Automated Findings list with severity badges + evidence + recommended action, and 10-day Daily Idle Trend bar chart (`%/hr`).
- `WindowForensicsTab.tsx`: Displays active window (`brush ?? overnightWindow ?? full`), `%`/`mAh` delta, `%/hr`, avg `mA`, state duration horizontal bars, `cp2ap`/`GCM_READ` counts & median intervals, ranked tables (Wakeup Reasons, `+wake_lock`, `+job`, `+fg`, `+tmpwhitelist`, Foreground Apps, Screen Wakes), and searchable/paginated (500/page) raw event trace.
- `AppsTab.tsx`: `Screen-Off / Doze` (default) vs `Total` toggle, search box, sortable columns (`App`, `mAh`, `Mobile Radio`, `CPU`, `Wakelock`, `Screen/Cam/Audio/GPU`, `Mobile/Wi-Fi Bytes`), expandable row detail showing per-UID wakelocks, jobs, and packets.
- `WakelocksTab.tsx`: Filterable tables for `All Kernel Wake Locks`, `All Partial Wake Locks` (highlighting stale timers with a `Stale stats timer` badge), and `All Wakeup Reasons`.
- `GcmSystemTab.tsx`: Renders GCM heartbeat config, Server HB spacing, 24h hourly drops table, outages, stopped-app HIGH-priority push spam, Doze whitelist & settings, active `power` wakelocks/suspend blockers, and `device_config` radio/SIM settings — gracefully showing compact "Drop `<filename>` to unlock this section" cards when optional files are absent.
- `App.tsx`: Manages Worker lifecycle, `ParsedBundle` state, `brush` state (defaults `WindowForensics` to `overnightWindow`), active tab, and memoized `computeWindowForensics`.

- [ ] **Step 2: Write end-to-end component smoke tests in `tests/appSmoke.test.tsx`**

Verify using `@testing-library/react` + `parseBundle`:
1. Landing screen renders drop zone and copyable ADB capture commands.
2. Rendering the dashboard with a **single-file `batterystats.txt` bundle** (no companions) renders Overview findings, Apps table (with scraped package names), Wakelocks (with stale `AudioMix` badge), and GCM & System graceful degradation prompts without crashing.
3. Rendering with a **full bundle** (all 8 files) populates GCM heartbeat stats, stopped-app push spam (`com.example.cam`), Doze user whitelist (`io.heckel.ntfy`), and switches cleanly across all 5 tabs.
4. Invalid/empty upload displays an accessible error alert banner.

- [ ] **Step 3: Run full test suite and production build**

Run: `npx vitest run` and `npm run build`
Expected: All unit & smoke tests PASS; `dist/` builds cleanly with zero TypeScript or Vite errors.

- [ ] **Step 4: Commit**

Run: `git add src/ tests/appSmoke.test.tsx && git commit -m "feat: add forensics tabs, app wiring, and end-to-end smoke tests"`

---

## Self-Review Check (Completed)
- **Spec coverage:** Every requirement in Sections 1–6 (single & multi-file/folder drop, header sniffing, BOM/CRLF handling, Format 2 + Format 1 fallback, 9 timeline swimlanes + dual battery/mAh curve, zoom/pan/brush/crosshair, overnight coalescing detector, 8 automated findings including stale `AudioMix` cross-check, 10-day idle trend, all 5 tabs, PowerShell/Bash capture helper, privacy) maps to an explicit task.
- **Type & interface consistency:** Shared types live in `src/types/battery.ts` and every task lists exact `Consumes`/`Produces` signatures.
- **Review Focus:** All 5 high-risk edge cases have explicit pinned tests in their owning tasks.
