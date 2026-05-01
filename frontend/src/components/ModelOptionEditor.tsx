import { useMemo } from 'react';
import type { ModelRules, OptionKey, OptionValue } from '../types/domain';
import { OPTION_KEYS } from '../types/domain';

const OPTION_KIND: Record<OptionKey, 'int' | 'float' | 'string'> = {
  seed: 'int',
  temperature: 'float',
  top_k: 'int',
  top_p: 'float',
  min_p: 'float',
  stop: 'string',
  num_ctx: 'int',
  num_predict: 'int',
};

export type ModelOptionEditorProps = {
  rules: ModelRules;
  onChange: (next: ModelRules) => void;
  numCtxPresets: number[];
};

function parseValue(kind: 'int' | 'float' | 'string', raw: string): OptionValue | null {
  if (raw === '') return null;
  if (kind === 'int') {
    const n = parseInt(raw, 10);
    return Number.isFinite(n) ? n : null;
  }
  if (kind === 'float') {
    const n = parseFloat(raw);
    return Number.isFinite(n) ? n : null;
  }
  return raw;
}

function valueToInput(v: OptionValue | undefined): string {
  if (v === undefined) return '';
  if (Array.isArray(v)) return v.join(',');
  return String(v);
}

export function ModelOptionEditor(props: ModelOptionEditorProps): JSX.Element {
  const { rules, onChange, numCtxPresets } = props;
  const ignoreSet = useMemo(() => new Set(rules.ignore), [rules.ignore]);

  function toggleIgnore(key: OptionKey, on: boolean): void {
    const ignore = on ? [...rules.ignore.filter((k) => k !== key), key] : rules.ignore.filter((k) => k !== key);
    onChange({ ...rules, ignore });
  }

  function setOverwrite(key: OptionKey, value: OptionValue | null): void {
    const next = { ...rules.overwrite };
    if (value === null) {
      delete next[key];
    } else {
      next[key] = value;
    }
    onChange({ ...rules, overwrite: next });
  }

  return (
    <div>
      <table>
        <thead>
          <tr>
            <th>Option</th>
            <th>Ignore from client</th>
            <th>Overwrite value</th>
          </tr>
        </thead>
        <tbody>
          {OPTION_KEYS.map((key) => {
            const kind = OPTION_KIND[key];
            const overwrite = rules.overwrite[key];
            const isCtx = key === 'num_ctx';
            return (
              <tr key={key}>
                <td>
                  <strong className="mono">{key}</strong>
                  <div className="muted" style={{ fontSize: 11 }}>{kind}</div>
                </td>
                <td>
                  <input
                    type="checkbox"
                    style={{ width: 'auto' }}
                    checked={ignoreSet.has(key)}
                    onChange={(e) => toggleIgnore(key, e.target.checked)}
                  />
                </td>
                <td>
                  {isCtx ? (
                    <select
                      value={overwrite === undefined ? '' : String(overwrite)}
                      onChange={(e) =>
                        setOverwrite(
                          key,
                          e.target.value === '' ? null : parseValue('int', e.target.value),
                        )
                      }
                    >
                      <option value="">— do not overwrite —</option>
                      {numCtxPresets.map((n) => (
                        <option key={n} value={n}>
                          {(n / 1024).toFixed(0)}k ({n})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      value={valueToInput(overwrite)}
                      placeholder="— do not overwrite —"
                      onChange={(e) => setOverwrite(key, parseValue(kind, e.target.value))}
                    />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
