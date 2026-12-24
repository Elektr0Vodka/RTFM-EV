## Update 2026-12-24 (notice when a room server's clock went back)

Branch: `feat/room-clock-notice`.

### Room servers

- A room server only sends posts newer than what you already received, so after its clock jumps back nothing new arrives. The app now spots this from stored data: an advert from the room, heard after your last post from it, with a time more than 5 minutes before that post. Nothing is transmitted for it.
- The room conversation shows a notice with **Resync history** and **Dismiss**; the contact page shows the notice too. The app never resyncs by itself.
- New read-only endpoint `GET /api/contacts/{public_key}/room/clock`. No migration.
- Not tried against a real room server.
