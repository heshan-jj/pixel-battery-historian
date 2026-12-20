import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent, JSX } from 'react';

export interface DropZoneProps {
  onFilesSelected: (files: Array<{ name: string; file: File }>) => void;
  onLoadDemo?: () => void;
  loading: boolean;
  progress?: { pct: number; stage: string } | null;
  error?: string | null;
}

type ShellVariant = 'powershell' | 'bash';

const MIN_COMMAND = 'adb shell dumpsys batterystats > batterystats.txt';

const FULL_CAPTURE_COMMANDS: Record<ShellVariant, string> = {
  powershell: [
    'New-Item -ItemType Directory -Force -Path battery-capture | Out-Null',
    'adb shell dumpsys batterystats | Out-File -Encoding utf8 battery-capture/batterystats.txt',
    'adb shell dumpsys battery | Out-File -Encoding utf8 battery-capture/battery.txt',
    'adb shell dumpsys power | Out-File -Encoding utf8 battery-capture/power.txt',
    'adb shell dumpsys deviceidle | Out-File -Encoding utf8 battery-capture/deviceidle.txt',
    'adb shell pm list packages -U | Out-File -Encoding utf8 battery-capture/packages.txt',
    'adb shell dumpsys activity service com.google.android.gms/.gcm.GcmService | Out-File -Encoding utf8 battery-capture/gcm.txt',
    'adb shell dumpsys sensorservice | Out-File -Encoding utf8 battery-capture/sensors.txt',
    '@(',
    '  ("build_fingerprint=" + "$(adb shell getprop ro.build.fingerprint)".Trim())',
    '  ("operator_alpha=" + "$(adb shell getprop gsm.operator.alpha)".Trim())',
    '  ("network_type=" + "$(adb shell getprop gsm.network.type)".Trim())',
    '  ("multisim_config=" + "$(adb shell getprop persist.radio.multisim.config)".Trim())',
    '  ("preferred_network_mode=" + "$(adb shell settings get global preferred_network_mode)".Trim())',
    '  ("wifi_scan_always_enabled=" + "$(adb shell settings get global wifi_scan_always_enabled)".Trim())',
    '  ("ble_scan_always_enabled=" + "$(adb shell settings get global ble_scan_always_enabled)".Trim())',
    '  ("mobile_data_always_on=" + "$(adb shell settings get global mobile_data_always_on)".Trim())',
    '  ("private_dns_mode=" + "$(adb shell settings get global private_dns_mode)".Trim())',
    '  ("doze_always_on=" + "$(adb shell settings get secure doze_always_on)".Trim())',
    '  ("doze_pulse_on_pick_up=" + "$(adb shell settings get secure doze_pulse_on_pick_up)".Trim())',
    '  ("doze_tap_gesture=" + "$(adb shell settings get secure doze_tap_gesture)".Trim())',
    '  ("adaptive_connectivity_enabled=" + "$(adb shell settings get secure adaptive_connectivity_enabled)".Trim())',
    ') | Out-File -Encoding utf8 battery-capture/device_config.txt',
  ].join('\n'),
  bash: [
    'mkdir -p battery-capture',
    'adb shell dumpsys batterystats > battery-capture/batterystats.txt',
    'adb shell dumpsys battery > battery-capture/battery.txt',
    'adb shell dumpsys power > battery-capture/power.txt',
    'adb shell dumpsys deviceidle > battery-capture/deviceidle.txt',
    'adb shell pm list packages -U > battery-capture/packages.txt',
    'adb shell dumpsys activity service com.google.android.gms/.gcm.GcmService > battery-capture/gcm.txt',
    'adb shell dumpsys sensorservice > battery-capture/sensors.txt',
    "adb shell '",
    '  echo "build_fingerprint=$(getprop ro.build.fingerprint)"',
    '  echo "operator_alpha=$(getprop gsm.operator.alpha)"',
    '  echo "network_type=$(getprop gsm.network.type)"',
    '  echo "multisim_config=$(getprop persist.radio.multisim.config)"',
    '  echo "preferred_network_mode=$(settings get global preferred_network_mode)"',
    '  echo "wifi_scan_always_enabled=$(settings get global wifi_scan_always_enabled)"',
    '  echo "ble_scan_always_enabled=$(settings get global ble_scan_always_enabled)"',
    '  echo "mobile_data_always_on=$(settings get global mobile_data_always_on)"',
    '  echo "private_dns_mode=$(settings get global private_dns_mode)"',
    '  echo "doze_always_on=$(settings get secure doze_always_on)"',
    '  echo "doze_pulse_on_pick_up=$(settings get secure doze_pulse_on_pick_up)"',
    '  echo "doze_tap_gesture=$(settings get secure doze_tap_gesture)"',
    '  echo "adaptive_connectivity_enabled=$(settings get secure adaptive_connectivity_enabled)"',
    "' > battery-capture/device_config.txt",
  ].join('\n'),
};

