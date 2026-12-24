## Update 2026-12-24 (share a channel by QR code or link)

Branch `feat/channel-share`. No migration.

### Channels

- Channel info has a **Share channel** section: QR code, **Copy link** and **Save QR image**, in the MeshCore `meshcore://channel/add` link format. Built in the browser; nothing is transmitted. A private channel's code stays hidden until asked for.
- **Add channel/contact > Private channel** takes a pasted **Channel link**, and a channel link in a chat message has **Add channel**. Both confirm first and leave a channel you already have as it is.
- A link's region is applied to the newly added channel.
