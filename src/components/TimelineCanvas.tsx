import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { JSX, PointerEvent as ReactPointerEvent } from 'react';
import {
  lowerBound,
  panRange,
  sampleAtTs,
  tsToX,
  upperBound,
  xToTs,
  zoomRange,
} from '../analysis/timelineHelpers';
import type {
  BatterySample,
  BatteryStatsHistory,
  Interval,
  StateKey,
} from '../types/battery';

export interface TimelineCanvasProps {
  history: BatteryStatsHistory;
  overnightWindow: Interval | null;
  brush: Interval | null;
  onBrushChange: (brush: Interval | null) => void;
  theme?: 'light' | 'dark';
}

interface CanvasPalette {
  bg: string;
  panelBg: string;
  laneEven: string;
  laneOdd: string;
  gridLine: string;
  laneBorder: string;
  axisLine: string;
  plotBorder: string;
  textPrimary: string;
  textMuted: string;
  batteryStroke: string;
  chargeStroke: string;
  pluggedFill: string;
  overnightFill: string;
  overnightStroke: string;
  overnightText: string;
  brushFill: string;
  brushStroke: string;
  crosshair: string;
  wakeColors: [string, string, string];
}

const DARK_PALETTE: CanvasPalette = {
  bg: '#111318',
  panelBg: '#191c22',
  laneEven: '#191c22',
  laneOdd: '#1f222a',
  gridLine: 'rgba(68, 71, 79, 0.7)',
  laneBorder: 'rgba(68, 71, 79, 0.45)',
  axisLine: 'rgba(68, 71, 79, 0.9)',
  plotBorder: '#44474f',
  textPrimary: '#e2e2e9',
  textMuted: '#c4c6d0',
  batteryStroke: '#adc6ff',
  chargeStroke: '#fbbf24',
  pluggedFill: 'rgba(74, 222, 128, 0.14)',
  overnightFill: 'rgba(74, 222, 128, 0.07)',
  overnightStroke: 'rgba(74, 222, 128, 0.75)',
  overnightText: '#4ade80',
  brushFill: 'rgba(173, 198, 255, 0.18)',
  brushStroke: '#adc6ff',
  crosshair: 'rgba(226, 226, 233, 0.5)',
  wakeColors: ['rgba(148, 163, 184, 0.45)', '#c084fc', '#f87171'],
};

const LIGHT_PALETTE: CanvasPalette = {
  bg: '#f2f3fa',
  panelBg: '#ffffff',
  laneEven: '#ffffff',
  laneOdd: '#f5f6fc',
  gridLine: 'rgba(196, 198, 208, 0.75)',
  laneBorder: 'rgba(196, 198, 208, 0.55)',
  axisLine: '#c4c6d0',
  plotBorder: '#c4c6d0',
  textPrimary: '#191c22',
  textMuted: '#44474f',
  batteryStroke: '#1a56db',
  chargeStroke: '#d97706',
  pluggedFill: 'rgba(21, 128, 61, 0.12)',
  overnightFill: 'rgba(21, 128, 61, 0.06)',
  overnightStroke: 'rgba(21, 128, 61, 0.75)',
  overnightText: '#15803d',
  brushFill: 'rgba(26, 86, 219, 0.14)',
  brushStroke: '#1a56db',
  crosshair: 'rgba(25, 28, 34, 0.45)',
  wakeColors: ['rgba(100, 116, 139, 0.45)', '#7c3aed', '#dc2626'],
};

type InteractionMode = 'pan' | 'brush';

interface SwimlaneDef {
  key: StateKey;
  label: string;
  color: string;
}

interface TooltipState {
  x: number;
  y: number;
  ts: number;
  level?: number;
  chargeMah?: number;
  plugged: boolean;
  activeStates: StateKey[];
  topApp?: string;
}

interface DragState {
  kind: InteractionMode;
  pointerId: number;
  startX: number;
  origStart: number;
  origEnd: number;
  curX: number;
}

interface WakeMarker {
  ts: number;
  priority: 0 | 1 | 2; // 0=other, 1=rtc-alarm0, 2=cp2ap_wakeup
}

const LEFT_GUTTER = 120;
const RIGHT_GUTTER_CHARGE = 58;
const RIGHT_GUTTER_PLAIN = 16;
const TOP_PAD = 12;
const TOP_PANEL_H = 140;
const PANEL_GAP = 12;
const LANE_H = 24;
const LANE_COUNT = 9;
const AXIS_H = 28;
const TOTAL_H = TOP_PAD + TOP_PANEL_H + PANEL_GAP + LANE_COUNT * LANE_H + AXIS_H;

const MIN_BRUSH_PX = 4;
const DAY_MS = 86_400_000;
const EPOCH_MS_THRESHOLD = 1e11;

