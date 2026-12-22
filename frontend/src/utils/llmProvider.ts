import type { AppSettings } from '../types';

type LlmSettings = Pick<
  AppSettings,
  'ollama_enabled' | 'ollama_model' | 'llm_provider' | 'llm_base_url' | 'llm_model'
>;

/** Same rule as the server's `llm_config`: switched on and set up far enough to ask the model. */
export function llmReady(settings: LlmSettings | null | undefined): boolean {
  if (!settings?.ollama_enabled) return false;
  if ((settings.llm_provider ?? 'ollama') === 'ollama') return !!settings.ollama_model.trim();
  return !!settings.llm_base_url && !!settings.llm_model?.trim();
}

/** Text per server error code (`LlmErrorCode` in `app/services/llm_client.py`). */
export const LLM_ERROR_KEYS: Readonly<Record<string, string>> = {
  bad_key: 'llm_error_bad_key',
  not_found: 'llm_error_not_found',
  quota: 'llm_error_quota',
  rate_limit: 'llm_error_rate_limit',
  timeout: 'llm_error_timeout',
  refused: 'llm_error_refused',
  empty: 'llm_error_empty',
  too_long: 'llm_error_too_long',
  unreachable: 'llm_error_unreachable',
  server_error: 'llm_error_server_error',
  rejected: 'llm_error_rejected',
};
