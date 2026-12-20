import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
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
  it('renders landing screen with dropzone, buttons, and toggleable ADB commands', () => {
    render(<App />);

    expect(screen.getByText('Pixel Battery Historian')).toBeInTheDocument();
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
  });

  it('degrades gracefully for single-file batterystats.txt bundle', () => {
    const bundle = parseBundle([{ name: 'batterystats.txt', text: SYNTHETIC_BATTERYSTATS }]);
    render(<App initialBundle={bundle} />);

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

  it('renders full 8-file bundle across Overview, Window Forensics, and GCM & System tabs', () => {
    const bundle = parseBundle(ALL_SYNTHETIC_FILES);
    render(<App initialBundle={bundle} />);

    // Overview KPIs & findings
    expect(screen.getByText('4178 mAh')).toBeInTheDocument();
    expect(screen.getByText('4738 mAh')).toBeInTheDocument();
    expect(screen.getByText('916 mAh / 102 mAh')).toBeInTheDocument();
    expect(screen.getByText('Stale BatteryStats wakelock timer leak')).toBeInTheDocument();
    expect(screen.getByText('Radio and SIM configuration hints')).toBeInTheDocument();

    // Window Forensics tab verifies cp2ap/GCM_READ counts & trace viewer
    fireEvent.click(screen.getByRole('tab', { name: 'Window Forensics' }));
    expect(screen.getByText('Auto-detected overnight idle')).toBeInTheDocument();
    expect(screen.getByText(/1 wakes/)).toBeInTheDocument();
    expect(screen.getByText(/1 locks/)).toBeInTheDocument();
    expect(screen.getByLabelText('Search raw event trace')).toBeInTheDocument();
    expect(screen.getByText(/Showing 1–\d+ of \d+/)).toBeInTheDocument();

    // GCM & System tab verifies all companion sections
    fireEvent.click(screen.getByRole('tab', { name: 'GCM & System' }));
    expect(screen.getByText('com.example.cam')).toBeInTheDocument();
    expect(screen.getByText('HEARTBEAT_ACK_TIMEOUT')).toBeInTheDocument();
    // Synthetic deviceidle fixture whitelists com.example.social and com.example.app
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
});
