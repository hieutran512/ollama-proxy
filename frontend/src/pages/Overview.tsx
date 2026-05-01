import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/rest';
import { GaugeBar } from '../components/Chart/GaugeBar';
import { LineLive, type LineLiveSeries } from '../components/Chart/LineLive';
import { QueueList } from '../components/QueueList';
import { hydrateRequestHistory, hydrateSystemHistory, useAppStore } from '../state/store';
import type { LoadedModel } from '../types/domain';

const GPU_PALETTE = ['#3fb950', '#d29922', '#a371f7', '#f778ba', '#39d4e6', '#f0883e'];

function formatBytes(n: number | null): string {
  if (n === null) return '—';
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function formatPercent(used: number | null, total: number | null): string {
  if (used === null || total === null || total === 0) return '—';
  return `${((used / total) * 100).toFixed(0)}%`;
}

export function Overview(): JSX.Element {
  const ollama = useAppStore((s) => s.ollamaStatus);
  const sysHistory = useAppStore((s) => s.systemHistory);
  const reqHistory = useAppStore((s) => s.requestHistory);
  const latest = sysHistory[sysHistory.length - 1] ?? null;

  // Hydrate from REST on mount so charts populate immediately, even if the
  // socket has not yet pushed its first tick.
  useEffect(() => {
    let cancelled = false;
    void (async (): Promise<void> => {
      try {
        const since = Date.now() - 30 * 60 * 1000; // last 30 minutes
        const [sysHist, reqHist, status] = await Promise.all([
          api.getSystemHistory(since),
          api.getTimeline(since),
          api.getOllamaStatus().catch(() => ({ up: false, version: null })),
        ]);
        if (cancelled) return;
        hydrateSystemHistory(sysHist);
        hydrateRequestHistory(
          reqHist.map((r) => ({
            id: r.id,
            finishedAt: r.finishedAt,
            evalCount: r.evalCount,
            evalDuration: r.evalDuration,
            tps: r.tps,
            status: r.status,
          })),
        );
        useAppStore.getState().setOllamaStatus(status);
      } catch {
        // hydration is best-effort; live ticks will catch up
      }
    })();
    return (): void => {
      cancelled = true;
    };
  }, []);

  const gpuCount = useMemo(
    () => sysHistory.reduce((m, t) => Math.max(m, t.gpus.length), 0),
    [sysHistory],
  );

  const cpuSeries = useMemo<LineLiveSeries[]>(
    () => [
      {
        label: 'CPU %',
        color: '#2f81f7',
        fill: true,
        data: sysHistory.map((t) => ({ ts: t.ts, value: t.cpu })),
      },
    ],
    [sysHistory],
  );

  const cpuTempSeries = useMemo<LineLiveSeries[]>(
    () => [
      {
        label: 'CPU °C',
        color: '#f85149',
        fill: true,
        data: sysHistory.map((t) => ({ ts: t.ts, value: t.cpuTemp })),
      },
    ],
    [sysHistory],
  );

  // Detect whether the host is actually exposing a CPU temperature reading
  // anywhere in our recent history. Windows without LibreHardwareMonitor (or
  // similar) leaves this null, in which case we surface a hint to the user.
  const cpuTempAvailable = useMemo(
    () => sysHistory.some((t) => t.cpuTemp !== null),
    [sysHistory],
  );

  const gpuUtilSeries = useMemo<LineLiveSeries[]>(() => {
    const series: LineLiveSeries[] = [];
    for (let i = 0; i < gpuCount; i++) {
      series.push({
        label: `GPU ${i}`,
        color: GPU_PALETTE[i % GPU_PALETTE.length] ?? '#3fb950',
        data: sysHistory.map((t) => ({ ts: t.ts, value: t.gpus[i]?.util ?? null })),
      });
    }
    return series;
  }, [sysHistory, gpuCount]);

  const gpuTempSeries = useMemo<LineLiveSeries[]>(() => {
    const series: LineLiveSeries[] = [];
    for (let i = 0; i < gpuCount; i++) {
      series.push({
        label: `GPU ${i} °C`,
        color: GPU_PALETTE[i % GPU_PALETTE.length] ?? '#3fb950',
        data: sysHistory.map((t) => ({ ts: t.ts, value: t.gpus[i]?.temp ?? null })),
      });
    }
    return series;
  }, [sysHistory, gpuCount]);

  // VRAM in GB. nvidia-smi's memory.used / memory.total are in MB.
  const vramSeries = useMemo<LineLiveSeries[]>(() => {
    const series: LineLiveSeries[] = [];
    for (let i = 0; i < gpuCount; i++) {
      series.push({
        label: `GPU ${i} VRAM (GB)`,
        color: GPU_PALETTE[i % GPU_PALETTE.length] ?? '#3fb950',
        fill: true,
        data: sysHistory.map((t) => {
          const used = t.gpus[i]?.memUsed;
          return { ts: t.ts, value: used === null || used === undefined ? null : used / 1024 };
        }),
      });
    }
    return series;
  }, [sysHistory, gpuCount]);

  // Total VRAM (GB) per GPU — read the largest reported memTotal for stability.
  const vramTotalGB = useMemo(() => {
    let max = 0;
    for (const t of sysHistory) {
      for (const g of t.gpus) {
        if (g.memTotal !== null && g.memTotal > max) max = g.memTotal;
      }
    }
    return max > 0 ? max / 1024 : 0;
  }, [sysHistory]);

  const tpsSeries = useMemo<LineLiveSeries[]>(
    () => [
      {
        label: 'TPS',
        color: '#3fb950',
        data: reqHistory.map((r) => ({ ts: r.finishedAt, value: r.tps })),
      },
    ],
    [reqHistory],
  );

  const ramPercent =
    latest && latest.ramUsed !== null && latest.ramTotal !== null && latest.ramTotal > 0
      ? (latest.ramUsed / latest.ramTotal) * 100
      : null;

  return (
    <>
      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <h2 style={{ margin: 0 }}>
              Ollama{' '}
              <span className={`tag ${ollama.up ? 'ok' : 'danger'}`}>
                {ollama.up ? 'up' : 'down'}
              </span>
            </h2>
            <div className="muted mono">version {ollama.version ?? 'unknown'}</div>
          </div>
        </div>
      </div>

      <div className="grid grid-4">
        <GaugeBar label="CPU" value={latest?.cpu ?? null} max={100} unit="%" warnAt={75} dangerAt={90} />
        <GaugeBar
          label="CPU temp"
          value={latest?.cpuTemp ?? null}
          max={100}
          unit="°C"
          warnAt={75}
          dangerAt={90}
          {...(cpuTempAvailable ? {} : { missingHint: 'no sensor driver' })}
        />
        <GaugeBar label="RAM" value={ramPercent} max={100} unit="%" warnAt={75} dangerAt={90} />
        {gpuCount === 0 ? (
          <GaugeBar label="GPU" value={null} max={100} unit="%" />
        ) : (
          (latest?.gpus ?? []).map((g, i) => (
            <GaugeBar
              key={`gpu-util-${i}`}
              label={`GPU ${i}`}
              value={g.util}
              max={100}
              unit="%"
              warnAt={75}
              dangerAt={95}
            />
          ))
        )}
      </div>

      <div className="grid grid-2" style={{ marginTop: 16 }}>
        <div className="panel">
          <h2>CPU utilization</h2>
          <LineLive series={cpuSeries} yMin={0} yMax={100} yLabel="%" />
        </div>
        <div className="panel">
          <h2>CPU temperature</h2>
          {cpuTempAvailable ? (
            <LineLive series={cpuTempSeries} yMin={0} yMax={100} yLabel="°C" />
          ) : (
            <div className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>
              CPU temperature not available on this host. Windows does not expose CPU sensors
              without a driver-level helper. Install{' '}
              <a
                href="https://github.com/LibreHardwareMonitor/LibreHardwareMonitor"
                target="_blank"
                rel="noreferrer"
              >
                LibreHardwareMonitor
              </a>{' '}
              and enable its WMI provider to surface a reading here.
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-2">
        <div className="panel">
          <h2>GPU utilization</h2>
          {gpuCount === 0 ? (
            <div className="muted">No GPU detected (nvidia-smi missing or returned no devices).</div>
          ) : (
            <LineLive series={gpuUtilSeries} yMin={0} yMax={100} yLabel="%" />
          )}
        </div>
        <div className="panel">
          <h2>GPU temperature</h2>
          {gpuCount === 0 ? (
            <div className="muted">No GPU detected.</div>
          ) : (
            <LineLive series={gpuTempSeries} yMin={0} yMax={100} yLabel="°C" />
          )}
        </div>
      </div>

      <div className="panel">
        <h2>VRAM {vramTotalGB > 0 && <span className="muted" style={{ fontSize: 12 }}>(0–{vramTotalGB.toFixed(1)} GB)</span>}</h2>
        {gpuCount === 0 ? (
          <div className="muted">No GPU detected.</div>
        ) : (
          <LineLive
            series={vramSeries}
            yMin={0}
            {...(vramTotalGB > 0 ? { yMax: vramTotalGB } : {})}
            yLabel="GB"
          />
        )}
      </div>

      <div className="panel">
        <h2>Tokens / second (per request)</h2>
        <LineLive series={tpsSeries} yMin={0} yLabel="t/s" />
        <div className="muted" style={{ marginTop: 8 }}>
          Showing the most recent {reqHistory.length} requests.
        </div>
      </div>

      <QueueList />

      <LoadedModelsPanel />
    </>
  );
}

function LoadedModelsPanel(): JSX.Element {
  const [items, setItems] = useState<LoadedModel[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function refresh(): Promise<void> {
    try {
      const r = await api.getModels();
      setItems(r.ps.models);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'failed to load');
    }
  }

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 5000);
    return (): void => clearInterval(t);
  }, []);

  async function unload(name: string): Promise<void> {
    try {
      await api.unloadModel(name);
      await refresh();
    } catch {
      // ignore
    }
  }

  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Loaded models</h2>
        <button onClick={() => void refresh()}>Refresh</button>
      </div>
      {error !== null && <div className="error">{error}</div>}
      {items.length === 0 ? (
        <div className="muted">No models currently loaded.</div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Size</th>
              <th>Context</th>
              <th>VRAM (GPU)</th>
              <th>System RAM (CPU)</th>
              <th>GPU offload</th>
              <th>Expires</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((m) => {
              const cpuResident = Math.max(0, m.size - m.size_vram);
              const gpuPct = m.size > 0 ? (m.size_vram / m.size) * 100 : 0;
              return (
                <tr key={m.name}>
                  <td>
                    <div className="mono">{m.name}</div>
                    {m.details?.parameter_size !== undefined && (
                      <div className="muted" style={{ fontSize: 11 }}>
                        {m.details.parameter_size}
                        {m.details.quantization_level !== undefined && ` · ${m.details.quantization_level}`}
                      </div>
                    )}
                  </td>
                  <td>{formatBytes(m.size)}</td>
                  <td className="mono">{m.context_length !== undefined ? m.context_length.toLocaleString() : '—'}</td>
                  <td>
                    <div>{formatBytes(m.size_vram)}</div>
                    <div className="muted" style={{ fontSize: 11 }}>{formatPercent(m.size_vram, m.size)}</div>
                  </td>
                  <td>
                    <div>{formatBytes(cpuResident)}</div>
                    <div className="muted" style={{ fontSize: 11 }}>{formatPercent(cpuResident, m.size)}</div>
                  </td>
                  <td style={{ minWidth: 120 }}>
                    <div className="bar">
                      <div className="bar-fill" style={{ width: `${gpuPct}%` }} />
                    </div>
                    <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
                      {gpuPct >= 99.5 ? 'fully on GPU' : gpuPct < 0.5 ? 'fully on CPU' : `${gpuPct.toFixed(0)}% GPU`}
                    </div>
                  </td>
                  <td className="muted mono">{new Date(m.expires_at).toLocaleTimeString()}</td>
                  <td>
                    <button onClick={() => void unload(m.name)}>Unload</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
