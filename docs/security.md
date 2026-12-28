# Security, HTTPS and reverse proxies

## Trusted networks only

RTFM-EV has no user accounts, sessions or per-feature permissions. Anyone who can reach the page can read your messages and use your radio. Do not put it on an untrusted network or open it to the internet.

- **Basic auth is a coarse gate.** `MESHCORE_BASIC_AUTH_USERNAME` and `MESHCORE_BASIC_AUTH_PASSWORD` turn on HTTP Basic auth for the whole app, including the API and `/api/metrics`. Pair it with HTTPS: Basic credentials are not safe over plain HTTP.
- **The MCP endpoint has its own token.** `/mcp` (off by default) is outside Basic auth and opens only with `MESHCORE_MCP_TOKEN`. What an AI client reads goes to its provider. See [AI clients (MCP)](integrations/mcp.md).
- **Permissive CORS by design.** The backend accepts requests from any origin so any device on your network can reach it. Cross-origin browser JavaScript is therefore not a reliable way through the Basic auth gate.
- **Ports of their own.** The [companion bridge](integrations/companion-bridge.md), the [TAK Stream](integrations/tak.md) and the [SNMP agent](integrations/snmp-agent.md) listen on their own ports, without Basic auth and without encryption. They are off by default. Keep their ports on a trusted network.
- **Anyone who can reach the page can upload files** to the Event log (at most 25 MB each unless you change it), and open or delete them. They are stored on the server's disk as they are, without a virus check. The app only opens pictures, PDF and plain text; everything else is a download, so an uploaded web page cannot run inside the app. See [Attachments](features/event-log.md#attachments).
- **LAN observers are read only.** RTFM-EV can read observers from your own MQTT broker (off by default). It never writes to that broker, and what it reads never leaves the app again; what their packet filter dropped is a switch of its own, off by default, and shows on their page only; packets they report (another switch, off by default) cannot be exported or shared, and neither can the nodes, links, counts and graphs made from them (**Viewpoints**, off by default). Channel messages they heard are opened with your own channel keys on your own server, shown as plain text without links or previews, and reach nothing else. Two things a user may do on purpose (add a node as contact, start a reply) each have a switch that is off and ask once more. The map of a viewpoint never moves to a node by itself, because map servers see which area is asked for. A bridge on the broker itself is outside its reach. The broker password is stored unencrypted in the database, so a backup contains it; the API never returns it. See [LAN observers](integrations/lan-observers.md).
- **The wardrive plugin is off by default.** With `MESHCORE_WARDRIVE=true`, `/wardrive/` and `/api/wardrive/` skip the Basic auth gate and use wardrive accounts instead. Keep Basic auth on when you use it, or anyone who can open the wardrive page can open the whole app. See [Wardrive](features/wardrive.md#access-and-security).
- **The fleet key vault is off by default.** With `MESHCORE_FLEET_VAULT_ENABLED=true` the app stores private keys and passwords encrypted under a passphrase. A forgotten passphrase cannot be recovered, and it needs HTTPS. See [Fleet key vault](features/network-and-assets.md#fleet-key-vault).
- **No server-side bots.** This fork removed the upstream Python bot system, so no feature runs user-supplied code on the server.
- **A hosted model provider gets your messages.** Unread summaries and Translate are off by default. With an OpenAI-compatible or Anthropic API set, unread channel messages and the messages you translate leave this computer. The API key is stored unencrypted in the database, like the other integration credentials, so a [backup](backup-and-upgrade.md#backup) contains it; the download for original Remote Terminal does not. The key is never returned by the API or written to the log, is only sent to the server it was saved for, and redirects are not followed. Anyone who can reach the page can still use it, change the provider or run up costs, so set a spend limit at the provider. Use https for a server outside your own network. See [Model provider](features/chat.md#model-provider-for-summaries-and-translate).
- **Mesh text is untrusted.** Names and messages arrive as sent over the air; names are stored as sent, shown and compared with your lists without invisible and direction characters, and a channel sender is matched to a contact by name only (see [Chat](features/chat.md)). If you show them elsewhere (Home Assistant cards, webhooks), never put them into HTML without escaping. See the note in [Home Assistant MQTT discovery](integrations/home-assistant.md#full-monitoring-dashboard-with-message-feed).
- **Limits on what the mesh can add.** Anyone in radio range can send packets, so what a received packet may cost is bounded: adverts create at most a set number of new contacts per hour, an advert counts only when it is newer than the last one from its node and only its signed part is read, a direct message is tried against a fixed number of contacts, and the search for old direct messages of new contacts runs in batches. The counters are on Mesh Health > Adverts. See [Contacts](features/contacts-and-radio.md#contacts).

For real access control, put the app behind a reverse proxy that handles sign-in (see below). User management is outside the scope of this app.

## HTTPS

Some browser features only work on a secure page when you are not on `localhost`: Web Push notifications, the Channel Finder (WebGPU), USB access for fleet configs, and the wardrive page's Bluetooth and GPS.

**Source install.** Make a certificate and start uvicorn with it:

```bash
openssl req -x509 -newkey rsa:4096 -keyout key.pem -out cert.pem -days 365 -nodes -subj '/CN=localhost'
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --ssl-keyfile=key.pem --ssl-certfile=cert.pem
```

**Docker.** `scripts/setup/install_docker.sh` can generate a self-signed certificate for you (on by default). By hand: mount the certificate into the container and override the command:

```yaml
services:
  remoteterm:
    volumes:
      - ./data:/app/data
      - ./cert.pem:/app/cert.pem:ro
      - ./key.pem:/app/key.pem:ro
    command: uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --ssl-keyfile=/app/key.pem --ssl-certfile=/app/cert.pem
```

Accept the browser warning for a self-signed certificate, or use [mkcert](https://github.com/FiloSottile/mkcert) for certificates your devices trust.

**Tailscale.** `tailscale serve --bg 8000` gives the app an HTTPS address on your tailnet (`https://<machine>.<tailnet>.ts.net/`).

## Security headers

Every answer carries `X-Content-Type-Options: nosniff`. The web app page and the wardrive page also send a content security policy and a frame policy.

- Scripts load only from the app itself. Images and requests may go to any `http` or `https` address, because you can point map and terrain tiles at your own server.
- The page can be shown in a frame only by the same address. Home Assistant Ingress works. A frame on **another** address or port (for example a Home Assistant *Webpage* card that points at the app's own URL) stays empty.
- A reverse proxy that adds its own script to the page (some analytics or "optimise" features) will have that script blocked.

## Behind a reverse proxy on a sub-path

RTFM-EV works behind a reverse proxy that serves it under a sub-path, for example `/meshcore/`. All web and API paths are relative, so they work under any prefix.

- The proxy must make sure the sub-path URL ends with a **slash**. At `/meshcore` (no slash) the relative paths break. For Nginx, a `location /meshcore/ { ... }` block does the right thing.
- For a correct installed app (PWA), forward `X-Forwarded-Prefix` with the sub-path (for example `/meshcore`), so the web manifest gets the right start address and scope. `X-Forwarded-Proto` and `X-Forwarded-Host` are respected too.
- Home Assistant Ingress sends no prefix header. The RTFM-EV add-on asks the Home Assistant Supervisor for its Ingress path at startup instead. Running RTFM-EV behind Ingress some other way gets no prefix: the app works, but the installed app and the wardrive cookie use `/`.

## Sign-in at a reverse proxy

RTFM-EV has no sign-in page of its own. When a proxy in front of it handles sign-in (Authelia, oauth2-proxy and the like) and that session runs out, the proxy answers the app's requests with `401` or `403`. The app then goes to the address set under **Settings > Connection > Sign-in redirect**, or reloads the page when that field is empty, so the proxy can show its sign-in page.

- A `401` always counts. A `403` counts only when it is not a backend answer (the backend's own refusals are JSON with a `detail` field).
- A refused WebSocket handshake has no visible status, so after three failed connections in a row the app asks `/api/health` over HTTP and acts on that answer.
- At most one automatic redirect or reload per minute, so it cannot loop.
- The address is stored per browser. Only a path on the same site or an `http(s)` address is accepted, checked again every time it is used.
