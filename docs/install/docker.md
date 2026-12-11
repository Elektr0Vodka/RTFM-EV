# Install with Docker

RTFM-EV is published as a container image, `ghcr.io/elektr0vodka/rtfm-ev`, for amd64 and arm64. The `latest` tag is rebuilt on every change to `main`.

> [!WARNING]
> Docker has had intermittent problems with serial event subscriptions, and rootless Docker has failed on serial device mappings even with a correct compose file. For a radio on a USB cable, [running from source](source.md) is more reliable. Bluetooth from Docker needs extra host changes; for BLE, the source install is simpler.

## What you need

- Docker with the Compose plugin. For serial passthrough, use rootful Docker.
- A MeshCore companion radio on USB serial or TCP.

## Create a compose file

Clone the repository (or copy `docker-compose.example.yml` from it), then make your own `docker-compose.yml`. That file is ignored by git, so a `git pull` never overwrites it. Two ways:

```bash
git clone https://github.com/Elektr0Vodka/RTFM-EV.git
cd RTFM-EV

# Either copy the example and edit the device and environment by hand
cp docker-compose.example.yml docker-compose.yml

# Or generate one with questions
bash scripts/setup/install_docker.sh
```

The generator asks for:

- the image: the published image (default) or a local build of your checkout;
- the transport: serial (it lists the devices under `/dev/serial/by-id`), TCP or BLE;
- optional HTTP Basic auth;
- a self-signed TLS certificate. This is **on by default**, so the app is then served over HTTPS (`https://<host>:8000`). Decline it if you want plain HTTP or terminate TLS elsewhere. The certificate is written to `.docker-certs/`.

It can collect BLE settings, but BLE from Docker still needs manual compose changes (Bluetooth passthrough, possibly privileged mode or host networking).

In the example file, map your radio by its stable path and keep the container path `/dev/meshcore-radio`:

```yaml
    devices:
      - /dev/serial/by-id/your-meshcore-radio:/dev/meshcore-radio
    environment:
      MESHCORE_SERIAL_PORT: /dev/meshcore-radio
```

If the `by-id` path contains `:` characters, Compose cannot use it; use a path without colons, such as `/dev/ttyUSB0`. Every other setting is an environment variable; see [Configuration](../configuration.md).

## Start, update, stop

```bash
sudo docker compose up        # add -d to run in the background once it works
sudo docker compose logs -f   # follow the log

# Update to the newest image
sudo docker compose pull
sudo docker compose up -d

# Stop
sudo docker compose down
```

Open http://localhost:8000 (or `https://` when you kept the generated certificate).

The database lives in `./data/` on the host (bind-mounted to `/app/data`), the same place a source install uses. Database migrations run by themselves when the container starts. See [Backup, restore and upgrades](../backup-and-upgrade.md).

## Notes

- **Build it yourself:** replace `image: ghcr.io/elektr0vodka/rtfm-ev:latest` with `build: .` and run `sudo docker compose up -d --build`. `pull` only fetches published images. A local build matches your machine: on Apple Silicon or a Raspberry Pi it produces an arm64 image.
- **File ownership:** the container runs as root for serial access. On Linux, switching between a source install and Docker can leave `./data` owned by root. The optional `user: "${UID:-1000}:${GID:-1000}"` line in the compose file keeps it owned by your user, but may need extra group setup (for example `dialout`) for the serial device.
- **Extra ports:** some features listen on their own port and need it published next to `8000`: the [SNMP agent](../integrations/snmp-agent.md) (UDP 161), the [TAK Stream](../integrations/tak.md#feed-atak-or-wintak-from-rtfm-ev) (TCP 8088) and the [companion bridge](../integrations/companion-bridge.md) (TCP 5000).
- **HTTPS by hand:** see [Security](../security.md#https).
- **Several radios:** see [Multiple radios](../multiple-radios.md).
