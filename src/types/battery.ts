export type DumpKind =
  | 'batterystats'
  | 'packages'
  | 'gcm'
  | 'deviceidle'
  | 'power'
  | 'battery'
  | 'device_config'
  | 'sensors'
  | 'unknown';

export type StateKey =
  | 'screen'
  | 'running'
  | 'doze'
  | 'power_save'
  | 'mobile_radio'
  | 'cellular_high_tx_power'
  | 'wifi_connected'
  | 'wifi_scan'
  | 'audio'
  | 'sensor'
  | 'plugged';

export interface Interval {
  start: number;
  end: number;
}

export interface LabeledInterval {
  start: number;
  end: number;
  label: string;
}

export interface BatterySample {
  ts: number;
  level: number;
  chargeMah?: number;
  voltMv?: number;
  tempC?: number;
  plugged: boolean;
}

export interface HistoryEvent {
  ts: number;
  kind: 'wake_reason' | 'wake_lock' | 'job' | 'fg' | 'tmpwhitelist' | 'screenwake';
  uid: string;
  name: string;
  raw?: string;
}

export interface WakeLockRow {
  uid?: string;
  name: string;
  durationMs: number;
  count: number;
  maxMs?: number;
  actualMs?: number;
  runningForMs?: number;
}

export interface UidPowerComponents {
  screen: number;
  cpu: number;
  mobile_radio: number;
  wifi: number;
  wakelock: number;
  wakelockDurationMs: number;
  camera: number;
  audio: number;
  video: number;
  gpu: number;
  gnss: number;
  sensors: number;
}

export interface UidPowerRow {
  uid: string;
  totalMah: number;
  screenOffMah: number;
  fgMah?: number;
  fgDurationMs?: number;
  bgMah?: number;
  bgDurationMs?: number;
  cachedMah?: number;
  cachedDurationMs?: number;
  components: UidPowerComponents;
  screenOffComponents: UidPowerComponents;
  mobileRxBytes: number;
  mobileTxBytes: number;
  mobileRxPackets: number;
  mobileTxPackets: number;
  wifiRxBytes: number;
  wifiTxBytes: number;
  wakeLocks: WakeLockRow[];
  jobs: Array<{ name: string; durationMs: number; count: number }>;
}

export interface DailyIdleRow {
  from: string;
  to: string;
  idleDurationMs: number;
  idlePctPerHour: number;
  steps?: number;
}

export interface BatteryStatsHistory {
  startTs: number;
  endTs: number;
  samples: BatterySample[];
  intervals: Record<StateKey, Interval[]>;
  topAppIntervals: LabeledInterval[];
  events: HistoryEvent[];
  traceLines: Array<{ ts: number; level: number; text: string }>;
}

export interface BatteryStatsSummary {
  startClockTime?: string;
  estimatedCapacityMah?: number;
  learnedCapacityMah?: number;
  timeOnBatteryMs: number;
  timeOnBatteryUptimeMs: number;
  screenOffMs: number;
  screenOffUptimeMs: number;
  screenOnMs: number;
  dischargeMah?: number;
  screenOffDischargeMah?: number;
  screenOnDischargeMah?: number;
  deepDozeDischargeMah?: number;
  totalPartialWakelockMs: number;
  cellularActiveMs: number;
  cellularDrainMah?: number;
  cellularOosMs: number;
  cellularOosPct: number;
  cellularRxBytes: number;
  cellularTxBytes: number;
  wifiScanMs: number;
  wifiIdleMs: number;
  wifiDrainMah?: number;
  wifiDisconnPct: number;
  globalScreenOffMobileRadioMah?: number;
  globalScreenOffWifiMah?: number;
  globalScreenOffCpuMah?: number;
  globalScreenOffWakelockMah?: number;
}

