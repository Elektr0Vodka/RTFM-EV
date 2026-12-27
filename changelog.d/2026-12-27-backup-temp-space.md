## Update 2026-12-27 - Backup download when the temporary folder is small (#669)

Branch `fix/backup-temp-space`.

### Backup
- **Download backup** and **Download for original Remote Terminal** no longer need the system temporary folder to hold the database: when it is too small, the temporary copy goes next to the database and is removed afterwards. Leftovers from a crash are removed at startup.
- With no room in either place the app now says how much space is needed and how much is free. A full disk during a server-side or scheduled backup is named as the reason.
- A backup that fails or is cancelled no longer leaves an unfinished file in the backup folder, so it cannot count as the latest automatic backup or push a good older one out of rotation.
