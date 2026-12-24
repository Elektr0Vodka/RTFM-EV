## Update 2026-12-24 (another program could delete the database log in use)

Branch: `fix/live-wal-delete`. No new migration.

### Database

- Fixed: from the first start on a new database until the next restart, another program that opened and closed the database file (a SQLite tool, a backup script) deleted the write-ahead log the server was writing to. What the server stored after that could be lost. This happened on Linux and macOS, so also in Docker. It also applied to the start that upgraded a database from before schema version 49.
- The backup made before migration 49 is now one complete file, `meshcore.db.pre-fk-migration.bak`, without `-wal` and `-shm` files next to it.
- The backup page of the docs says how to read the database while the server runs.
