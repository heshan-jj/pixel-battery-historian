# Material 3 Redesign & Dual-View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the Pixel Battery Historian web app with a pure-CSS Material 3 Light & Dark design system, a plain-English **Statistical View** (default for non-technical users) alongside the existing **Advanced View** via an M3 segmented toggle, theme-aware Canvas 2D rendering, and a 1-click anonymized **Try Demo Report** onboarding flow.

**Architecture:** Zero new runtime dependencies. Two pure analysis modules (`friendlyApps.ts`, `plainSummary.ts`) translate parsed `ParsedBundle` data into human-readable app names, a plain-English Battery Story, 5 power categories, and plain action cards with Advanced-tab deep links. `styles.css` defines official Material 3 Light & Dark tonal tokens aliased onto existing CSS variables so all 5 existing Advanced tabs inherit M3 styling automatically; `TimelineCanvas` switches palettes on `theme`. `App.tsx` adds an M3 Top App Bar with `Statistical | Advanced` segmented control, persisted Light/Dark theme toggle, and Demo Report loader.

**Tech Stack:** Vite, React 19, TypeScript, Vitest, `@testing-library/react`, `jsdom`, pure CSS M3 tokens, inline SVG charts & icons, HTML5 Canvas 2D.

**Spec:** [2026-12-20-material3-dual-view-design.md](file:///d:/Code/Projects/pixel-8/docs/superpowers/specs/2026-12-20-material3-dual-view-design.md)

## Global Constraints

- Pure static client-side SPA (`dist/`); zero new runtime npm dependencies (no `@material/web`, no MUI, no charting library, no external icon font CDN).
- Do NOT modify `src/types/battery.ts` or `src/parsers/parseBatteryStats.ts` (all Statistical View metrics compute strictly from existing `ParsedBundle` fields).
- All existing parser & analysis unit tests must continue passing unmodified.
- Model-agnostic battery health: show learned capacity (`mAh`) + Android health string without hardcoding Pixel 8 design capacity `%`.
- Demo dataset (`src/data/demoCapture.ts`) must be 100% anonymized synthetic data (RFC `2001:db8::bc`, generic carrier `DemoLTE`, zero personal IDs/serials/IPs) and flow through the real `parseBundle` pipeline.
- Default view on loading any capture (uploaded or demo) is **Statistical View**, with a 1-click M3 segmented toggle to **Advanced View**.

## Review Focus

- **Unknown packages & system UIDs in `resolveFriendlyAppName`:** System UIDs (`1000`, `0`, `-5`) and unknown packages (`com.acme.sleep_tracker.android`) must return clean human-readable names, never empty strings or raw `u0a...` when a package exists (pinned in Task 1).
- **Empty / minimal single-file dumps in Statistical View:** When `overnightWindow` is `null`, `dailyIdle` is empty, `uids` total `0 mAh`, or optional companions are omitted, `plainSummary` and `StatisticalView` must render graceful fallbacks with zero `NaN%` or invalid SVG arcs (pinned in Task 1 & Task 4).
- **Theme detection in restricted environments (jsdom / iframes):** `App` must safely handle missing `window.matchMedia` or throwing `localStorage`, default to `'light'`, persist toggles to `pbh-theme`, set `document.documentElement.dataset.theme`, and propagate `theme` to `TimelineCanvas` (pinned in Task 2 & Task 4).
- **Real-parser Demo Report fidelity:** `getDemoFiles()` must parse cleanly through `parseBundle` with an auto-detected overnight window (`>= 4h`), non-empty top apps, 5-category rollup, and multiple plain action cards (pinned in Task 1 & Task 4).
- **Statistical → Advanced deep-linking & DropZone preservation:** Clicking `"Inspect in Advanced View →"` on any plain action card must switch to `'advanced'` AND select that card's `targetTab`, while existing `DropZone` accessible controls (`role="tablist"`, `role="alert"`, copyable PowerShell/Bash scripts) remain intact (pinned in Task 3 & Task 4).

---

## File Structure

```text
src/
├── analysis/
│   ├── friendlyApps.ts          # Create (Task 1)
│   └── plainSummary.ts          # Create (Task 1)
├── data/
│   └── demoCapture.ts           # Create (Task 1)
├── components/
│   ├── TimelineCanvas.tsx       # Modify (Task 2 — add Light/Dark palette support)
│   ├── StatisticalView.tsx      # Create (Task 3)
│   └── DropZone.tsx             # Modify (Task 3 — M3 landing, 3-step guide, Try Demo button)
├── App.tsx                      # Modify (Task 4 — M3 app bar, Statistical|Advanced switch, theme toggle, demo loader, deep-links)
└── styles.css                   # Modify (Task 2 — full M3 Light/Dark tonal tokens + Statistical View & M3 component styles)
index.html                       # Modify (Task 2 — clean M3 title & color-scheme meta)
tests/
├── plainSummary.test.ts         # Create (Task 1)
└── appSmoke.test.tsx            # Modify (Task 4 — Statistical default, Advanced switch, theme toggle, Demo Report, deep-links)
```

---

### Task 1: Friendly App Name Resolver, Plain-English Summary Engine & Demo Capture

**Files:**
- Create: `src/analysis/friendlyApps.ts`
- Create: `src/analysis/plainSummary.ts`
- Create: `src/data/demoCapture.ts`
- Test: `tests/plainSummary.test.ts`

**Interfaces:**
- Consumes: `ParsedBundle`, `WindowForensicsResult`, `Finding` from `src/types/battery.ts`, `parseBundle` from `src/parsers/index.ts`, `computeWindowForensics` from `src/analysis/windowForensics.ts`.
- Produces in `src/analysis/friendlyApps.ts`:
  - `export interface FriendlyAppInfo { name: string; packageName?: string; isSystem: boolean }`
  - `export function resolveFriendlyAppName(uid: string, uidPackages: Record<string, string[]>): FriendlyAppInfo`
  - `export function resolveFriendlyPackageName(pkg: string): string`
- Produces in `src/analysis/plainSummary.ts`:
  - `export type AdvancedTabKey = 'overview' | 'window' | 'apps' | 'wakelocks' | 'gcm'`
  - `export interface BatteryStory { headline: string; subtext: string; tone: 'ok' | 'warn' | 'critical'; metrics: { healthLabel: string; overnightLabel: string; screenTimeLabel: string; sleepShareLabel: string } }`
  - `export interface PowerCategoryRow { id: 'mobile' | 'screen' | 'processing' | 'media' | 'wifi_loc'; label: string; mah: number; pct: number; colorVar: string }`
  - `export interface TopAppStatRow { uid: string; name: string; packageName?: string; isSystem: boolean; totalMah: number; activeMah: number; backgroundMah: number; displayMah: number; sharePct: number; backgroundRatio: number }`
  - `export interface PlainActionCard { id: string; severity: 'critical' | 'warning' | 'info'; title: string; plainSummary: string; actionStep: string; targetTab: AdvancedTabKey }`
  - `export function buildBatteryStory(bundle: ParsedBundle, overnight: WindowForensicsResult | null): BatteryStory`
  - `export function buildCategoryBreakdown(bundle: ParsedBundle): PowerCategoryRow[]`
  - `export function buildTopAppsStats(bundle: ParsedBundle, mode: 'all' | 'background'): TopAppStatRow[]`
  - `export function toPlainActionCards(bundle: ParsedBundle, overnight: WindowForensicsResult | null): PlainActionCard[]`
- Produces in `src/data/demoCapture.ts`:
  - `export function getDemoFiles(): Array<{ name: string; text: string }>`

- [ ] **Step 1: Write failing tests in `tests/plainSummary.test.ts`**

Test:
1. `resolveFriendlyAppName`: maps `com.zhiliaoapp.musically` → `TikTok`, `com.android.vending` → `Google Play Store`, `1000` → `Android System` (`isSystem: true`), `-5` → `Mobile Network / Tethering`, unknown `com.acme.sleep_tracker.android` → `Sleep Tracker`, and missing package `u0a999` → `App u0a999` (never empty).
2. `buildBatteryStory`: produces `critical` tone for `> 1.5%/hr`, `warn` for `1.0–1.5%/hr`, `ok` for `<= 1.0%/hr`, and graceful fallback when `overnight === null`; `healthLabel` shows `mAh` + health string without inventing a Pixel-8-only `%`.
3. `buildCategoryBreakdown`: computes 5 categories using `Math.max(sum(mobile_radio), cellularDrainMah ?? 0)` and `Math.max(sum(wifi), wifiDrainMah ?? 0) + gnss + sensors`, omits 0-mAh rows, percentages sum to ~100, and returns `[]` cleanly when all components are 0.
4. `buildTopAppsStats`: sorts descending for both `'all'` and `'background'`, computes `activeMah = max(0, total - screenOff)`, `sharePct`, and `backgroundRatio` without `NaN` when total is 0.
5. `toPlainActionCards`: translates all 8 finding IDs into jargon-free copy using friendly app names (`TikTok`, `Snapchat`, `EZVIZ`, `Life360`) and assigns exact `targetTab` (`modem-heartbeat-loop` → `'gcm'` when `bundle.gcm` present else `'window'`).
6. `getDemoFiles`: parses via real `parseBundle` without throwing, detects an overnight window `>= 4h`, produces `>= 4` categories, `>= 5` top apps, and `>= 5` plain action cards, and contains no personal device IDs/serials.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/plainSummary.test.ts`
Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `src/analysis/friendlyApps.ts`, `src/analysis/plainSummary.ts`, and `src/data/demoCapture.ts`**

Implement curated ~60-app dictionary + smart fallback Title-Case formatter, the 4 pure summary functions, and a realistic anonymized 8-file demo capture generator (`batterystats.txt`, `packages.txt`, `gcm.txt`, `deviceidle.txt`, `power.txt`, `battery.txt`, `device_config.txt`, `sensors.txt`) spanning evening (`78%→44%`), 6.5h overnight (`44%→30%`), and morning (`30%→18%`).

- [ ] **Step 4: Run tests and TypeScript check**

Run: `npx vitest run tests/plainSummary.test.ts && npx tsc --noEmit`
Expected: PASS and zero TS errors.

- [ ] **Step 5: Commit**

Run: `git add src/analysis/friendlyApps.ts src/analysis/plainSummary.ts src/data/demoCapture.ts tests/plainSummary.test.ts && git commit -m "feat: add friendly app resolver, plain-English summary engine, and demo capture"`

---

### Task 2: Material 3 Light & Dark Token System + Theme-Aware `TimelineCanvas`

**Files:**
- Modify: `index.html`
- Modify: `src/styles.css`
- Modify: `src/components/TimelineCanvas.tsx`

**Interfaces:**
- Consumes: `TimelineCanvasProps` in `src/components/TimelineCanvas.tsx`.
- Produces:
  - Full M3 `[data-theme="light"]` and `[data-theme="dark"]` CSS custom properties in `src/styles.css` (aliasing legacy `--bg`, `--surface`, `--surface-2`, `--border`, `--text`, `--text-muted`, `--accent`, `--critical`, `--warning`, `--info`, `--ok` to M3 tonal roles), plus M3 component classes: Top App Bar, Segmented View Switch, Theme Toggle icon button, Tonal/Filled/Outlined buttons, Hero Story Card, Two-Column Statistical grid, Horizontal Active/Background App Bars, Inline SVG Donut card & legend, Plain Action Cards, M3 Landing 3-step onboarding card, and responsive rules.
  - `TimelineCanvasProps` gains optional `theme?: 'light' | 'dark'` (defaults to `'dark'`), switching between high-contrast `LIGHT_PALETTE` and `DARK_PALETTE` inside `draw()` and redrawing when `theme` changes.

- [ ] **Step 1: Update `index.html` and rewrite `src/styles.css` with Material 3 Light & Dark tokens**

Add `<meta name="color-scheme" content="light dark" />` and clean title in `index.html`. Upgrade `src/styles.css` to official Material 3 Light & Dark tonal palettes (Pixel blue seed, elevated tonal surfaces, 16px/24px card radii, pill buttons, segmented controls, state-layer hovers, Statistical View & M3 DropZone styles) while keeping every existing class name used by the 5 Advanced tabs intact and legible in both Light and Dark modes.

- [ ] **Step 2: Add `theme?: 'light' | 'dark'` palette switching to `src/components/TimelineCanvas.tsx`**

Define `DARK_PALETTE` and `LIGHT_PALETTE` objects (canvas bg, gutter bg, alternating lane bg, gridlines, axis text, battery `%` stroke, `charge` mAh stroke, charging fill, brush overlay, crosshair stroke) and select based on `theme ?? 'dark'` inside `draw()`, adding `theme` to `draw`'s dependency array so toggling theme redraws the Canvas immediately without resetting zoom/pan.

- [ ] **Step 3: Verify tests and build**

Run: `npx vitest run && npx tsc --noEmit`
Expected: All existing tests PASS and zero TS errors.

- [ ] **Step 4: Commit**

Run: `git add index.html src/styles.css src/components/TimelineCanvas.tsx && git commit -m "feat: add Material 3 light/dark design system and theme-aware TimelineCanvas"`

---

### Task 3: `StatisticalView` Component & Material 3 `DropZone` Onboarding

**Files:**
- Create: `src/components/StatisticalView.tsx`
- Modify: `src/components/DropZone.tsx`

**Interfaces:**
- Consumes: `ParsedBundle`, `WindowForensicsResult` from `src/types/battery.ts`; `buildBatteryStory`, `buildCategoryBreakdown`, `buildTopAppsStats`, `toPlainActionCards`, `AdvancedTabKey` from `src/analysis/plainSummary.ts`.
- Produces in `src/components/StatisticalView.tsx`:
  - `export interface StatisticalViewProps { bundle: ParsedBundle; overnight: WindowForensicsResult | null; onOpenAdvanced: (tab: AdvancedTabKey) => void; }`
  - `export function StatisticalView(props: StatisticalViewProps): JSX.Element`
- Updates in `src/components/DropZone.tsx`:
  - Adds optional `onLoadDemo?: () => void` to `DropZoneProps`.
  - Restyles landing screen into a friendly Material 3 onboarding hero: plain-English intro, **"Try Demo Report"** filled/tonal button (calls `onLoadDemo`), M3 drop card (preserving file picker, folder picker, recursive `webkitGetAsEntry` drop + `try/catch`, progress bar, and `role="alert"` error banner), friendly **3-step phone capture guide**, and the existing collapsible PowerShell / Bash copyable ADB script (preserving `role="tablist"` with only `role="tab"` children and clipboard guard).

- [ ] **Step 1: Implement `src/components/StatisticalView.tsx`**

Build the 4 M3 sections for non-technical users:
1. **Battery Story Hero Card:** tonal container (`ok` / `warn` / `critical`), inline SVG battery/status icon, plain headline + subtext, and 4 friendly metric chips (`Battery Health`, `Overnight`, `Screen Time`, `Active vs Sleep`).
2. **Two-Column Breakdown:**
   - **What Used Your Battery Most:** M3 mini segmented toggle (`All Usage` vs `While Asleep`), top 8 apps (with `"Show all (N)"` expand toggle), friendly name + `%` share + stacked Active/Background horizontal bar + `"Mostly background"` tonal badge when `backgroundRatio >= 0.6` and `backgroundMah >= 5`, package name in subtle title tooltip.
   - **Where Power Went:** Accessible inline `<svg>` donut chart (`role="img"` + `aria-label`, `stroke-dasharray` arcs with safe handling for 0-total / single-category 100%) + clean percentage legend.
3. **Top Things to Fix:** Plain-English M3 action cards with severity icon/badge, plain summary, concrete step, and `"Inspect in Advanced View →"` tonal button calling `onOpenAdvanced(card.targetTab)`. Show a cheerful `"No major battery issues found"` card if empty.
4. **Recent Sleep Drain Trend:** (when `dailyIdle.length > 0`) friendly multi-day M3 bar chart using `.daily-bar-track > .daily-bar` with a plain note (`"Healthy overnight drain is typically under 1%/hr"`).

- [ ] **Step 2: Upgrade `src/components/DropZone.tsx` to Material 3 onboarding with `onLoadDemo`**

Add the friendly 3-step guide and `"Try Demo Report"` button (`onLoadDemo`) while keeping all existing drop/picker/clipboard/ARIA behaviors intact.

- [ ] **Step 3: Verify compilation and existing tests**

Run: `npx vitest run && npx tsc --noEmit`
Expected: PASS and zero TS errors.

- [ ] **Step 4: Commit**

Run: `git add src/components/StatisticalView.tsx src/components/DropZone.tsx && git commit -m "feat: add Material 3 StatisticalView and friendly DropZone onboarding"`

---

### Task 4: Dual-View `App.tsx` Wiring & Updated End-to-End Smoke Tests

**Files:**
- Modify: `src/App.tsx`
- Modify: `tests/appSmoke.test.tsx`

**Interfaces:**
- Consumes: `StatisticalView`, `DropZone`, `TimelineCanvas`, `AdvancedTabKey`, `getDemoFiles`, `parseBundle`, existing 5 Advanced tabs.
- Produces in `src/App.tsx`:
  - Persisted Light/Dark theme state (`pbh-theme` in `localStorage`, `matchMedia` fallback with safe `try/catch` / optional chaining, sets `document.documentElement.dataset.theme`).
  - Top-level `viewMode: 'statistical' | 'advanced'` defaulting to `'statistical'` whenever a capture or demo loads.
  - M3 Top App Bar (visible on both landing [title + theme toggle] and loaded dashboard [title + **`Statistical` | `Advanced`** M3 segmented button + Light/Dark toggle button + `"New capture"` button]).
  - `handleLoadDemo()`: converts `getDemoFiles()` via `parseBundle` (fast ~5ms sync or Worker) and resets `viewMode` to `'statistical'`.
  - `handleOpenAdvanced(tab: AdvancedTabKey)`: sets `viewMode('advanced')` and `activeTab(tab)`.
  - Passes `theme` prop to `TimelineCanvas` in Advanced View.

- [ ] **Step 1: Wire `src/App.tsx` with M3 Top App Bar, dual-view switch, theme toggle, demo loader, and deep-links**

Update `src/App.tsx` cleanly without breaking `initialBundle` or `parseFilesOverride` props.

- [ ] **Step 2: Update and expand `tests/appSmoke.test.tsx`**

Update the 3 existing loaded-bundle tests to verify Statistical View opens by default and then click the `Advanced` segmented button to test all 5 Advanced tabs, plus add dedicated smoke tests for:
1. **Try Demo Report** button on landing screen loads the real parsed demo bundle into Statistical View, renders friendly app names (`Instagram`, `TikTok`, `WhatsApp`), SVG donut (`Where Power Went`), and plain action cards.
2. **Deep-link from Statistical View → Advanced View:** clicking `"Inspect in Advanced View →"` on an action card switches to Advanced View and opens its target tab.
3. **Theme toggle:** clicking the theme toggle button switches `document.documentElement.dataset.theme` between `'light'` and `'dark'` cleanly even when `matchMedia` is undefined in jsdom.
4. **Minimal single-file / zero-overnight dump in Statistical View:** renders cleanly with zero `NaN` text.

- [ ] **Step 3: Run full test suite, TypeScript check, and production build**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: All test files pass with pristine output; `tsc --noEmit` exit 0; `vite build` succeeds cleanly.

- [ ] **Step 4: Commit**

Run: `git add src/App.tsx tests/appSmoke.test.tsx && git commit -m "feat: wire Material 3 dual-view App shell, theme toggle, demo loader, and smoke tests"`

---

## Self-Review Check (Completed)
- **Spec coverage:** Every requirement in Sections 1–4 (Pure CSS M3 Light/Dark tokens, system preference + toggle + Canvas palette sync, Statistical default view + Advanced segmented switch, friendly app names, Battery Story hero, Top Drainers All/Background, 5-category SVG donut from existing fields, plain action cards + deep-links, multi-day sleep trend, 3-step onboarding + Try Demo Report, zero parser/type churn) maps to Tasks 1–4.
- **Type & interface consistency:** Exact signatures (`resolveFriendlyAppName`, `buildBatteryStory`, `buildCategoryBreakdown`, `buildTopAppsStats`, `toPlainActionCards`, `getDemoFiles`, `StatisticalViewProps`, `TimelineCanvasProps.theme`) match across all 4 tasks.
- **Review Focus:** All 5 edge-case classes are pinned by explicit tests.
