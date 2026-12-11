## Update 2026-12-11 (Doc screenshots retaken, docs/retake-screenshots)

No migration. No new dependency.

### Documentation

- Retook the documentation screenshots that no longer matched the app (chat
  list column, grouped sidebar, current wording and message layout):
  chat-channel, chat-channel-mceu-dark, contact-manager, fleet, meshdeck,
  mesh-health-adverts, mesh-health-relay-reception, packets-history, settings
  and phone-chat. All show only the seeded demo data.
- Captions of the chat, MeshDeck and phone chat images now describe what the
  new images show.
- `scripts/demo/take_doc_screenshots.mjs` hides toasts before each capture, so
  the scratch backend's "Reconnection failed" notice no longer lands in a shot.
