import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api/rest';
import { ModelOptionEditor } from '../components/ModelOptionEditor';
import { useAppStore } from '../state/store';
import type { ModelRules, ModelTag } from '../types/domain';

function formatBytes(n: number | null): string {
  if (n === null) return '—';
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

const EMPTY_RULES: ModelRules = { ignore: [], overwrite: {} };

export function Models(): JSX.Element {
  const config = useAppStore((s) => s.config);
  const setConfig = useAppStore((s) => s.setConfig);
  const pulls = useAppStore((s) => s.pullsByName);
  const [tags, setTags] = useState<ModelTag[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pullName, setPullName] = useState('');
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [selected, setSelected] = useState<string>('*');

  async function refresh(): Promise<void> {
    try {
      const r = await api.getModels();
      setTags(r.tags.models);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'failed to load');
    }
  }

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 10_000);
    return (): void => clearInterval(t);
  }, []);

  const modelNames = useMemo(() => {
    const names = new Set<string>(['*']);
    for (const t of tags) names.add(t.name);
    if (config) for (const k of Object.keys(config.models)) names.add(k);
    return [...names].sort();
  }, [tags, config]);

  const rules = useMemo<ModelRules>(() => {
    if (!config) return EMPTY_RULES;
    return config.models[selected] ?? EMPTY_RULES;
  }, [config, selected]);

  async function saveRules(next: ModelRules): Promise<void> {
    if (!config) return;
    try {
      const cfg = await api.patchConfig({ models: { [selected]: next } });
      setConfig(cfg);
      setSavedAt(Date.now());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'save failed');
    }
  }

  async function pull(): Promise<void> {
    const name = pullName.trim();
    if (!name) return;
    try {
      await api.pullModel(name);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'pull failed');
    }
  }

  async function del(name: string): Promise<void> {
    if (!confirm(`Delete model ${name}?`)) return;
    try {
      await api.deleteModel(name);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'delete failed');
    }
  }

  const activePulls = Object.values(pulls);

  return (
    <>
      <div className="panel">
        <h2>Models</h2>
        {error !== null && <div className="error">{error}</div>}
        <div className="row" style={{ marginBottom: 12 }}>
          <input
            placeholder="model name (e.g. llama3.2)"
            value={pullName}
            onChange={(e) => setPullName(e.target.value)}
            style={{ maxWidth: 280 }}
          />
          <button onClick={() => void pull()} disabled={pullName.trim().length === 0}>
            Pull
          </button>
          <button onClick={() => void refresh()}>Refresh</button>
        </div>
        {activePulls.length > 0 && (
          <div className="panel" style={{ background: 'var(--bg-elevated)' }}>
            <h3 style={{ marginTop: 0 }}>Pulls in progress</h3>
            {activePulls.map((p) => {
              const total = p.total ?? 0;
              const done = p.completed ?? 0;
              const pct = total > 0 ? Math.min(100, (done / total) * 100) : 0;
              return (
                <div key={p.name} style={{ marginBottom: 8 }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span className="mono">{p.name}</span>
                    <span className="muted">{p.status}</span>
                  </div>
                  <div className="bar">
                    <div className="bar-fill" style={{ width: `${pct}%` }} />
                  </div>
                  {p.error !== undefined && <div className="error">{p.error}</div>}
                </div>
              );
            })}
          </div>
        )}
        {tags.length === 0 ? (
          <div className="muted">No local models.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Family</th>
                <th>Size</th>
                <th>Default num_ctx</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {tags.map((m) => {
                const ctx = config?.models[m.name]?.overwrite['num_ctx'];
                return (
                  <tr key={m.name}>
                    <td className="mono">{m.name}</td>
                    <td className="muted">{m.details?.family ?? '—'}</td>
                    <td>{formatBytes(m.size)}</td>
                    <td>{typeof ctx === 'number' ? ctx : <span className="muted">— (passthrough)</span>}</td>
                    <td>
                      <button className="danger" onClick={() => void del(m.name)}>
                        Delete
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>Per-model option overrides</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          For each model, choose which option keys to <strong>ignore</strong> from incoming
          requests and which to <strong>overwrite</strong> with a fixed value. Use the wildcard
          <code className="mono"> *</code> entry as the default for unknown models.
        </p>
        <div className="row" style={{ marginBottom: 12 }}>
          <label className="label-stack" style={{ flex: 1, maxWidth: 360 }}>
            <span>Editing rules for</span>
            <select value={selected} onChange={(e) => setSelected(e.target.value)}>
              {modelNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          {savedAt !== null && (
            <span className="ok" style={{ fontSize: 12 }}>
              Saved {new Date(savedAt).toLocaleTimeString()}
            </span>
          )}
        </div>
        <ModelOptionEditor
          rules={rules}
          numCtxPresets={config?.numCtxPresets ?? []}
          onChange={(next) => void saveRules(next)}
        />
      </div>
    </>
  );
}
