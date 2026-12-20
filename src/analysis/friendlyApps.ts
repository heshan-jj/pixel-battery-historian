export interface FriendlyAppInfo {
  name: string;
  packageName?: string;
  isSystem: boolean;
}

const SYSTEM_UID_NAMES: Record<string, string> = {
  '0': 'System Kernel',
  '1000': 'Android System',
  '1001': 'Mobile Radio',
  '1002': 'Bluetooth',
  '1010': 'Wi-Fi Service',
  '1027': 'NFC Service',
  '1041': 'Audio Service',
  '1046': 'Media Service',
  '1047': 'Camera Service',
  '1068': 'Secure Element',
  '1073': 'Network Stack',
  '2000': 'ADB Shell',
  '-5': 'Mobile Network / Tethering',
};

const KNOWN_PACKAGES: Record<string, string> = {
  // Social & Messaging
  'com.instagram.android': 'Instagram',
  'com.zhiliaoapp.musically': 'TikTok',
  'com.ss.android.ugc.trill': 'TikTok',
  'com.whatsapp': 'WhatsApp',
  'com.whatsapp.w4b': 'WhatsApp Business',
  'com.snapchat.android': 'Snapchat',
  'com.facebook.katana': 'Facebook',
  'com.facebook.orca': 'Messenger',
  'com.facebook.lite': 'Facebook Lite',
  'com.reddit.frontpage': 'Reddit',
  'com.twitter.android': 'X (Twitter)',
  'com.discord': 'Discord',
  'org.telegram.messenger': 'Telegram',
  'org.thoughtcrime.securesms': 'Signal',
  'com.linkedin.android': 'LinkedIn',
  'com.pinterest': 'Pinterest',
  // Google & Pixel
  'com.google.android.gms': 'Google Play Services',
  'com.android.vending': 'Google Play Store',
  'com.google.android.googlequicksearchbox': 'Google App',
  'com.google.android.apps.nexuslauncher': 'Pixel Launcher',
  'com.google.android.GoogleCamera': 'Pixel Camera',
  'com.android.systemui': 'System UI',
  'com.google.android.youtube': 'YouTube',
  'com.google.android.apps.youtube.music': 'YouTube Music',
  'com.android.chrome': 'Chrome',
  'com.google.android.gm': 'Gmail',
  'com.google.android.apps.photos': 'Google Photos',
  'com.google.android.apps.maps': 'Google Maps',
  'com.google.android.apps.messaging': 'Google Messages',
  'com.google.android.dialer': 'Phone',
  'com.google.android.calendar': 'Google Calendar',
  'com.google.android.keep': 'Google Keep',
  'com.google.android.apps.docs': 'Google Drive',
  'com.google.android.apps.tachyon': 'Google Meet',
  'com.google.android.inputmethod.latin': 'Gboard',
  'com.google.android.deskclock': 'Clock',
  'com.google.android.apps.weather': 'Pixel Weather',
  'com.google.android.apps.turbo': 'Device Health Services',
  'com.google.android.apps.wellbeing': 'Digital Wellbeing',
  'com.google.android.apps.walletnfcrel': 'Google Wallet',
  // Media, Browsers, Productivity & Utilities
  'com.spotify.music': 'Spotify',
  'com.netflix.mediaclient': 'Netflix',
  'com.lemon.lvoverseas': 'CapCut',
  'com.aloha.browser': 'Aloha Browser',
  'org.mozilla.firefox': 'Firefox',
  'com.brave.browser': 'Brave',
  'com.microsoft.office.outlook': 'Outlook',
  'com.microsoft.teams': 'Microsoft Teams',
  'com.openai.chatgpt': 'ChatGPT',
  'com.anthropic.claude': 'Claude',
  'notion.id': 'Notion',
  'com.github.android': 'GitHub',
  'com.adobe.lrmobile': 'Lightroom',
  'com.canva.editor': 'Canva',
  // Location, Smart Home, Mobility, Notifications
  'com.life360.android.safetymapd': 'Life360',
  'com.ezviz': 'EZVIZ',
  'com.ubercab': 'Uber',
  'com.ubercab.eats': 'Uber Eats',
  'com.pickme.passenger': 'PickMe',
  'io.heckel.ntfy': 'ntfy',
  'com.akylas.enforcedoze': 'EnforceDoze',
  'com.supercell.clashofclans': 'Clash of Clans',
  'com.valvesoftware.android.steam.community': 'Steam',
  'org.zwanoo.android.speedtest': 'Speedtest',
};

const GENERIC_SEGMENTS = new Set([
  'com',
  'org',
  'net',
  'io',
  'app',
  'lk',
  'co',
  'android',
  'mobile',
  'client',
  'frontpage',
  'passenger',
  'overseas',
  'google',
  'apps',
  'id',
  'main',
  'prod',
  'release',
]);

function humanizeSegment(seg: string): string {
  const spaced = seg
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
  if (!spaced) return seg;
  return spaced
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function resolveFriendlyPackageName(pkg: string): string {
  const trimmed = pkg.trim();
  if (!trimmed) return 'Unknown App';
  if (KNOWN_PACKAGES[trimmed]) return KNOWN_PACKAGES[trimmed];

  const parts = trimmed.split('.').filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const candidate = parts[i];
    if (!GENERIC_SEGMENTS.has(candidate.toLowerCase())) {
      return humanizeSegment(candidate);
    }
  }
  return humanizeSegment(parts[parts.length - 1] ?? trimmed);
}

function isSystemPackage(pkg: string): boolean {
  return (
    pkg === 'android' ||
    pkg.startsWith('com.android.systemui') ||
    pkg.startsWith('com.android.providers.') ||
    pkg.startsWith('com.android.keychain') ||
    pkg.startsWith('com.google.android.apps.turbo')
  );
}

export function resolveFriendlyAppName(
  uid: string,
  uidPackages: Record<string, string[]>,
): FriendlyAppInfo {
  if (SYSTEM_UID_NAMES[uid]) {
    return { name: SYSTEM_UID_NAMES[uid], isSystem: true };
  }

  let pkgs = uidPackages[uid];
  if ((!pkgs || pkgs.length === 0) && /^u0a(\d+)$/.test(uid)) {
    const numeric = String(10000 + Number(uid.slice(3)));
    pkgs = uidPackages[numeric];
  } else if ((!pkgs || pkgs.length === 0) && /^\d+$/.test(uid)) {
    const n = Number(uid);
    if (n >= 10000) pkgs = uidPackages[`u0a${n - 10000}`];
  }

  if (pkgs && pkgs.length > 0) {
    const known = pkgs.find((p) => Boolean(KNOWN_PACKAGES[p]));
    const primary = known ?? pkgs[0];
    return {
      name: resolveFriendlyPackageName(primary),
      packageName: primary,
      isSystem: isSystemPackage(primary),
    };
  }

  return { name: `App ${uid}`, isSystem: false };
}
