import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { WindowForensicsTab } from '../src/components/WindowForensicsTab';
import { computeWindowForensics } from '../src/analysis/windowForensics';
import { parseBundle } from '../src/parsers/index';
import {
  SYNTHETIC_BATTERY,
  SYNTHETIC_BATTERYSTATS,
  SYNTHETIC_DEVICE_CONFIG,
  SYNTHETIC_DEVICEIDLE,
  SYNTHETIC_GCM,
  SYNTHETIC_PACKAGES,
  SYNTHETIC_POWER,
  SYNTHETIC_SENSORS,
} from './fixtures/syntheticDumps';

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver;
  }

  // Stub Canvas 2D context so TimelineCanvas mounts cleanly in jsdom without warnings.
  const noop = (): void => {};
  const fakeCtx = {
    setTransform: noop,
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    fill: noop,
    stroke: noop,
    rect: noop,
    clip: noop,
    save: noop,
    restore: noop,
    setLineDash: noop,
    fillText: noop,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  } as unknown as CanvasRenderingContext2D;

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx);
});

afterEach(() => {
  cleanup();
  window.localStorage?.clear();
  delete document.documentElement.dataset.theme;
});

const ALL_SYNTHETIC_FILES = [
  { name: 'batterystats.txt', text: SYNTHETIC_BATTERYSTATS },
  { name: 'packages.txt', text: SYNTHETIC_PACKAGES },
  { name: 'gcm.txt', text: SYNTHETIC_GCM },
  { name: 'deviceidle.txt', text: SYNTHETIC_DEVICEIDLE },
  { name: 'power.txt', text: SYNTHETIC_POWER },
  { name: 'battery.txt', text: SYNTHETIC_BATTERY },
  { name: 'device_config.txt', text: SYNTHETIC_DEVICE_CONFIG },
  { name: 'sensors.txt', text: SYNTHETIC_SENSORS },
];

