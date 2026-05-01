import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/rest';
import { GaugeBar } from '../components/Chart/GaugeBar';
import { LineLive, type LineLiveSeries } from '../components/Chart/LineLive';
import { QueueList } from '../components/QueueList';
import { useAppStore } from '../state/store';
import type { LoadedModel } from '../types/domain';

function formatBytes(n: number | null): string {
  if (n === null) return '—';
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

export function Overview(): JSX.Element {
  const ollama = useAppStore((s) => s.ollamaStatus);
  const sysHistory = useAppStore((s) => s.systemHistory);
  const reqHistory = useAppStore((s) => s.requestHistory);
  const latest = sysHistory[sysHistory.length - 1] ?? null;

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

  const tempSeries = useMemo<LineLiveSeries[]>(() => {
    const cpu = sysHistory.map((t) => ({ ts: t.ts, value: t.cpuTemp }));
    const gpuSeries: LineLiveSeries[] = [];
    const gpuCount = sysHistory.reduce((m, t) => Math.max(m, t.gpus.length), 0);
    for (let i = 0; i < gpuCount; i++) {
      gpuSeries.push({
        label: `GPU ${i} °C`,
        color: i === 0 ? '#3fb950' : '#d29922',
        data: sysHistory.map((t) => ({ ts: t.ts, value: t.gpus[i]?.temp ?? null })),
      });
    }
    return [{ label: 'CPU °C', color: '#f85149', data: cpu }, ...gpuSeries];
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

  const gpuMemPercent = (() => {
    if (!latest || latest.gpus.length === 0) return null;
    const g = latest.gpus[0]!;
    if (g.memUsed === null || g.memTotal === null || g.memTotal === 0) return null;
    return (g.memUsed / g.memTotal) * 100;
  })();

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
          <div className="row">
            <button onClick={() => void api.reloadOllama()}>Reload</button>
            <button onClick={() => void api.updateOllama()}>Update</button>
          </div>
        </div>
      </div>

      <div className="grid grid-4">
        <GaugeBar label="CPU" value={latest?.cpu ?? null} max={100} unit="%" warnAt={75} dangerAt={90} />
        <GaugeBar label="CPU temp" value={latest?.cpuTemp ?? null} max={100} unit="°C" warnAt={75} dangerAt={90} />
        <GaugeBar label="RAM" value={ramPercent} max={100} unit="%" warnAt={75} dangerAt={90} />
        <GaugeBar
          label="GPU 0 mem"
          value={gpuMemPercent}
          max={100}
          unit="%"
          warnAt={80}
          dangerAt={95}
        />
      </div>

      <div className="grid grid-2" style={{ marginTop: 16 }}>
        <div className="panel">
          <h2>CPU utilization</h2>
          <LineLive series={cpuSeries} yMin={0} yMax={100} yLabel="%" />
        </div>
        <div className="panel">
          <h2>Temperatures</h2>
          <LineLive series={tempSeries} yMin={0} yLabel="°C" />
        </div>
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
              <th>VRAM</th>
              <th>Size</th>
              <th>Expires</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((m) => (
              <tr key={m.name}>
                <td className="mono">{m.name}</td>
                <td>{formatBytes(m.size_vram)}</td>
                <td>{formatBytes(m.size)}</td>
                <td className="muted mono">{new Date(m.expires_at).toLocaleTimeString()}</td>
                <td>
                  <button onClick={() => void unload(m.name)}>Unload</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
