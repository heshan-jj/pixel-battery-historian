import { runDiagnostics } from '../analysis/diagnostics';
import { computeWindowForensics, detectOvernightWindow } from '../analysis/windowForensics';
import type { DumpKind, ParsedBundle } from '../types/battery';
import { classifyFile } from './classifyFiles';
import { parseBatteryStats } from './parseBatteryStats';
import {
  parseBattery,
  parseDeviceConfig,
  parseDeviceIdle,
  parsePackages,
  parsePower,
  parseSensors,
} from './parseCompanions';
import { parseGcm } from './parseGcm';

const INVALID_BATTERYSTATS_ERROR =
  'No valid batterystats.txt found. Please upload a dumpsys batterystats text dump.';

function hasBatteryStatsSection(text: string): boolean {
  return (
    /Battery History\s*[\[(]/.test(text) ||
    text.includes('Statistics since last charge:')
  );
}

function mergeUidPackages(
  primary: Record<string, string[]>,
  fallback: Record<string, string[]>,
): Record<string, string[]> {
  const merged: Record<string, string[]> = {};
  const addAll = (source: Record<string, string[]>): void => {
    for (const [uid, pkgs] of Object.entries(source)) {
      const list = merged[uid] ?? (merged[uid] = []);
      for (const pkg of pkgs) {
        if (!list.includes(pkg)) list.push(pkg);
      }
    }
  };
  addAll(primary);
  addAll(fallback);
  return merged;
}

/** Classifies and parses an uploaded set of ADB dump files into a unified ParsedBundle. */
export function parseBundle(
  files: Array<{ name: string; text: string }>,
  onProgress?: (pct: number) => void,
): ParsedBundle {
  const loadedFiles: Array<{ name: string; kind: DumpKind; sizeBytes: number }> = [];
  const byKind = new Map<DumpKind, { name: string; text: string }>();

  for (const file of files) {
    const kind = classifyFile(file.name, file.text.slice(0, 4096));
    loadedFiles.push({ name: file.name, kind, sizeBytes: file.text.length });
    if (kind !== 'unknown' && !byKind.has(kind)) {
      byKind.set(kind, file);
    }
  }

  const batteryStatsFile = byKind.get('batterystats');
  if (!batteryStatsFile || !hasBatteryStatsSection(batteryStatsFile.text)) {
    throw new Error(INVALID_BATTERYSTATS_ERROR);
  }

  const batteryStats = parseBatteryStats(batteryStatsFile.text, onProgress);

  const packagesFile = byKind.get('packages');
  const packagesMap = packagesFile ? parsePackages(packagesFile.text) : {};

  const bundle: ParsedBundle = {
    loadedFiles,
    uidPackages: mergeUidPackages(packagesMap, batteryStats.scrapedUidPackages),
    batteryStats,
    overnightWindow: null,
    findings: [],
  };

  const gcmFile = byKind.get('gcm');
  if (gcmFile) bundle.gcm = parseGcm(gcmFile.text);

  const deviceIdleFile = byKind.get('deviceidle');
  if (deviceIdleFile) bundle.deviceIdle = parseDeviceIdle(deviceIdleFile.text);

  const powerFile = byKind.get('power');
  if (powerFile) bundle.power = parsePower(powerFile.text);

  const batteryFile = byKind.get('battery');
  if (batteryFile) bundle.battery = parseBattery(batteryFile.text);

  const deviceConfigFile = byKind.get('device_config');
  if (deviceConfigFile) bundle.deviceConfig = parseDeviceConfig(deviceConfigFile.text);

  const sensorsFile = byKind.get('sensors');
  if (sensorsFile) bundle.sensors = parseSensors(sensorsFile.text);

  const overnightWindow = detectOvernightWindow(batteryStats.history);
  bundle.overnightWindow = overnightWindow;
  const overnightForensics = overnightWindow
    ? computeWindowForensics(bundle, overnightWindow.start, overnightWindow.end)
    : null;
  bundle.findings = runDiagnostics(bundle, overnightForensics);

  return bundle;
}
