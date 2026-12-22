## Update 2026-12-22 (read-only MCP server for AI clients)

Branch: `feat/mcp-server`

### Integrations

- Added: an MCP endpoint at `/mcp`, off by default, so an AI client such as
  Claude Code can answer questions from stored data: channel messages, nodes,
  telemetry, mesh health, quiet repeaters and alerts. Nine tools, all
  read-only; none can send or use the radio.
- It has its own token (`MESHCORE_MCP_TOKEN`, at least 32 characters). Direct
  messages, room server messages, channel keys and contact notes are never
  returned. Private channels only with `MESHCORE_MCP_PRIVATE_CHANNELS=true`.
- See `docs/integrations/mcp.md`, including what leaves your server and the
  risk of mesh text that addresses the AI.
- New dependency: `mcp`. No migration.
