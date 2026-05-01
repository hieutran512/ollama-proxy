import { describe, expect, it } from 'vitest';
import { mutateOptions } from '../src/proxy/optionMutator.js';

describe('mutateOptions', () => {
  it('drops keys listed in ignore', () => {
    const out = mutateOptions(
      { seed: 1, temperature: 0.7, top_k: 40 },
      { ignore: ['seed'], overwrite: {} },
    );
    expect(out).toEqual({ temperature: 0.7, top_k: 40 });
  });

  it('overwrite wins over input', () => {
    const out = mutateOptions(
      { num_ctx: 2048, temperature: 0.9 },
      { ignore: [], overwrite: { num_ctx: 8192 } },
    );
    expect(out).toEqual({ num_ctx: 8192, temperature: 0.9 });
  });

  it('preserves keys not in either list', () => {
    const out = mutateOptions(
      { seed: 1, top_p: 0.95, num_predict: 100 },
      { ignore: ['seed'], overwrite: { num_ctx: 8192 } },
    );
    expect(out).toEqual({ top_p: 0.95, num_predict: 100, num_ctx: 8192 });
  });

  it('handles undefined input', () => {
    const out = mutateOptions(undefined, { ignore: [], overwrite: { num_ctx: 4096 } });
    expect(out).toEqual({ num_ctx: 4096 });
  });

  it('handles empty rules', () => {
    const out = mutateOptions({ seed: 1 }, { ignore: [], overwrite: {} });
    expect(out).toEqual({ seed: 1 });
  });

  it('overwrite happens after ignore (overwrite of an ignored key still applies)', () => {
    const out = mutateOptions(
      { num_ctx: 1024 },
      { ignore: ['num_ctx'], overwrite: { num_ctx: 8192 } },
    );
    expect(out).toEqual({ num_ctx: 8192 });
  });
});
