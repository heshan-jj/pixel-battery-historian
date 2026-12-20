const SYSTEM_UIDS: Record<string, string> = {
  '0': 'root',
  '1000': 'system',
  '1001': 'radio',
  '1002': 'bluetooth',
  '1010': 'wifi',
  '1041': 'audioserver',
  '1046': 'mediaserver',
  '1047': 'cameraserver',
  '1073': 'network_stack',
  '2000': 'shell',
  '-5': 'tethering',
};

const DURATION_UNIT_MS: Record<string, number> = {
  d: 86_400_000,
  h: 3_600_000,
  m: 60_000,
  s: 1_000,
  ms: 1,
};

const BYTE_UNIT_MULT: Record<string, number> = {
  tb: 1024 ** 4,
  gb: 1024 ** 3,
  mb: 1024 ** 2,
  kb: 1024,
  b: 1,
};

/** Strips leading UTF-8 BOM and normalizes CRLF/CR line endings to LF. */
export function normalizeText(raw: string): string {
  return raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/** Parses Android dumpsys duration strings (e.g. "2d 6h 21m 12s 400ms", "54002331ms") into milliseconds. */
export function parseDurationMs(text: string): number {
  if (!text) return 0;
  let total = 0;
  let matched = false;
  const regex = /(\d+(?:\.\d+)?)\s*(ms|d|h|m|s)(?![a-zA-Z])/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const value = Number(match[1]);
    const unit = match[2].toLowerCase();
    const mult = DURATION_UNIT_MS[unit];
    if (Number.isFinite(value) && mult !== undefined) {
      total += value * mult;
      matched = true;
    }
  }
  return matched ? Math.round(total) : 0;
}

/** Parses byte quantities like "1.17GB", "137.49MB", "854.96KB", "0B" into bytes. */
export function parseBytes(text: string): number {
  if (!text) return 0;
  const match = text.trim().match(/^(\d+(?:\.\d+)?)\s*(tb|gb|mb|kb|b)$/i);
  if (!match) return 0;
  const value = Number(match[1]);
  const mult = BYTE_UNIT_MULT[match[2].toLowerCase()];
  if (!Number.isFinite(value) || mult === undefined) return 0;
  return Math.round(value * mult);
}

/** Resolves a BatteryStats UID string to a human-readable package or system label. */
export function formatUid(uid: string, uidMap: Record<string, string[]>): string {
  let pkgs = uidMap[uid];
  if ((!pkgs || pkgs.length === 0) && /^u0a\d+$/.test(uid)) {
    const numericUid = String(10000 + Number(uid.slice(3)));
    pkgs = uidMap[numericUid];
  }
  if (pkgs && pkgs.length > 0) {
    return pkgs.length === 1 ? `${pkgs[0]} (${uid})` : `${pkgs[0]} (+${pkgs.length - 1}) (${uid})`;
  }
  const sysName = SYSTEM_UIDS[uid];
  if (sysName) {
    return `${sysName} (${uid})`;
  }
  return uid;
}
