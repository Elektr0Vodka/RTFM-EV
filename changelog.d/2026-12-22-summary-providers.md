## Update 2026-12-22 (Model providers for summaries and Translate)

Branch: `feat/summary-providers`

### Chat

- New: unread channel summaries and Translate can use any OpenAI-compatible
  chat API (OpenAI, OpenRouter, LM Studio, vLLM, llama.cpp) or the Anthropic
  API, next to Ollama. Settings > Messages and chat > Unread channel summaries.
  Existing Ollama setups keep working as they are.
- With a hosted provider the unread channel messages and the messages you
  translate leave this computer and may cost money. The settings screen says so,
  and nothing is sent until you set it up and switch it on.
- A failed call to one of the new providers says why: key refused, unknown model
  or address, no credit, too many requests, timeout, refusal, or an empty or
  cut-off answer.

### Security

- The API key is write-only: the settings API only tells whether one is saved.
  Another provider, or an address on another server, removes it. Redirects are
  not followed. A database backup contains the key, like other credentials.
- Fixed: with `MESHCORE_LOG_LEVEL=DEBUG` the database library logged every SQL
  value, so saved tokens could end up in the log and in the debug snapshot. Its
  log level is now INFO at most.

### Database

- Migration `_192`: `app_settings.llm_provider`, `llm_base_url`, `llm_model` and
  `llm_api_key`.