export interface BatteryStatsData {
  history: BatteryStatsHistory;
  dailyIdle: DailyIdleRow[];
  summary: BatteryStatsSummary;
  uids: UidPowerRow[];
  kernelWakeLocks: WakeLockRow[];
  partialWakeLocks: WakeLockRow[];
  wakeupReasons: WakeLockRow[];
  scrapedUidPackages: Record<string, string[]>;
}

export interface GcmData {
  connectedEndpoint?: string;
  heartbeatAlarmText?: string;
  mobileAdaptiveEnabled?: boolean;
  wifiAdaptiveEnabled?: boolean;
  wifiIntervalsMs: number[];
  serverHbTimestamps: string[];
  serverHbMedianIntervalSec?: number;
  hourlySummary: Array<{
    hourUtc: string;
    conns: number;
    drops: number;
    primaryError: string;
    hiPri: number;
    delay: number;
    maxLatSec: number;
    hbOver2s: number;
  }>;
  incidents: Array<{
    id: number;
    timestampUtc: string;
    durationSec?: number;
    rootFailure: string;
    networkPath: string;
  }>;
  stoppedAppHighPriSpam: Array<{ pkg: string; count: number }>;
}

export interface DeviceIdleData {
  inactiveTimeout?: string;
  userWhitelist: string[];
  idlingHistory: Array<{ state: string; offset: string; reason?: string }>;
}

export interface PowerData {
  wakefulness?: string;
  wakeLocks: string[];
  suspendBlockers: Array<{ name: string; refCount: number }>;
}

export interface BatteryServiceData {
  level?: number;
  chargeCounterMah?: number;
  voltageMv?: number;
  tempC?: number;
  health?: string;
  status?: string;
  plugged?: string;
}

export interface DeviceConfigData {
  buildFingerprint?: string;
  operatorAlpha?: string;
  networkType?: string;
  multisimConfig?: string;
  preferredNetworkMode?: string;
  has5gNr: boolean;
  hasEmptyDsdsSlot: boolean;
  wifiScanAlwaysEnabled?: boolean;
  bleScanAlwaysEnabled?: boolean;
  mobileDataAlwaysOn?: boolean;
  privateDnsMode?: string;
  dozeAlwaysOn?: boolean;
  dozePulseOnPickUp?: boolean;
  dozeTapGesture?: boolean;
  adaptiveConnectivityEnabled?: boolean;
  rawValues: Record<string, string>;
}

export interface Finding {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  evidence: string;
  recommendation: string;
}

export interface WindowForensicsResult {
  startTs: number;
  endTs: number;
  durationMs: number;
  levelStart?: number;
  levelEnd?: number;
  levelDelta?: number;
  chargeStartMah?: number;
  chargeEndMah?: number;
  chargeDeltaMah?: number;
  pctPerHour?: number;
  avgMa?: number;
  stateDurationsMs: Record<StateKey, number>;
  cp2apCount: number;
  gcmReadCount: number;
  cp2apMedianSec?: number;
  gcmReadMedianSec?: number;
  wakeReasons: Array<{ name: string; count: number }>;
  wakeLocks: Array<{ uid: string; name: string; count: number }>;
  jobs: Array<{ uid: string; name: string; count: number }>;
  fgs: Array<{ uid: string; name: string; count: number }>;
  tmpWhitelists: Array<{ uid: string; name: string; count: number }>;
  screenWakes: Array<{ uid: string; name: string; count: number }>;
  topApps: Array<{ app: string; durationMs: number }>;
  events: HistoryEvent[];
  traceLines: Array<{ ts: number; level: number; text: string }>;
}

export interface ParsedBundle {
  loadedFiles: Array<{ name: string; kind: DumpKind; sizeBytes: number }>;
  uidPackages: Record<string, string[]>;
  batteryStats: BatteryStatsData;
  gcm?: GcmData;
  deviceIdle?: DeviceIdleData;
  power?: PowerData;
  battery?: BatteryServiceData;
  deviceConfig?: DeviceConfigData;
  sensors?: Record<number, string>;
  overnightWindow: Interval | null;
  findings: Finding[];
}