describe('App end-to-end smoke tests', () => {
  it('renders Material 3 landing screen with 3-step guide, Try Demo button, and toggleable ADB commands', () => {
    render(<App />);

    expect(screen.getByText('Battery Insights')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try Demo Report' })).toBeInTheDocument();
    expect(screen.getByText(/Drop ADB dump files or folder here/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select file(s)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select folder' })).toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: /How to capture logs from your phone/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/adb shell dumpsys batterystats > batterystats\.txt/)).toBeInTheDocument();
    expect(screen.getByText(/Out-File -Encoding utf8 battery-capture\/batterystats\.txt/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Bash' }));
    expect(screen.getByText(/mkdir -p battery-capture/)).toBeInTheDocument();

    // Ensure tablist contains only tab elements (Copy button lives outside tablist).
    const tablist = screen.getByRole('tablist', { name: 'Shell variant' });
    expect(Array.from(tablist.children).every((el) => el.getAttribute('role') === 'tab')).toBe(true);
  });

  it('toggles Material 3 light and dark themes cleanly even without matchMedia', () => {
    render(<App />);
    expect(document.documentElement.dataset.theme).toBe('light');

    const themeBtn = screen.getByRole('button', { name: 'Toggle color theme' });
    fireEvent.click(themeBtn);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem('pbh-theme')).toBe('dark');

    fireEvent.click(themeBtn);
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('loads Try Demo Report into Statistical View and deep-links to Advanced View tabs', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Try Demo Report' }));

    // Opens in Statistical View by default
    expect(screen.getByRole('button', { name: 'Statistical' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('What Used Your Battery Most')).toBeInTheDocument();
    expect(screen.getByText('Where Power Went')).toBeInTheDocument();
    expect(screen.getByText('Instagram')).toBeInTheDocument();
    expect(screen.getByText('TikTok')).toBeInTheDocument();
    expect(screen.getByText('WhatsApp')).toBeInTheDocument();
    expect(screen.getByText('Top Things to Fix')).toBeInTheDocument();

    // Toggle While Asleep filter on top drainers
    fireEvent.click(screen.getByRole('button', { name: 'While Asleep' }));
    expect(screen.getByRole('button', { name: 'While Asleep' })).toHaveAttribute('aria-pressed', 'true');

    // Deep-link from an action card into Advanced View and verify its exact targetTab is selected
    const inspectButtons = screen.getAllByRole('button', { name: /Inspect in Advanced View/i });
    expect(inspectButtons.length).toBeGreaterThanOrEqual(4);
    fireEvent.click(inspectButtons[0]);

    expect(screen.getByRole('button', { name: 'Advanced' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('tablist', { name: 'Forensics tabs' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Window Forensics' })).toHaveAttribute('aria-selected', 'true');
  });

  it('renders Statistical View cleanly with zero UIDs and no overnight window (no NaN)', () => {
    const bundle = parseBundle([{ name: 'batterystats.txt', text: SYNTHETIC_BATTERYSTATS }]);
    bundle.overnightWindow = null;
    bundle.batteryStats.uids = [];
    bundle.batteryStats.dailyIdle = [];
    bundle.batteryStats.summary.cellularDrainMah = 0;
    bundle.batteryStats.summary.wifiDrainMah = 0;

    render(<App initialBundle={bundle} />);
    expect(screen.getByText(/No per-app battery breakdown found/i)).toBeInTheDocument();
    expect(screen.getByText(/No subsystem power breakdown available/i)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('NaN');
  });

  it('does not show Copied! when Clipboard API is unavailable and handles failing dropped entries', async () => {
    const clipboardDesc = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    try {
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: /How to capture logs from your phone/i }));
      const copyButtons = screen.getAllByRole('button', { name: 'Copy' });
      fireEvent.click(copyButtons[0]);
      await Promise.resolve();
      expect(screen.queryByText('Copied!')).not.toBeInTheDocument();
    } finally {
      if (clipboardDesc) {
        Object.defineProperty(navigator, 'clipboard', clipboardDesc);
      } else {
        delete (navigator as unknown as { clipboard?: unknown }).clipboard;
      }
    }

    const dropzone = screen.getByText(/Drop ADB dump files or folder here/i).closest('.dropzone')!;
    const failingEntry = {
      isFile: true,
      isDirectory: false,
      file: (_ok: (f: File) => void, fail: (e: Error) => void) => fail(new Error('read denied')),
    };

    // No fallback files: surfaces alert banner instead of unhandled rejection.
    fireEvent.drop(dropzone, {
      dataTransfer: {
        items: [{ webkitGetAsEntry: () => failingEntry }],
        files: [],
      },
    });
    const alert = await waitFor(() => screen.getByRole('alert'));
    expect(alert).toHaveTextContent('Could not read dropped files');

    // Fallback files present: falls back to dataTransfer.files.
    const badFile = new File(['not a batterystats dump'], 'random.txt', { type: 'text/plain' });
    Object.defineProperty(badFile, 'text', {
      value: () => Promise.resolve('not a batterystats dump'),
    });
    fireEvent.drop(dropzone, {
      dataTransfer: {
        items: [{ webkitGetAsEntry: () => failingEntry }],
        files: [badFile],
      },
    });
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('No valid batterystats.txt found');
    });
  });

  it('degrades gracefully for single-file batterystats.txt bundle across Statistical and Advanced views', () => {
    const bundle = parseBundle([{ name: 'batterystats.txt', text: SYNTHETIC_BATTERYSTATS }]);
    render(<App initialBundle={bundle} />);

    // Default Statistical View renders without NaN
    expect(screen.getByText('What Used Your Battery Most')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('NaN');

    // Switch to Advanced View
    fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));

    // Overview findings include stale AudioMix info finding
    expect(screen.getByText('Stale BatteryStats wakelock timer leak')).toBeInTheDocument();
    expect(screen.getByText(/AudioMix/)).toBeInTheDocument();
    expect(screen.getByText('4178 mAh')).toBeInTheDocument();

    // Apps tab resolves scraped package names
    fireEvent.click(screen.getByRole('tab', { name: 'Apps' }));
    expect(screen.getByText('com.example.app (u0a456)')).toBeInTheDocument();
    fireEvent.click(screen.getByText('com.example.app (u0a456)'));
    expect(screen.getByText('*job*/com.example.app/.SyncJob')).toBeInTheDocument();

    // Wakelocks tab labels stale partial wakelock clearly
    fireEvent.click(screen.getByRole('tab', { name: 'Wakelocks' }));
    expect(screen.getByText('Stale stats timer')).toBeInTheDocument();
    expect(screen.getByText('s5100_wake_lock')).toBeInTheDocument();

    // GCM & System tab shows missing-companion prompts without crashing
    fireEvent.click(screen.getByRole('tab', { name: 'GCM & System' }));
    expect(screen.getByText((_, el) => el?.textContent === 'Drop gcm.txt to unlock this section.')).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.textContent === 'Drop deviceidle.txt to unlock this section.')).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.textContent === 'Drop power.txt to unlock this section.')).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.textContent === 'Drop device_config.txt to unlock this section.')).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.textContent === 'Drop battery.txt to unlock this section.')).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.textContent === 'Drop sensors.txt to unlock this section.')).toBeInTheDocument();
  });

  it('renders full 8-file bundle across Statistical View and all Advanced tabs', () => {
    const bundle = parseBundle(ALL_SYNTHETIC_FILES);
    render(<App initialBundle={bundle} />);

    // Default Statistical View has proportional daily bar track wrapper
    expect(document.querySelector('.daily-bar-track > .daily-bar')).toBeInTheDocument();

    // Switch to Advanced View
    fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));

    // Overview KPIs, daily bar track wrapper, & findings
    expect(screen.getByText('4178 mAh')).toBeInTheDocument();
    expect(screen.getByText('4738 mAh')).toBeInTheDocument();
    expect(screen.getByText('916 mAh / 102 mAh')).toBeInTheDocument();
    expect(document.querySelector('.daily-bar-track > .daily-bar')).toBeInTheDocument();
    expect(screen.getByText('Stale BatteryStats wakelock timer leak')).toBeInTheDocument();
    expect(screen.getByText('Radio and SIM configuration hints')).toBeInTheDocument();

    // Window Forensics tab verifies cp2ap/GCM_READ counts, non-UTC labels, & trace viewer
    fireEvent.click(screen.getByRole('tab', { name: 'Window Forensics' }));
    expect(screen.getByText('Auto-detected overnight idle')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Time' })).toBeInTheDocument();
    expect(screen.queryByText(/\bUTC\b/)).not.toBeInTheDocument();
    expect(screen.getByText(/1 wakes/)).toBeInTheDocument();
    expect(screen.getByText(/1 locks/)).toBeInTheDocument();
    expect(screen.getByLabelText('Search raw event trace')).toBeInTheDocument();
    expect(screen.getByText(/Showing 1–\d+ of \d+/)).toBeInTheDocument();

    // GCM & System tab verifies all companion sections
    fireEvent.click(screen.getByRole('tab', { name: 'GCM & System' }));
    expect(screen.getByText('com.example.cam')).toBeInTheDocument();
    expect(screen.getByText('HEARTBEAT_ACK_TIMEOUT')).toBeInTheDocument();
    expect(screen.getByText('com.example.social')).toBeInTheDocument();
    expect(screen.getByText('com.example.app')).toBeInTheDocument();
    expect(screen.getByText('PowerManagerService.WakeLocks')).toBeInTheDocument();
    expect(screen.getByText('5G NR')).toBeInTheDocument();
    expect(screen.getByText('DSDS empty slot')).toBeInTheDocument();
  });

  it('shows an accessible error alert when uploading an invalid file', async () => {
    render(<App />);

    const input = screen.getByLabelText('Select file(s)');
    const badFile = new File(['not a batterystats dump'], 'random.txt', { type: 'text/plain' });
    Object.defineProperty(badFile, 'text', {
      value: () => Promise.resolve('not a batterystats dump'),
    });
    fireEvent.change(input, { target: { files: [badFile] } });

    const alert = await waitFor(() => screen.getByRole('alert'));
    expect(alert).toHaveTextContent('No valid batterystats.txt found');
  });

  it('resets trace pagination on window change and exposes accessible sort buttons in AppsTab', () => {
    const bundle = parseBundle(ALL_SYNTHETIC_FILES);
    const makeLines = (count: number, tag: string) =>
      Array.from({ length: count }, (_, i) => ({ ts: 1000 + i, level: 50, text: `${tag}-${i}` }));
    const baseForensics = computeWindowForensics(
      bundle,
      bundle.batteryStats.history.startTs,
      bundle.batteryStats.history.endTs,
    );

    const { rerender } = render(
      <WindowForensicsTab
        bundle={bundle}
        forensics={{ ...baseForensics, startTs: 1000, endTs: 5000, traceLines: makeLines(1500, 'a') }}
        source="brush"
      />,
    );

    expect(screen.getByText('Page 1 / 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Page 3 / 3')).toBeInTheDocument();

    // Changing window resets pagination to page 1.
    rerender(
      <WindowForensicsTab
        bundle={bundle}
        forensics={{ ...baseForensics, startTs: 2000, endTs: 6000, traceLines: makeLines(900, 'b') }}
        source="brush"
      />,
    );
    expect(screen.getByText('Page 1 / 2')).toBeInTheDocument();

    // Same window shrinking from 3 pages (on page 3) to 2 pages clamps safePage; one Prev click hits Page 1 / 2.
    rerender(
      <WindowForensicsTab
        bundle={bundle}
        forensics={{ ...baseForensics, startTs: 2000, endTs: 6000, traceLines: makeLines(1500, 'b') }}
        source="brush"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Page 3 / 3')).toBeInTheDocument();
    rerender(
      <WindowForensicsTab
        bundle={bundle}
        forensics={{ ...baseForensics, startTs: 2000, endTs: 6000, traceLines: makeLines(900, 'b') }}
        source="brush"
      />,
    );
    expect(screen.getByText('Page 2 / 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Prev' }));
    expect(screen.getByText('Page 1 / 2')).toBeInTheDocument();

    // Verify keyboard-operable sort button and aria-sort on AppsTab.
    cleanup();
    render(<App initialBundle={bundle} />);
    fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Apps' }));

    const mahHeader = screen.getByRole('columnheader', { name: /mAh/ });
    const appHeader = screen.getByRole('columnheader', { name: /App \/ Package/ });
    expect(mahHeader).toHaveAttribute('aria-sort', 'descending');
    expect(appHeader).toHaveAttribute('aria-sort', 'none');

    fireEvent.click(screen.getByRole('button', { name: /mAh/ }));
    expect(mahHeader).toHaveAttribute('aria-sort', 'ascending');
    fireEvent.click(screen.getByRole('button', { name: /App \/ Package/ }));
    expect(appHeader).toHaveAttribute('aria-sort', 'ascending');
    expect(mahHeader).toHaveAttribute('aria-sort', 'none');
  });
});
