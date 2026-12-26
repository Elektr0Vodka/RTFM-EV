## Update 2026-12-26 (cockpit, phase 2, part 1)

Branch: `feat/cockpit-format-store`. Migration `_213` (table `made_cockpits`).

### Cockpit

- Groundwork for making the cockpit your own; nothing changes on screen yet. A cockpit can now be described in a small file (which instrument stands where, the hull, own colours, the warp, trinkets) and saved on the server, so the editor that follows has a place to keep them.
- A cockpit file may come from somebody else. It is read as typed values only (names from a fixed list, six-digit colours, small whole numbers, short texts without invisible characters) with strict size limits, on the server and in the browser by the same rules. Nothing in it can hold markup or an address, and it never carries a message, a node name or a position. An instrument or trinket from a newer version leaves its place empty instead of refusing the file.
- New API: `GET/POST /api/cockpits/made`, `PUT/DELETE /api/cockpits/made/{id}` (at most 40 cockpits, 8 kB each).
