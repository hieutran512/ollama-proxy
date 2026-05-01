import { describe, expect, it } from 'vitest';
import { resolveRules } from '../src/proxy/modelResolver.js';
import { configSchema, type Config } from '../src/config/schema.js';

function makeConfig(models: Config['models']): Config {
  return configSchema.parse({ models });
}

describe('resolveRules', () => {
  it('exact match wins', () => {
    const cfg = makeConfig({
      '*': { ignore: [], overwrite: { num_ctx: 4096 } },
      'llama3': { ignore: ['seed'], overwrite: { num_ctx: 16384 } },
    });
    expect(resolveRules('llama3', cfg)).toEqual({
      ignore: ['seed'],
      overwrite: { num_ctx: 16384 },
    });
  });

  it('falls back to wildcard for unknown model', () => {
    const cfg = makeConfig({
      '*': { ignore: ['seed'], overwrite: { num_ctx: 8192 } },
    });
    expect(resolveRules('unknown-model', cfg)).toEqual({
      ignore: ['seed'],
      overwrite: { num_ctx: 8192 },
    });
  });

  it('returns empty rules when neither exact nor wildcard exists', () => {
    const cfg = makeConfig({});
    expect(resolveRules('any', cfg)).toEqual({ ignore: [], overwrite: {} });
  });
});
