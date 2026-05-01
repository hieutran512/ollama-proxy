import { useEffect, useState } from 'react';
import { api, ApiError } from '../api/rest';
import type { Config } from '../types/domain';
import { useAppStore } from '../state/store';

export function ProxyPage(): JSX.Element {
  const config = useAppStore((s) => s.config);
  const setConfig = useAppStore((s) => s.setConfig);

  const [draft, setDraft] = useState<Config | null>(config);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (config) setDraft(config);
  }, [config]);

  if (!draft) {
    return <div className="panel muted">Loading config…</div>;
  }

  async function save(): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      const next = await api.patchConfig({ proxy: draft!.proxy });
      setConfig(next);
      setSavedAt(Date.now());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'save failed');
    } finally {
      setBusy(false);
    }
  }

  function patch(p: Partial<Config['proxy']>): void {
    setDraft((d) => (d ? { ...d, proxy: { ...d.proxy, ...p } } : d));
  }

  function patchHttps(p: Partial<Config['proxy']['https']>): void {
    setDraft((d) =>
      d ? { ...d, proxy: { ...d.proxy, https: { ...d.proxy.https, ...p } } } : d,
    );
  }

  return (
    <div className="panel">
      <h2>Proxy configuration</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Changes apply live. Port or HTTPS changes restart the listener — your browser may need to
        reconnect.
      </p>

      <div className="grid grid-2">
        <div className="field">
          <label>Listen port</label>
          <input
            type="number"
            value={draft.proxy.port}
            min={1}
            max={65535}
            onChange={(e) => patch({ port: Number(e.target.value) })}
          />
        </div>
        <div className="field">
          <label>Listen host</label>
          <input
            value={draft.proxy.host}
            onChange={(e) => patch({ host: e.target.value })}
          />
        </div>
        <div className="field">
          <label>Parallel requests</label>
          <input
            type="number"
            value={draft.proxy.parallel}
            min={1}
            max={256}
            onChange={(e) => patch({ parallel: Number(e.target.value) })}
          />
        </div>
        <div className="field">
          <label>Ollama base URL</label>
          <input
            value={draft.proxy.ollamaBaseUrl}
            onChange={(e) => patch({ ollamaBaseUrl: e.target.value })}
          />
        </div>
        <div className="field">
          <label>Metrics retention (hours)</label>
          <input
            type="number"
            value={draft.proxy.metricsRetentionHours}
            min={1}
            max={720}
            onChange={(e) => patch({ metricsRetentionHours: Number(e.target.value) })}
          />
        </div>
        <div className="field">
          <label>Max request body bytes</label>
          <input
            type="number"
            value={draft.proxy.maxRequestBodyBytes}
            min={1024}
            onChange={(e) => patch({ maxRequestBodyBytes: Number(e.target.value) })}
          />
        </div>
      </div>

      <h3>Proxied endpoints</h3>
      <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
        One path per line. Requests to other paths fall through to the static server.
      </div>
      <textarea
        rows={5}
        value={draft.proxy.proxiedEndpoints.join('\n')}
        onChange={(e) =>
          patch({
            proxiedEndpoints: e.target.value
              .split('\n')
              .map((s) => s.trim())
              .filter((s) => s.length > 0),
          })
        }
      />

      <h3>HTTPS</h3>
      <div className="row">
        <label className="row" style={{ gap: 6 }}>
          <input
            type="checkbox"
            style={{ width: 'auto' }}
            checked={draft.proxy.https.enabled}
            onChange={(e) => patchHttps({ enabled: e.target.checked })}
          />
          Enabled
        </label>
      </div>
      <div className="grid grid-2" style={{ marginTop: 8 }}>
        <div className="field">
          <label>Certificate path</label>
          <input
            value={draft.proxy.https.certPath}
            onChange={(e) => patchHttps({ certPath: e.target.value })}
            disabled={!draft.proxy.https.enabled}
            placeholder="/path/to/cert.pem"
          />
        </div>
        <div className="field">
          <label>Key path</label>
          <input
            value={draft.proxy.https.keyPath}
            onChange={(e) => patchHttps({ keyPath: e.target.value })}
            disabled={!draft.proxy.https.enabled}
            placeholder="/path/to/key.pem"
          />
        </div>
      </div>

      {error !== null && <div className="error" style={{ marginTop: 8 }}>{error}</div>}
      <div className="row" style={{ marginTop: 12 }}>
        <button onClick={() => void save()} disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        {savedAt !== null && (
          <span className="ok" style={{ fontSize: 12 }}>
            Saved {new Date(savedAt).toLocaleTimeString()}
          </span>
        )}
      </div>
    </div>
  );
}
