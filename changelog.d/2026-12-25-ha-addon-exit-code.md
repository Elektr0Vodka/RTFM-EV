## Update 2026-12-25 (Home Assistant add-on stops cleanly)

Branch `fix/ha-addon-exit-code`. No migration.

### Home Assistant add-on

- Fixed the add-on showing as **error** in Home Assistant after a normal stop. The app shut down cleanly but ended with exit code 143; as an add-on it now ends with 0. Home Assistant also no longer logs that the add-on "did not handle SIGTERM".
- Other installs are unchanged: `docker stop` still gives 143.
