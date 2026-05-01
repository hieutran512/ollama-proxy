import { spawn } from 'node:child_process';
import { platform } from 'node:os';
import { createLogger } from '../util/logger.js';

const log = createLogger('metrics:cpuTemp');

type Source = 'thermalZone' | 'libreHardwareMonitor' | 'openHardwareMonitor';

/** Per-source availability cache. */
const availability: Record<Source, boolean | null> = {
  thermalZone: null,
  libreHardwareMonitor: null,
  openHardwareMonitor: null,
};

const COMMANDS: Record<Source, string> = {
  // ACPI thermal zone — present on most laptops + many desktops without elevation,
  // but reports 0 on hardware that doesn't wire it up.
  thermalZone:
    "$t = (Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue).CurrentTemperature; if ($t) { ($t | Where-Object { $_ -gt 2731 } | ForEach-Object { ($_ / 10) - 273.15 } | Select-Object -First 1) }",
  // LibreHardwareMonitor (when running with WMI provider enabled).
  libreHardwareMonitor:
    "(Get-CimInstance -Namespace root/LibreHardwareMonitor -ClassName Sensor -ErrorAction SilentlyContinue | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -like '*CPU*' } | Select-Object -First 1).Value",
  // OpenHardwareMonitor (legacy, same pattern).
  openHardwareMonitor:
    "(Get-CimInstance -Namespace root/OpenHardwareMonitor -ClassName Sensor -ErrorAction SilentlyContinue | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -like '*CPU*' } | Select-Object -First 1).Value",
};

function runPowerShell(command: string): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', command], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      resolve(null);
    }, 2000);
    child.stdout.on('data', (d: Buffer) => {
      stdout += d.toString('utf8');
    });
    child.once('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(null);
    });
    child.once('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        resolve(null);
        return;
      }
      resolve(stdout.trim());
    });
  });
}

async function tryRead(source: Source): Promise<number | null> {
  if (availability[source] === false) return null;
  const out = await runPowerShell(COMMANDS[source]);
  if (out === null || out.length === 0) {
    if (availability[source] === null) availability[source] = false;
    return null;
  }
  const n = parseFloat(out);
  if (!Number.isFinite(n) || n <= 0 || n >= 200) {
    if (availability[source] === null) availability[source] = false;
    return null;
  }
  if (availability[source] === null) {
    availability[source] = true;
    log.info(`CPU temperature available via ${source}`);
  }
  return n;
}

/**
 * Best-effort Windows CPU temperature reader. Tries cheap ACPI WMI first, then
 * LibreHardwareMonitor / OpenHardwareMonitor if installed. Returns null on
 * non-Windows hosts and on Windows hosts where no usable source is available.
 */
export async function readCpuTempWindows(): Promise<number | null> {
  if (platform() !== 'win32') return null;
  const order: Source[] = ['thermalZone', 'libreHardwareMonitor', 'openHardwareMonitor'];
  for (const source of order) {
    const v = await tryRead(source);
    if (v !== null) return v;
  }
  return null;
}

/**
 * Returns true while at least one Windows fallback source is still being
 * probed (or has previously succeeded). After all sources fail once, this
 * returns false and the poller can stop calling readCpuTempWindows().
 */
export function isWindowsCpuTempPossible(): boolean {
  if (platform() !== 'win32') return false;
  return Object.values(availability).some((v) => v !== false);
}
