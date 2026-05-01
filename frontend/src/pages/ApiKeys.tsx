import { useEffect, useState } from 'react';
import { api, ApiError } from '../api/rest';
import type { ApiKey } from '../types/domain';

export function ApiKeys(): JSX.Element {
  const [enabled, setEnabled] = useState(false);
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<{ key: string; label: string } | null>(null);
  const [label, setLabel] = useState('');
  const [expiresAt, setExpiresAt] = useState<string>('');

  async function refresh(): Promise<void> {
    try {
      const r = await api.getApiKeys();
      setEnabled(r.enabled);
      setKeys(r.keys);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'failed to load');
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function toggle(on: boolean): Promise<void> {
    try {
      await api.setApiKeysEnabled(on);
      setEnabled(on);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'toggle failed');
    }
  }

  async function create(): Promise<void> {
    try {
      const exp = expiresAt.length > 0 ? Date.parse(expiresAt) : null;
      const result = await api.createApiKey(label.trim() || 'unnamed', Number.isNaN(exp) ? null : exp);
      setNewKey({ key: result.key, label: result.record.label });
      setLabel('');
      setExpiresAt('');
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'create failed');
    }
  }

  async function setKeyEnabled(id: string, on: boolean): Promise<void> {
    try {
      await api.patchApiKey(id, { enabled: on });
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'update failed');
    }
  }

  async function remove(id: string): Promise<void> {
    if (!confirm('Remove this API key? This cannot be undone.')) return;
    try {
      await api.deleteApiKey(id);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'delete failed');
    }
  }

  return (
    <>
      <div className="panel">
        <h2>API key authentication</h2>
        <div className="row">
          <label className="row" style={{ gap: 6 }}>
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              checked={enabled}
              onChange={(e) => void toggle(e.target.checked)}
            />
            Require API key on <code className="mono">/api/*</code>
          </label>
        </div>
        <div className="muted" style={{ marginTop: 6, fontSize: 12 }}>
          When disabled (default), the proxy accepts all requests. When enabled, callers must send{' '}
          <code className="mono">Authorization: Bearer &lt;key&gt;</code>.
        </div>
        {error !== null && <div className="error" style={{ marginTop: 8 }}>{error}</div>}
      </div>

      <div className="panel">
        <h2>Create a new key</h2>
        <div className="grid grid-3">
          <div className="field">
            <label>Label</label>
            <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="ci, my-laptop, …" />
          </div>
          <div className="field">
            <label>Expires (optional)</label>
            <input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
          </div>
          <div className="field">
            <label>&nbsp;</label>
            <button onClick={() => void create()}>Generate</button>
          </div>
        </div>
        {newKey !== null && (
          <div className="panel" style={{ background: 'var(--bg-elevated)' }}>
            <h3 style={{ marginTop: 0 }}>Copy this key now — it will not be shown again</h3>
            <div className="muted" style={{ fontSize: 12 }}>{newKey.label}</div>
            <code className="mono" style={{ wordBreak: 'break-all', display: 'block', marginTop: 6 }}>
              {newKey.key}
            </code>
            <button style={{ marginTop: 8 }} onClick={() => setNewKey(null)}>
              I've copied it
            </button>
          </div>
        )}
      </div>

      <div className="panel">
        <h2>Existing keys</h2>
        {keys.length === 0 ? (
          <div className="muted">No keys yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Label</th>
                <th>Created</th>
                <th>Expires</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id}>
                  <td>{k.label}</td>
                  <td className="muted mono">{new Date(k.createdAt).toLocaleString()}</td>
                  <td className="muted mono">
                    {k.expiresAt === null ? '—' : new Date(k.expiresAt).toLocaleString()}
                  </td>
                  <td>
                    <span className={`tag ${k.enabled ? 'ok' : 'danger'}`}>
                      {k.enabled ? 'enabled' : 'disabled'}
                    </span>
                  </td>
                  <td className="row">
                    <button onClick={() => void setKeyEnabled(k.id, !k.enabled)}>
                      {k.enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button className="danger" onClick={() => void remove(k.id)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
