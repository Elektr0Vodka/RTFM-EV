"""Read-only MCP server at ``/mcp`` (docs/integrations/mcp.md).

This module stays free of heavy imports: with the feature off, the ``mcp``
package is never loaded.
"""


def mcp_active(settings) -> bool:
    """On and allowed. A multi-radio worker never serves it (it has a worker token)."""
    return bool(settings.mcp_enabled) and not settings.worker_token
