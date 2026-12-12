## Update 2026-12-12 (The app answers during a database migration)

Branch `feat/migration-progress-page`.

### Upgrades
- While a database migration runs at startup the browser now shows a page that says so, instead of a connection error: which step is running ("Step 2 of 3"), that it can take minutes and that you should not restart. It opens the app by itself when the update is done. The page follows the browser language (English, Dutch, German). This replaces the "does not answer at all" behaviour noted for migration 191.
- An app that was already open shows the same message under the top bar and in the chat window, and continues by itself.
- `GET /api/health` answers 200 with `"status": "migrating"`, the current and target schema version and the step. Other API routes and the WebSocket answer 503 with `Retry-After` and `"code": "database_migrating"`.
- With several radios, the workspace of a radio whose database is being updated shows the same page.
- A start without pending migrations, and the first start with a new database, are unchanged.
- A failed migration now stops the process with exit code 3. Before, it logged the failure and then kept hanging without answering, so Docker or systemd did not see it. With a restart policy the server starts again and repeats the migration and the error.