const STATE_LANES: readonly SwimlaneDef[] = [
  { key: 'screen', label: 'Screen ON', color: '#facc15' },
  { key: 'running', label: 'CPU Awake', color: '#f97316' },
  { key: 'doze', label: 'Deep Doze', color: '#22c55e' },
  { key: 'power_save', label: 'Power Save', color: '#a855f7' },
  { key: 'mobile_radio', label: 'Mobile Radio', color: '#ef4444' },
  { key: 'cellular_high_tx_power', label: 'High-TX Power', color: '#fb7185' },
  { key: 'wifi_connected', label: 'Wi-Fi', color: '#38bdf8' },
];

const STATE_LABELS: Record<StateKey, string> = {
  screen: 'Screen ON',
  running: 'CPU Awake',
  doze: 'Deep Doze',
  power_save: 'Power Save',
  mobile_radio: 'Mobile Radio',
  cellular_high_tx_power: 'High-TX',
  wifi_connected: 'Wi-Fi',
  wifi_scan: 'Wi-Fi Scan',
  audio: 'Audio',
  sensor: 'Sensor',
  plugged: 'Charging',
};

const TICK_STEPS_MS = [
  60_000,
  2 * 60_000,
  5 * 60_000,
  10 * 60_000,
  15 * 60_000,
  30 * 60_000,
  3_600_000,
  2 * 3_600_000,
  3 * 3_600_000,
  6 * 3_600_000,
  12 * 3_600_000,
  DAY_MS,
  2 * DAY_MS,
];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Formats UTC wall-clock ms (matching parseBatteryStats.ts Date.UTC encoding) or elapsed ms. */
function formatTs(ts: number, withSeconds: boolean, showDate: boolean): string {
  if (!Number.isFinite(ts)) return '--';
  if (ts < EPOCH_MS_THRESHOLD) {
    const totalSec = Math.max(0, Math.floor(ts / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return withSeconds ? `+${pad2(h)}:${pad2(m)}:${pad2(s)}` : `+${pad2(h)}:${pad2(m)}`;
  }
  const d = new Date(ts);
  const time = withSeconds
    ? `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`
    : `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  return showDate ? `${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${time}` : time;
}

function formatDurationShort(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0m';
  const totalMin = Math.round(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function hashAppColor(pkg: string): string {
  let hash = 2166136261;
  for (let i = 0; i < pkg.length; i++) {
    hash ^= pkg.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 58%, 40%)`;
}

function chooseTickStep(spanMs: number, plotW: number): number {
  const maxTicks = Math.max(2, Math.floor(plotW / 95));
  const target = spanMs / maxTicks;
  for (const step of TICK_STEPS_MS) {
    if (step >= target) return step;
  }
  return TICK_STEPS_MS[TICK_STEPS_MS.length - 1];
}

function intervalsMatch(a: Interval | null, b: Interval | null): boolean {
  if (!a || !b) return false;
  return Math.abs(a.start - b.start) < 1 && Math.abs(a.end - b.end) < 1;
}

/** Draws a polyline over visible samples, downsampling per pixel column to keep first/min/max/last. */
function drawSampleCurve(
  ctx: CanvasRenderingContext2D,
  samples: readonly BatterySample[],
  viewStart: number,
  viewEnd: number,
  plotX: number,
  plotW: number,
  valueOf: (s: BatterySample) => number | undefined,
  valueToY: (v: number) => number,
): void {
  if (samples.length === 0 || plotW <= 0) return;

  let startIdx = lowerBound(samples, viewStart, (s) => s.ts);
  if (startIdx > 0) startIdx--;
  const endIdx = Math.min(samples.length, upperBound(samples, viewEnd, (s) => s.ts) + 1);

  const pts: Array<{ x: number; y: number }> = [];
  let bucketCol = -1;
  let bucketFirst: { x: number; y: number } | null = null;
  let bucketMin: { x: number; y: number } | null = null;
  let bucketMax: { x: number; y: number } | null = null;
  let bucketLast: { x: number; y: number } | null = null;
  let bucketCount = 0;

  const flushBucket = (): void => {
    if (!bucketFirst || !bucketMin || !bucketMax || !bucketLast) return;
    pts.push(bucketFirst);
    if (bucketCount > 2) {
      if (bucketMin.y !== bucketFirst.y && bucketMin.y !== bucketLast.y) {
        if (bucketMax.y !== bucketFirst.y && bucketMax.y !== bucketLast.y && bucketMin.x > bucketMax.x) {
          pts.push(bucketMax, bucketMin);
        } else {
          pts.push(bucketMin);
          if (bucketMax.y !== bucketFirst.y && bucketMax.y !== bucketLast.y && bucketMax !== bucketMin) {
            pts.push(bucketMax);
          }
        }
      } else if (bucketMax.y !== bucketFirst.y && bucketMax.y !== bucketLast.y) {
        pts.push(bucketMax);
      }
    }
    if (bucketCount > 1) pts.push(bucketLast);
    bucketFirst = null;
    bucketMin = null;
    bucketMax = null;
    bucketLast = null;
    bucketCount = 0;
  };

  for (let i = startIdx; i < endIdx; i++) {
    const val = valueOf(samples[i]);
    if (val === undefined || !Number.isFinite(val)) continue;
    const x = plotX + tsToX(samples[i].ts, viewStart, viewEnd, plotW);
    const y = valueToY(val);
    const col = Math.floor(x);
    if (col !== bucketCol) {
      flushBucket();
      bucketCol = col;
      bucketFirst = { x, y };
      bucketMin = { x, y };
      bucketMax = { x, y };
      bucketLast = { x, y };
      bucketCount = 1;
    } else {
      if (y < bucketMin!.y) bucketMin = { x, y };
      if (y > bucketMax!.y) bucketMax = { x, y };
      bucketLast = { x, y };
      bucketCount++;
    }
  }
  flushBucket();

  if (pts.length === 0) return;
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, 3, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.stroke();
}

export function TimelineCanvas({
  history,
  overnightWindow,
  brush,
  onBrushChange,
  theme = 'dark',
}: TimelineCanvasProps): JSX.Element {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const widthRef = useRef<number>(800);
  const rafRef = useRef<number | null>(null);

  const [mode, setMode] = useState<InteractionMode>('pan');
  const [shiftHeld, setShiftHeld] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  const fullStart = history.startTs;
  const fullEnd = history.endTs;
  const isDegenerate =
    !Number.isFinite(fullStart) || !Number.isFinite(fullEnd) || fullEnd <= fullStart;

  const [view, setView] = useState<Interval>(() => ({ start: fullStart, end: fullEnd }));
  const viewRef = useRef<Interval>(view);
  const dragRef = useRef<DragState | null>(null);
  const liveBrushRef = useRef<Interval | null>(null);
  const hoverXRef = useRef<number | null>(null);
  const brushRef = useRef<Interval | null>(brush);
  const overnightRef = useRef<Interval | null>(overnightWindow);

  brushRef.current = brush;
  overnightRef.current = overnightWindow;

  const { chargeBounds, wakeMarkers, appColorMap } = useMemo(() => {
    let minCharge = Infinity;
    let maxCharge = -Infinity;
    for (const s of history.samples) {
      if (s.chargeMah !== undefined && Number.isFinite(s.chargeMah)) {
        if (s.chargeMah < minCharge) minCharge = s.chargeMah;
        if (s.chargeMah > maxCharge) maxCharge = s.chargeMah;
      }
    }
    let bounds: { min: number; max: number } | null = null;
    if (Number.isFinite(minCharge) && Number.isFinite(maxCharge)) {
      if (maxCharge <= minCharge) {
        const pad = Math.max(10, Math.abs(minCharge) * 0.05);
        bounds = { min: minCharge - pad, max: maxCharge + pad };
      } else {
        bounds = { min: minCharge, max: maxCharge };
      }
    }

    const markers: WakeMarker[] = [];
    for (const ev of history.events) {
      if (ev.kind !== 'wake_reason') continue;
      let priority: 0 | 1 | 2 = 0;
      if (ev.name.includes('cp2ap_wakeup')) priority = 2;
      else if (ev.name.includes('rtc-alarm0')) priority = 1;
      markers.push({ ts: ev.ts, priority });
    }

    return {
      chargeBounds: bounds,
      wakeMarkers: markers,
      appColorMap: new Map<string, string>(),
    };
  }, [history]);

  const rightGutter = chargeBounds ? RIGHT_GUTTER_CHARGE : RIGHT_GUTTER_PLAIN;

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cssWidth = Math.max(240, widthRef.current);
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const targetW = Math.round(cssWidth * dpr);
    const targetH = Math.round(TOTAL_H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${TOTAL_H}px`;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, TOTAL_H);

    const pal = theme === 'light' ? LIGHT_PALETTE : DARK_PALETTE;

    // Background
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, cssWidth, TOTAL_H);

    const plotX = LEFT_GUTTER;
    const plotW = Math.max(1, cssWidth - LEFT_GUTTER - rightGutter);
    const topY = TOP_PAD;
    const lanesTop = TOP_PAD + TOP_PANEL_H + PANEL_GAP;
    const lanesBottom = lanesTop + LANE_COUNT * LANE_H;

    // Top panel frame & horizontal gridlines (0, 25, 50, 75, 100%)
    ctx.fillStyle = pal.panelBg;
    ctx.fillRect(plotX, topY, plotW, TOP_PANEL_H);

    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';

    for (const pct of [0, 25, 50, 75, 100]) {
      const y = topY + TOP_PANEL_H - (pct / 100) * TOP_PANEL_H;
      ctx.strokeStyle = pal.gridLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotX, Math.round(y) + 0.5);
      ctx.lineTo(plotX + plotW, Math.round(y) + 0.5);
      ctx.stroke();

      ctx.fillStyle = pal.textMuted;
      ctx.textAlign = 'right';
      ctx.fillText(`${pct}%`, plotX - 8, y);
    }

    // Left gutter label for top panel
    ctx.fillStyle = pal.textPrimary;
    ctx.font = '600 11px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Battery %', 10, topY + 14);
    if (chargeBounds) {
      ctx.fillStyle = pal.chargeStroke;
      ctx.fillText('Charge mAh', 10, topY + 30);
    }

    // Swimlane backgrounds and labels
    for (let i = 0; i < LANE_COUNT; i++) {
      const y = lanesTop + i * LANE_H;
      ctx.fillStyle = i % 2 === 0 ? pal.laneEven : pal.laneOdd;
      ctx.fillRect(plotX, y, plotW, LANE_H);
      ctx.strokeStyle = pal.laneBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotX, y + LANE_H - 0.5);
      ctx.lineTo(plotX + plotW, y + LANE_H - 0.5);
      ctx.stroke();

      const label = i < STATE_LANES.length ? STATE_LANES[i].label : i === 7 ? 'Top App' : 'Wakeups';
      ctx.fillStyle = pal.textMuted;
      ctx.font = '11px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 10, y + LANE_H / 2);
    }

    const { start: viewStart, end: viewEnd } = viewRef.current;
    const spanMs = viewEnd - viewStart;

    if (isDegenerate || spanMs <= 0 || !Number.isFinite(spanMs)) {
      ctx.fillStyle = pal.textMuted;
      ctx.font = '13px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('No battery history range available', plotX + plotW / 2, topY + TOP_PANEL_H / 2);
      return;
    }

    // Right Y-axis ticks when chargeMah exists
    if (chargeBounds) {
      const { min, max } = chargeBounds;
      const mid = (min + max) / 2;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = pal.chargeStroke;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(max)}`, plotX + plotW + 6, topY + 6);
      ctx.fillText(`${Math.round(mid)}`, plotX + plotW + 6, topY + TOP_PANEL_H / 2);
      ctx.fillText(`${Math.round(min)}`, plotX + plotW + 6, topY + TOP_PANEL_H - 6);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(plotX, topY, plotW, lanesBottom - topY);
    ctx.clip();

    // Plugged (charging) translucent green shading in top panel
    const pluggedIvs = history.intervals.plugged;
    if (pluggedIvs.length > 0) {
      ctx.fillStyle = pal.pluggedFill;
      let idx = lowerBound(pluggedIvs, viewStart, (iv) => iv.end);
      let lastX = plotX;
      while (idx < pluggedIvs.length && pluggedIvs[idx].start < viewEnd) {
        const iv = pluggedIvs[idx++];
        if (iv.end <= viewStart) continue;
        const x1 = Math.max(plotX, plotX + tsToX(iv.start, viewStart, viewEnd, plotW));
        const x2 = Math.min(plotX + plotW, plotX + tsToX(iv.end, viewStart, viewEnd, plotW));
        if (x2 <= lastX) continue;
        const drawX = Math.max(x1, lastX);
        const drawW = Math.max(1, x2 - drawX);
        ctx.fillRect(drawX, topY, drawW, TOP_PANEL_H);
        lastX = drawX + drawW;
      }
    }

    // Battery % curve
    if (history.samples.length === 0) {
      ctx.fillStyle = pal.textMuted;
      ctx.font = '13px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('No battery level samples in dump', plotX + plotW / 2, topY + TOP_PANEL_H / 2);
    } else {
      ctx.strokeStyle = pal.batteryStroke;
      ctx.fillStyle = pal.batteryStroke;
      ctx.lineWidth = 2;
      ctx.setLineDash([]);
      drawSampleCurve(
        ctx,
        history.samples,
        viewStart,
        viewEnd,
        plotX,
        plotW,
        (s) => s.level,
        (lvl) => topY + TOP_PANEL_H - (Math.max(0, Math.min(100, lvl)) / 100) * TOP_PANEL_H,
      );

      // Fuel-gauge charge (mAh) curve
      if (chargeBounds) {
        const cMin = chargeBounds.min;
        const cSpan = chargeBounds.max - cMin;
        ctx.strokeStyle = pal.chargeStroke;
        ctx.fillStyle = pal.chargeStroke;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 3]);
        drawSampleCurve(
          ctx,
          history.samples,
          viewStart,
          viewEnd,
          plotX,
          plotW,
          (s) => s.chargeMah,
          (mah) => topY + TOP_PANEL_H - ((mah - cMin) / cSpan) * (TOP_PANEL_H - 8) - 4,
        );
        ctx.setLineDash([]);
      }
    }

    // Swimlanes 1–7: boolean state intervals with pixel coalescing
    for (let i = 0; i < STATE_LANES.length; i++) {
      const lane = STATE_LANES[i];
      const ivs = history.intervals[lane.key];
      if (ivs.length === 0) continue;

      const y = lanesTop + i * LANE_H + 4;
      const barH = LANE_H - 8;
      ctx.fillStyle = lane.color;

      let idx = lowerBound(ivs, viewStart, (iv) => iv.end);
      let lastX = plotX;
      while (idx < ivs.length && ivs[idx].start < viewEnd) {
        const iv = ivs[idx++];
        if (iv.end <= viewStart) continue;
        const x1 = Math.max(plotX, plotX + tsToX(iv.start, viewStart, viewEnd, plotW));
        const x2 = Math.min(plotX + plotW, plotX + tsToX(iv.end, viewStart, viewEnd, plotW));
        if (x2 <= lastX && lastX > x1) continue;
        const drawX = Math.max(x1, lastX);
        const drawW = Math.max(1, x2 - drawX);
        ctx.fillRect(drawX, y, drawW, barH);
        lastX = drawX + drawW;
      }
    }

    // Swimlane 8: Top App intervals with deterministic hashed colors + clipped label (>= 50px)
    const topApps = history.topAppIntervals;
    if (topApps.length > 0) {
      const y = lanesTop + 7 * LANE_H + 3;
      const barH = LANE_H - 6;
      ctx.font = '10px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      let idx = lowerBound(topApps, viewStart, (iv) => iv.end);
      let lastCol = -1;
      while (idx < topApps.length && topApps[idx].start < viewEnd) {
        const iv = topApps[idx++];
        if (iv.end <= viewStart) continue;
        const x1 = Math.max(plotX, plotX + tsToX(iv.start, viewStart, viewEnd, plotW));
        const x2 = Math.min(plotX + plotW, plotX + tsToX(iv.end, viewStart, viewEnd, plotW));
        const drawW = Math.max(1, x2 - x1);
        const col = Math.floor(x1);
        if (drawW < 1.5 && col === lastCol) continue;
        lastCol = col;

        let color = appColorMap.get(iv.label);
        if (!color) {
          color = hashAppColor(iv.label);
          appColorMap.set(iv.label, color);
        }
        ctx.fillStyle = color;
        ctx.fillRect(x1, y, drawW, barH);

        if (drawW >= 50) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(x1 + 3, y, drawW - 6, barH);
          ctx.clip();
          ctx.fillStyle = '#f8fafc';
          ctx.fillText(iv.label, x1 + 4, y + barH / 2);
          ctx.restore();
        }
      }
    }

    // Swimlane 9: Wakeups vertical tick marks (deduplicated per integer pixel per priority)
    if (wakeMarkers.length > 0) {
      const y = lanesTop + 8 * LANE_H + 3;
      const tickH = LANE_H - 6;
      const startIdx = lowerBound(wakeMarkers, viewStart, (m) => m.ts);
      const endIdx = upperBound(wakeMarkers, viewEnd, (m) => m.ts);

      const seenCols = [new Set<number>(), new Set<number>(), new Set<number>()];
      const colors = pal.wakeColors;

      // Draw low priority first so rtc-alarm0 and cp2ap_wakeup stay visible on top.
      for (let i = startIdx; i < endIdx; i++) {
        const m = wakeMarkers[i];
        const col = Math.round(plotX + tsToX(m.ts, viewStart, viewEnd, plotW));
        seenCols[m.priority].add(col);
      }

      for (let p = 0; p < 3; p++) {
        ctx.fillStyle = colors[p];
        const w = p === 2 ? 1.5 : 1;
        for (const col of seenCols[p]) {
          ctx.fillRect(col, y, w, tickH);
        }
      }
    }

    // Overnight window dashed marker when present and distinct from active brush
    const ow = overnightRef.current;
    const activeBrush = liveBrushRef.current ?? brushRef.current;
    if (ow && !intervalsMatch(ow, activeBrush)) {
      const ox1 = plotX + tsToX(ow.start, viewStart, viewEnd, plotW);
      const ox2 = plotX + tsToX(ow.end, viewStart, viewEnd, plotW);
      if (ox2 > plotX && ox1 < plotX + plotW) {
        const left = Math.max(plotX, ox1);
        const right = Math.min(plotX + plotW, ox2);
        ctx.fillStyle = pal.overnightFill;
        ctx.fillRect(left, topY, Math.max(0, right - left), lanesBottom - topY);

        ctx.strokeStyle = pal.overnightStroke;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        if (ox1 >= plotX && ox1 <= plotX + plotW) {
          ctx.beginPath();
          ctx.moveTo(Math.round(ox1) + 0.5, topY);
          ctx.lineTo(Math.round(ox1) + 0.5, lanesBottom);
          ctx.stroke();
        }
        if (ox2 >= plotX && ox2 <= plotX + plotW) {
          ctx.beginPath();
          ctx.moveTo(Math.round(ox2) + 0.5, topY);
          ctx.lineTo(Math.round(ox2) + 0.5, lanesBottom);
          ctx.stroke();
        }
        ctx.setLineDash([]);

        if (right - left >= 38) {
          ctx.fillStyle = pal.overnightText;
          ctx.font = '600 10px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText('Idle', left + 4, topY + 4);
        }
      }
    }

    // Active brush or live selection band
    if (activeBrush) {
      const bx1 = plotX + tsToX(activeBrush.start, viewStart, viewEnd, plotW);
      const bx2 = plotX + tsToX(activeBrush.end, viewStart, viewEnd, plotW);
      if (bx2 >= plotX && bx1 <= plotX + plotW) {
        const left = Math.max(plotX, bx1);
        const right = Math.min(plotX + plotW, bx2);
        ctx.fillStyle = pal.brushFill;
        ctx.fillRect(left, topY, Math.max(1, right - left), lanesBottom - topY);

        ctx.strokeStyle = pal.brushStroke;
        ctx.lineWidth = 1;
        if (bx1 >= plotX && bx1 <= plotX + plotW) {
          ctx.beginPath();
          ctx.moveTo(Math.round(bx1) + 0.5, topY);
          ctx.lineTo(Math.round(bx1) + 0.5, lanesBottom);
          ctx.stroke();
        }
        if (bx2 >= plotX && bx2 <= plotX + plotW) {
          ctx.beginPath();
          ctx.moveTo(Math.round(bx2) + 0.5, topY);
          ctx.lineTo(Math.round(bx2) + 0.5, lanesBottom);
          ctx.stroke();
        }
      }
    }

    // Hover vertical crosshair
    const hx = hoverXRef.current;
    if (hx !== null && hx >= plotX && hx <= plotX + plotW) {
      ctx.strokeStyle = pal.crosshair;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(hx) + 0.5, topY);
      ctx.lineTo(Math.round(hx) + 0.5, lanesBottom);
      ctx.stroke();
    }

    ctx.restore();

    // Bottom time-axis ticks
    const stepMs = chooseTickStep(spanMs, plotW);
    const showDate = fullEnd - fullStart > DAY_MS;
    const firstTick = Math.ceil(viewStart / stepMs) * stepMs;
    ctx.strokeStyle = pal.axisLine;
    ctx.fillStyle = pal.textMuted;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    ctx.beginPath();
    ctx.moveTo(plotX, lanesBottom + 0.5);
    ctx.lineTo(plotX + plotW, lanesBottom + 0.5);
    ctx.stroke();

    for (let t = firstTick; t <= viewEnd; t += stepMs) {
      const tx = plotX + tsToX(t, viewStart, viewEnd, plotW);
      if (tx < plotX + 2 || tx > plotX + plotW - 2) continue;
      ctx.beginPath();
      ctx.moveTo(Math.round(tx) + 0.5, lanesBottom);
      ctx.lineTo(Math.round(tx) + 0.5, lanesBottom + 5);
      ctx.stroke();
      ctx.fillText(formatTs(t, false, showDate), tx, lanesBottom + 8);
    }

    // Border around plot area
    ctx.strokeStyle = pal.plotBorder;
    ctx.lineWidth = 1;
    ctx.strokeRect(plotX + 0.5, topY + 0.5, plotW - 1, TOP_PANEL_H - 1);
  }, [appColorMap, chargeBounds, fullEnd, fullStart, history, isDegenerate, rightGutter, theme, wakeMarkers]);

  const drawRef = useRef<() => void>(draw);
  drawRef.current = draw;

  const scheduleDraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      drawRef.current();
    });
  }, []);

  // Reset viewport only when history bounds change
  useEffect(() => {
    const next = { start: fullStart, end: fullEnd };
    viewRef.current = next;
    liveBrushRef.current = null;
    dragRef.current = null;
    hoverXRef.current = null;
    setView(next);
    setTooltip(null);
    setDragging(false);
    scheduleDraw();
  }, [fullStart, fullEnd, scheduleDraw]);

  // Redraw when data or overlay props change without clobbering viewRef mid-drag
  useEffect(() => {
    scheduleDraw();
  }, [draw, brush, overnightWindow, scheduleDraw]);

  // Observe container width & track Shift key for cursor hint
  useEffect(() => {
    const wrap = wrapRef.current;
    if (wrap) {
      widthRef.current = wrap.clientWidth || 800;
      scheduleDraw();
    }
    let ro: ResizeObserver | null = null;
    if (wrap && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver((entries) => {
        const w = entries[0]?.contentRect.width;
        if (w && w > 0) {
          widthRef.current = w;
          scheduleDraw();
        }
      });
      ro.observe(wrap);
    }

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Shift') setShiftHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.key === 'Shift') setShiftHeld(false);
    };
    const onBlur = (): void => {
      setShiftHeld(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scheduleDraw]);

  // Non-passive wheel zoom around cursor timestamp
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent): void => {
      if (isDegenerate || e.deltaY === 0) return;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const plotW = Math.max(1, widthRef.current - LEFT_GUTTER - rightGutter);
      if (x < LEFT_GUTTER || x > LEFT_GUTTER + plotW) return;

      e.preventDefault();
      const cur = viewRef.current;
      const anchorTs = xToTs(x - LEFT_GUTTER, cur.start, cur.end, plotW);
      const factor = e.deltaY < 0 ? 0.8 : 1.25;
      const next = zoomRange(cur.start, cur.end, fullStart, fullEnd, anchorTs, factor);
      viewRef.current = next;
      setView(next);
      scheduleDraw();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [fullStart, fullEnd, isDegenerate, rightGutter, scheduleDraw]);

  const updateTooltipAt = useCallback(
    (x: number, y: number) => {
      const plotW = Math.max(1, widthRef.current - LEFT_GUTTER - rightGutter);
      if (isDegenerate || x < LEFT_GUTTER || x > LEFT_GUTTER + plotW) {
        hoverXRef.current = null;
        setTooltip(null);
        return;
      }
      hoverXRef.current = x;
      const ts = xToTs(x - LEFT_GUTTER, viewRef.current.start, viewRef.current.end, plotW);
      const snap = sampleAtTs(history, ts);
      setTooltip({ x, y, ts, ...snap });
    },
    [history, isDegenerate, rightGutter],
  );

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (e.button !== 0 || isDegenerate) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const plotW = Math.max(1, widthRef.current - LEFT_GUTTER - rightGutter);
    if (x < LEFT_GUTTER || x > LEFT_GUTTER + plotW) return;

    const kind: InteractionMode = e.shiftKey ? 'brush' : mode;
    dragRef.current = {
      kind,
      pointerId: e.pointerId,
      startX: x,
      curX: x,
      origStart: viewRef.current.start,
      origEnd: viewRef.current.end,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    hoverXRef.current = null;
    setTooltip(null);
    setDragging(true);
    scheduleDraw();
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const plotW = Math.max(1, widthRef.current - LEFT_GUTTER - rightGutter);
    const drag = dragRef.current;

    if (drag && drag.pointerId === e.pointerId) {
      drag.curX = x;
      if (drag.kind === 'pan') {
        const span = drag.origEnd - drag.origStart;
        const deltaMs = -((x - drag.startX) / plotW) * span;
        const next = panRange(drag.origStart, drag.origEnd, fullStart, fullEnd, deltaMs);
        viewRef.current = next;
        scheduleDraw();
      } else {
        const x1 = Math.max(LEFT_GUTTER, Math.min(LEFT_GUTTER + plotW, Math.min(drag.startX, x)));
        const x2 = Math.max(LEFT_GUTTER, Math.min(LEFT_GUTTER + plotW, Math.max(drag.startX, x)));
        if (x2 - x1 >= MIN_BRUSH_PX) {
          liveBrushRef.current = {
            start: xToTs(x1 - LEFT_GUTTER, drag.origStart, drag.origEnd, plotW),
            end: xToTs(x2 - LEFT_GUTTER, drag.origStart, drag.origEnd, plotW),
          };
        } else {
          liveBrushRef.current = null;
        }
        scheduleDraw();
      }
      return;
    }

    updateTooltipAt(x, y);
    scheduleDraw();
  };

  const finishDrag = (e: ReactPointerEvent<HTMLCanvasElement>, cancelled: boolean): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    e.currentTarget.releasePointerCapture?.(e.pointerId);
    dragRef.current = null;
    setDragging(false);

    if (drag.kind === 'pan') {
      setView(viewRef.current);
    } else {
      const plotW = Math.max(1, widthRef.current - LEFT_GUTTER - rightGutter);
      const x1 = Math.max(LEFT_GUTTER, Math.min(LEFT_GUTTER + plotW, Math.min(drag.startX, drag.curX)));
      const x2 = Math.max(LEFT_GUTTER, Math.min(LEFT_GUTTER + plotW, Math.max(drag.startX, drag.curX)));
      liveBrushRef.current = null;
      if (!cancelled && x2 - x1 >= MIN_BRUSH_PX) {
        const start = Math.max(fullStart, xToTs(x1 - LEFT_GUTTER, drag.origStart, drag.origEnd, plotW));
        const end = Math.min(fullEnd, xToTs(x2 - LEFT_GUTTER, drag.origStart, drag.origEnd, plotW));
        if (end > start) {
          onBrushChange({ start, end });
        }
      }
    }
    scheduleDraw();
  };

  const handlePointerLeave = (): void => {
    if (dragRef.current) return;
    hoverXRef.current = null;
    setTooltip(null);
    scheduleDraw();
  };

  const applyView = (next: Interval): void => {
    viewRef.current = next;
    setView(next);
    scheduleDraw();
  };

  const handleFull = (): void => {
    if (isDegenerate) return;
    applyView({ start: fullStart, end: fullEnd });
  };

  const handleLast24h = (): void => {
    if (isDegenerate) return;
    applyView({ start: Math.max(fullStart, fullEnd - DAY_MS), end: fullEnd });
  };

  const handleLongestIdle = (): void => {
    if (!overnightWindow || isDegenerate) return;
    const owDur = Math.max(0, overnightWindow.end - overnightWindow.start);
    const pad = Math.max(15 * 60_000, Math.round(owDur * 0.1));
    applyView({
      start: Math.max(fullStart, overnightWindow.start - pad),
      end: Math.min(fullEnd, overnightWindow.end + pad),
    });
    onBrushChange({ start: overnightWindow.start, end: overnightWindow.end });
  };

  const cursorStyle =
    mode === 'brush' || shiftHeld ? 'crosshair' : dragging ? 'grabbing' : 'grab';
  const showDate = !isDegenerate && fullEnd - fullStart > DAY_MS;

  const tooltipLeft = tooltip
    ? tooltip.x > widthRef.current - 260
      ? Math.max(8, tooltip.x - 240)
      : tooltip.x + 14
    : 0;
  const tooltipTop = tooltip ? Math.max(8, Math.min(TOTAL_H - 130, tooltip.y - 16)) : 0;

  return (
    <section className="timeline-panel" aria-label="Battery Historian Timeline">
      <div className="timeline-toolbar">
        <div className="timeline-controls">
          <button
            type="button"
            className={`btn btn-sm${mode === 'pan' ? ' active' : ''}`}
            onClick={() => setMode('pan')}
            title="Drag to pan; hold Shift to brush"
          >
            Pan
          </button>
          <button
            type="button"
            className={`btn btn-sm${mode === 'brush' ? ' active' : ''}`}
            onClick={() => setMode('brush')}
            title="Drag to select a forensics window"
          >
            Brush
          </button>
          <button type="button" className="btn btn-sm btn-secondary" onClick={handleFull}>
            Full
          </button>
          <button type="button" className="btn btn-sm btn-secondary" onClick={handleLast24h}>
            Last 24h
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            disabled={!overnightWindow}
            onClick={handleLongestIdle}
          >
            Longest Idle
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={handleFull}>
            Reset Zoom
          </button>
        </div>

        <div className="timeline-controls">
          {brush && (
            <>
              <span className="brush-badge">
                <span>
                  {formatTs(brush.start, false, showDate)} &rarr; {formatTs(brush.end, false, showDate)}
                </span>
                <span>({formatDurationShort(brush.end - brush.start)})</span>
              </span>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => onBrushChange(null)}
              >
                Clear Brush
              </button>
            </>
          )}
        </div>
      </div>

      <div className="timeline-canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="timeline-canvas"
          style={{ height: TOTAL_H, cursor: cursorStyle, touchAction: 'none' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishDrag(e, false)}
          onPointerCancel={(e) => finishDrag(e, true)}
          onPointerLeave={handlePointerLeave}
        />

        {tooltip && (
          <div
            className="timeline-tooltip"
            style={{ left: tooltipLeft, top: tooltipTop }}
          >
            <div className="mono" style={{ fontWeight: 600, marginBottom: 4 }}>
              {formatTs(tooltip.ts, true, showDate)}
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 4 }}>
              {tooltip.level !== undefined && (
                <span style={{ color: 'var(--accent)' }} className="mono">
                  {tooltip.level}%
                </span>
              )}
              {tooltip.chargeMah !== undefined && (
                <span style={{ color: 'var(--warning)' }} className="mono">
                  {Math.round(tooltip.chargeMah)} mAh
                </span>
              )}
              {tooltip.plugged && (
                <span
                  className="badge"
                  style={{
                    color: 'var(--md-on-ok-container)',
                    borderColor: 'var(--ok)',
                    background: 'var(--md-ok-container)',
                  }}
                >
                  Charging
                </span>
              )}
            </div>
            {tooltip.activeStates.some((st) => st !== 'plugged') && (
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: tooltip.topApp ? 4 : 0 }}>
                {tooltip.activeStates
                  .filter((st) => st !== 'plugged')
                  .map((st) => (
                    <span key={st} className="badge">
                      {STATE_LABELS[st]}
                    </span>
                  ))}
              </div>
            )}
            {tooltip.topApp && (
              <div
                className="mono"
                style={{
                  fontSize: 11,
                  color: 'var(--text-muted)',
                  wordBreak: 'break-all',
                }}
              >
                Top: {tooltip.topApp}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
