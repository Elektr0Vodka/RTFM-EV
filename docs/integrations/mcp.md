# AI clients (MCP)

RTFM-EV can serve a read-only [Model Context Protocol](https://modelcontextprotocol.io) endpoint at `/mcp`. An AI client such as Claude Code can then answer questions like "which repeaters went quiet since yesterday?" or "what was said about the antenna in #test this week?" from what your server has stored.

It only reads. No tool can send a message, change a setting or use the radio.

## Before you switch it on

- **What the AI reads goes to its provider.** Channel messages, node names, public keys and node positions leave your server when the client asks for them.
- **Mesh text can try to steer the AI.** Anyone on the mesh can write a message or a node name that is meant as an instruction for it. The tools mark such text as untrusted and tell the AI to treat it as data. That lowers the risk; it does not remove it. Be careful when the same client can also reach your files, mail or other tools.
- **The token is sent with every request.** Over plain HTTP anyone on the path can read it. Use [HTTPS or a VPN](../security.md#https) outside a network you trust.

## Switch it on

Make a token:

```bash
python -c "import secrets; print(secrets.token_urlsafe(32))"
```

Set these environment variables and restart:

| Variable | Default | Effect |
|---|---|---|
| `MESHCORE_MCP_ENABLED` | `false` | Serve `/mcp`. Off: it answers 404. |
| `MESHCORE_MCP_TOKEN` | *(none)* | The token clients send. At least 32 characters; the app does not start with a shorter one. |
| `MESHCORE_MCP_PRIVATE_CHANNELS` | `false` | Include private channels. Off: only Public and hashtag channels anyone can join. |

The endpoint has its own login. The Basic auth password does not open it, and the token opens nothing else.

## Connect a client

For Claude Code:

```bash
claude mcp add --transport http rtfm-ev http://YOUR-SERVER:8000/mcp --header "Authorization: Bearer YOUR-TOKEN"
```

Any client that supports streamable HTTP and a fixed `Authorization` header can use the same address and header. Clients that only accept OAuth cannot connect.

## Tools

| Tool | Answers |
|---|---|
| `get_status` | Is the radio connected, and how much is stored |
| `list_channels` | Channels that can be searched, and when they were last used |
| `search_messages` | Channel messages by channel, text, sender and age |
| `find_nodes` | Nodes by part of a name or key, by kind |
| `get_node` | One node: last heard, position, route, paths of its adverts, battery |
| `get_node_telemetry` | Stored telemetry of one node |
| `get_mesh_health` | Who sends the most flood adverts |
| `list_quiet_repeaters` | Repeaters not heard for a while. Your radio did not hear them; they can still be working. |
| `list_alerts` | Alerts from Node watch and Route watch |

A search goes back at most 7 days (168 hours) and returns at most 100 rows. Two calls run at a time, and a call stops after 20 seconds.

## What it never returns

- Direct messages and room server messages.
- Channel keys. A channel is named by a short `channel_ref`, and a channel key inside a message, in the usual hex, base64 and link forms, is replaced by `[key removed]`. Someone who spells a key out in another way in a channel can still be read.
- Your notes and nicknames for a contact, passwords, and settings.
- Messages the chat hides: blocked senders, and spam, malformed messages and the like when you hide those. Muted channels are included, and a blocked node can still be found as a node.

A channel whose name starts with `#` but that has its own secret key, such as a community channel, counts as private.

The server log gets one line per call with the tool's name and duration, never what was asked.

## Limits

- Not available with [multiple radios](../multiple-radios.md).
- The Home Assistant add-on has no options for it.
