## Update 2026-12-27 (Mesh Visualizer: play back the last hours)

Branch: `feat/visualizer-playback`. No migration.

### Mesh Visualizer

- **Play back** plays the last 1, 3, 12 or 24 hours from the flood copies your radio stored: play, pause, 10 to 900 times the speed, and a time bar to drag. Nodes keep their places, lines come and go with the packets that used them.
- The bar begins where the stored packets begin. Times in which the app was not listening are hatched, skipped while playing and never drawn as a quiet mesh.
- Events of the event log stand on the bar by name and time. A press goes to that moment.
- With reduced motion it moves in steps, without dots. Closing it returns to the period that was chosen.

### API

- `GET /api/links/playback` gives the stored span with its gaps, `GET /api/links/playback/floods` the copies in it, at most 1000 rows at a time. Both read only.
