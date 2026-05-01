import { useEffect, useState } from 'react';
import { useAppStore } from '../state/store';

function formatWait(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`;
}

export function QueueList(): JSX.Element {
  const queue = useAppStore((s) => s.queue);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return (): void => clearInterval(t);
  }, []);

  return (
    <div className="panel">
      <h2>Queue</h2>
      <div className="row" style={{ marginBottom: 12 }}>
        <div className="stat">
          <span className="label">Active</span>
          <span className="value">{queue.active}</span>
        </div>
        <div className="stat">
          <span className="label">Pending</span>
          <span className="value">{queue.pending}</span>
        </div>
      </div>
      {queue.items.length === 0 ? (
        <div className="muted">No pending requests.</div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Model</th>
              <th>Endpoint</th>
              <th>Waiting</th>
            </tr>
          </thead>
          <tbody>
            {queue.items.map((it) => (
              <tr key={it.id}>
                <td className="mono">{it.id.slice(0, 8)}</td>
                <td>{it.model}</td>
                <td className="mono">{it.endpoint}</td>
                <td>{formatWait(now - it.queuedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
