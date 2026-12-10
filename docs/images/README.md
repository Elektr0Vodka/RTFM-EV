# Documentation screenshots

The images in this folder show only invented demo data: made-up node names, keys derived from fixed seeds, positions around Lyon (France) and invented messages. They come from a radio-less scratch instance, never from a real install. That is why the top bar shows "Radio disconnected".

## Regenerate them

You need the backend's Python environment, a built web interface (`cd frontend && npm run build`), Node.js 22 or newer and Chrome or Edge.

1. Make a new scratch database. The script refuses to overwrite an existing file.

   ```bash
   python scripts/demo/seed_demo_db.py --db /tmp/rtfm-demo.db
   ```

2. Start a backend on it on a free port. `MESHCORE_TCP_HOST=127.0.0.1` with port 1 never answers, so the server does not look for a serial radio and never connects to one.

   ```bash
   MESHCORE_DATABASE_PATH=/tmp/rtfm-demo.db MESHCORE_TCP_HOST=127.0.0.1 MESHCORE_TCP_PORT=1 \
   MESHCORE_UPDATE_CHECK_ENABLED=false uv run uvicorn app.main:app --host 127.0.0.1 --port 8797
   ```

3. Take the screenshots. The script starts its own headless browser with a fresh profile, refuses to run when its debugging port (default 9447) is in use, and checks that the instance has the demo channel.

   ```bash
   node scripts/demo/take_doc_screenshots.mjs --base http://127.0.0.1:8797 \
     --chrome "C:/Program Files/Google/Chrome/Application/chrome.exe" --out docs/images
   ```

   `--only node-map,fleet` retakes some of them. Desktop shots are 1440 x 900, phone shots 390 x 844, both at scale 1. Map shots are saved as JPEG to keep them small.

4. Stop the backend and delete the scratch database.

The shot list (page, size, theme) is the `SHOTS` table at the top of `scripts/demo/take_doc_screenshots.mjs`. The seeded data is described in `scripts/demo/seed_demo_db.py`.