function readAllDirectoryEntries(
  reader: FileSystemDirectoryReader,
): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const entries: FileSystemEntry[] = [];
    const readBatch = (): void => {
      reader.readEntries(
        (batch) => {
          if (batch.length === 0) {
            resolve(entries);
            return;
          }
          entries.push(...batch);
          readBatch();
        },
        (err) => reject(err),
      );
    };
    readBatch();
  });
}

async function collectEntryFiles(
  entry: FileSystemEntry,
): Promise<Array<{ name: string; file: File }>> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry;
    const file = await new Promise<File>((resolve, reject) => {
      fileEntry.file(resolve, reject);
    });
    return [{ name: file.name, file }];
  }

  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry;
    const children = await readAllDirectoryEntries(dirEntry.createReader());
    const nested = await Promise.all(children.map((child) => collectEntryFiles(child)));
    return nested.flat();
  }

  return [];
}

function toSelectedFiles(fileList: FileList | null): Array<{ name: string; file: File }> {
  if (!fileList) return [];
  return Array.from(fileList).map((file) => ({ name: file.name, file }));
}

/** Landing dropzone with single/multi-file/folder ingestion, progress bar, and ADB capture helper. */
export function DropZone({
  onFilesSelected,
  onLoadDemo,
  loading,
  progress,
  error,
}: DropZoneProps): JSX.Element {
  const [isDragging, setIsDragging] = useState(false);
  const [helperOpen, setHelperOpen] = useState(false);
  const [shellTab, setShellTab] = useState<ShellVariant>('powershell');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [dropError, setDropError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    setDropError(null);
    const selected = toSelectedFiles(event.target.files);
    event.target.value = '';
    if (selected.length > 0) {
      onFilesSelected(selected);
    }
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    if (!loading) setIsDragging(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    if (!loading) setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    const related = event.relatedTarget as Node | null;
    if (!related || !event.currentTarget.contains(related)) {
      setIsDragging(false);
    }
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>): Promise<void> => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (loading) return;

    // Collect entries and fallback File objects synchronously before any await clears DataTransfer.
    const items = Array.from(event.dataTransfer.items ?? []);
    const entries = items
      .map((item) =>
        typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null,
      )
      .filter((entry): entry is FileSystemEntry => entry !== null);
    const fallbackFiles = toSelectedFiles(event.dataTransfer.files);

    setDropError(null);
    if (entries.length > 0) {
      try {
        const collected = await Promise.all(entries.map((entry) => collectEntryFiles(entry)));
        const flat = collected.flat();
        if (flat.length > 0) {
          onFilesSelected(flat);
        }
        return;
      } catch {
        if (fallbackFiles.length > 0) {
          onFilesSelected(fallbackFiles);
          return;
        }
        setDropError('Could not read dropped files. Please try Select file(s) or Select folder.');
        return;
      }
    }

    if (fallbackFiles.length > 0) {
      onFilesSelected(fallbackFiles);
    }
  };

  const handleCopy = async (id: string, text: string): Promise<void> => {
    if (!navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
      }, 2000);
    } catch {
      // Clipboard API unavailable in restricted/non-secure context.
    }
  };

  const pct = Math.min(100, Math.max(0, Math.round(progress?.pct ?? 0)));
  const stage = progress?.stage || 'Processing...';

  return (
    <div className="landing">
      <header className="hero">
        <span className="privacy-pill">100% client-side — Nothing leaves your browser</span>
        <h1>Understand what drains your Android battery</h1>
        <p>
          Get a plain-English Statistical summary of your top battery drainers and overnight sleep
          loss—or switch to Advanced View for full Battery Historian timelines and modem logs.
        </p>
        {onLoadDemo ? (
          <div className="demo-cta-row">
            <button
              type="button"
              className="m3-btn m3-btn-tonal"
              disabled={loading}
              onClick={onLoadDemo}
            >
              Try Demo Report
            </button>
          </div>
        ) : null}
      </header>

      <div className="onboarding-steps" aria-label="Quick start steps">
        <div className="onboarding-step">
          <span className="onboarding-step-num">1</span>
          <strong>Connect your phone</strong>
          <span>Plug in via USB with USB Debugging enabled in Developer options.</span>
        </div>
        <div className="onboarding-step">
          <span className="onboarding-step-num">2</span>
          <strong>Grab the battery log</strong>
          <span>Copy the 1-line command below to save logs into a local folder.</span>
        </div>
        <div className="onboarding-step">
          <span className="onboarding-step-num">3</span>
          <strong>Drop &amp; see what drains it</strong>
          <span>Drag the folder here for instant plain-English &amp; timeline insights.</span>
        </div>
      </div>

      {dropError || error ? (
        <div className="alert-banner alert-critical" role="alert">
          {dropError ?? error}
        </div>
      ) : null}

      <div
        className={`dropzone${isDragging ? ' dragging' : ''}`}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <p className="dropzone-title">
          {loading ? 'Analyzing battery capture...' : 'Drop ADB dump files or folder here'}
        </p>
        <p className="dropzone-subtitle">
          Requires <code>batterystats.txt</code>. Optional companions: <code>packages.txt</code>,{' '}
          <code>gcm.txt</code>, <code>deviceidle.txt</code>, <code>power.txt</code>,{' '}
          <code>battery.txt</code>, <code>device_config.txt</code>, <code>sensors.txt</code>.
        </p>

        <div className="dropzone-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading}
            onClick={() => fileInputRef.current?.click()}
          >
            Select file(s)
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={loading}
            onClick={() => folderInputRef.current?.click()}
          >
            Select folder
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".txt,.log,text/plain"
          className="sr-only-input"
          aria-label="Select file(s)"
          onChange={handleFileChange}
        />
        <input
          ref={folderInputRef}
          type="file"
          multiple
          {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
          className="sr-only-input"
          aria-label="Select folder"
          onChange={handleFileChange}
        />

        {loading ? (
          <div className="progress-wrap">
            <div
              className="progress-bar"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={stage}
            >
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
            <div className="progress-meta">
              <span>{stage}</span>
              <span>{pct}%</span>
            </div>
          </div>
        ) : null}
      </div>

      <section className="capture-helper">
        <button
          type="button"
          className="capture-toggle"
          aria-expanded={helperOpen}
          onClick={() => setHelperOpen((open) => !open)}
        >
          <span>How to capture logs from your phone (ADB)</span>
          <span>{helperOpen ? 'Hide' : 'Show'}</span>
        </button>

        {helperOpen ? (
          <div className="capture-body">
            <div>
              <div className="capture-tabs">
                <h3 className="capture-section-title">Minimum capture (single file)</h3>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleCopy('min', MIN_COMMAND)}
                >
                  {copiedId === 'min' ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <pre className="code-block">
                <code>{MIN_COMMAND}</code>
              </pre>
              <p className="capture-note">
                PowerShell note: in Windows PowerShell, <code>&gt;</code> writes UTF-16LE. Use{' '}
                <code>adb shell dumpsys batterystats | Out-File -Encoding utf8 batterystats.txt</code>{' '}
                for clean UTF-8 (the parser also handles UTF-8 BOM and CRLF automatically).
              </p>
            </div>

            <div>
              <div className="capture-tabs">
                <h3 className="capture-section-title">
                  Full capture (recommended — creates <code>battery-capture/</code>)
                </h3>
                <div className="capture-tab-group">
                  <div className="capture-tab-group" role="tablist" aria-label="Shell variant">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={shellTab === 'powershell'}
                      className={`btn btn-sm${shellTab === 'powershell' ? ' active' : ''}`}
                      onClick={() => setShellTab('powershell')}
                    >
                      PowerShell
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={shellTab === 'bash'}
                      className={`btn btn-sm${shellTab === 'bash' ? ' active' : ''}`}
                      onClick={() => setShellTab('bash')}
                    >
                      Bash
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => handleCopy('full', FULL_CAPTURE_COMMANDS[shellTab])}
                  >
                    {copiedId === 'full' ? 'Copied!' : 'Copy'}
                  </button>
                </div>
              </div>
              <pre className="code-block">
                <code>{FULL_CAPTURE_COMMANDS[shellTab]}</code>
              </pre>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
