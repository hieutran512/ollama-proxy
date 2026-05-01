import type { Config, ModelRules } from '../config/schema.js';

const EMPTY_RULES: ModelRules = { ignore: [], overwrite: {} };

export function resolveRules(model: string, config: Config): ModelRules {
  const exact = config.models[model];
  if (exact) return exact;
  const wildcard = config.models['*'];
  if (wildcard) return wildcard;
  return EMPTY_RULES;
}
