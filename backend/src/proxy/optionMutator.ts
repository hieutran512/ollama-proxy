import type { ModelRules } from '../config/schema.js';
import type { OllamaOptions } from '../types/ollama.js';

export function mutateOptions(
  input: OllamaOptions | undefined,
  rules: ModelRules,
): OllamaOptions {
  const out: Record<string, unknown> = { ...(input ?? {}) };
  for (const key of rules.ignore) {
    delete out[key];
  }
  for (const [key, value] of Object.entries(rules.overwrite)) {
    out[key] = value;
  }
  return out as OllamaOptions;
}
