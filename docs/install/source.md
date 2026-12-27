# Install from source

Run RTFM-EV directly with Python on Linux, macOS, Windows or WSL2. This is the most reliable way to use a radio on a USB cable: intermittent serial problems have been seen in Docker containers on Linux and macOS.

For Docker see [Docker](docker.md). For Home Assistant see [Home Assistant add-on](home-assistant-addon.md).

## What you need

- A MeshCore companion radio on USB serial, TCP (WiFi) or Bluetooth LE.
- Python 3.11 or newer.
- [uv](https://astral.sh/uv), the Python package manager: `curl -LsSf https://astral.sh/uv/install.sh | sh`
- Node.js and npm, to build the web interface. CI and the Docker image use Node 24. The service installer checks for Node 20 or newer and npm 9 or newer.
- git.

## Install and start

```bash
git clone https://github.com/Elektr0Vodka/RTFM-EV.git
cd RTFM-EV

uv sync
cd frontend && npm install && npm run build && cd ..

uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Open http://localhost:8000 (or the address of the machine it runs on, port 8000). The interactive API docs are at http://localhost:8000/docs.

## Choose the radio connection

Set one transport with environment variables. With none set, the server looks for a serial radio by itself. With more than one set, it refuses to start. All variables are listed in [Configuration](../configuration.md).

```bash
# Serial with an explicit port (leave it out to auto-detect)
MESHCORE_SERIAL_PORT=/dev/ttyUSB0 uv run uvicorn app.main:app --host 0.0.0.0 --port 8000

# TCP (a WiFi companion)
MESHCORE_TCP_HOST=192.168.1.100 MESHCORE_TCP_PORT=5000 uv run uvicorn app.main:app --host 0.0.0.0 --port 8000

# Bluetooth LE (the PIN is required)
MESHCORE_BLE_ADDRESS=AA:BB:CC:DD:EE:FF MESHCORE_BLE_PIN=123456 uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

On Windows (PowerShell), set the variable as a separate statement:

```powershell
$env:MESHCORE_SERIAL_PORT="COM8"
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

> [!WARNING]
> **Windows and MQTT.** Python's default Windows event loop does not work with the MQTT libraries. If you use any MQTT integration (including Home Assistant), add `--loop asyncio:SelectorEventLoop` to the uvicorn command. Without it the app starts, but MQTT connections fail and the interface shows a message saying so.
>
> ```powershell
> uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --loop asyncio:SelectorEventLoop
> ```

`app.main:app` runs one radio. To run several radios at once, start `app.asgi:app` instead; see [Multiple radios](../multiple-radios.md).

## Find your serial port

```bash
# Linux
ls /dev/ttyUSB* /dev/ttyACM*

# macOS
ls /dev/cu.usbserial-* /dev/cu.usbmodem*
```

```powershell
# Windows (PowerShell)
Get-CimInstance Win32_SerialPort | Select-Object DeviceID, Caption
```

On WSL2, share the USB device from Windows first. In an elevated PowerShell window (not in WSL):

```powershell
winget install usbipd
# open a new console, then find the device's bus id
usbipd list
# make it shareable (use your own bus id)
usbipd bind --busid 3-8
# attach it to WSL; repeat this each time you plug the device in
usbipd attach --wsl --busid 3-8
```

The radio then shows up in WSL as `/dev/ttyUSB0` or `/dev/ttyACM0`.

## Run as a systemd service (Linux)

The installer sets RTFM-EV up as a `systemd` service named `remoteterm` that starts on boot and restarts after a crash. Run it from the repository folder:

```bash
bash scripts/setup/install_service.sh
```

It asks for:

- the transport (serial auto-detect, serial with a port, TCP or BLE);
- how to get the web interface: build it with npm (default), or download a prebuilt one (see the note below);
- optional HTTP Basic auth (see [Security](../security.md)).

It then runs `uv sync`, builds or fetches the web interface, adds your user to the `dialout` group for serial access when needed, writes the unit file, and starts the service as your own user from the folder you cloned. At the end it prints a short reference card.

Run it again later to change the transport or the login; it stops the service, rewrites the unit file and starts it again.

Day-to-day commands:

```bash
sudo systemctl start|stop|restart|status remoteterm
sudo journalctl -u remoteterm -f   # live log
```

The service runs on port 8000 over plain HTTP. For HTTPS see [Security](../security.md#https).

> [!NOTE]
> `scripts/setup/fetch_prebuilt_frontend.py` (and the installer's "prebuilt" option) downloads a ready-made web interface from the latest GitHub release of this repository. The fork has not published such a release yet, so build the web interface with npm.

## Upgrade

```bash
# If it runs as a service, stop it first
sudo systemctl stop remoteterm

cd RTFM-EV
git pull
uv sync
cd frontend && npm install && npm run build && cd ..

sudo systemctl start remoteterm   # or start uvicorn again by hand
```

> [!IMPORTANT]
> `git pull` alone is not enough. The browser loads the built web interface from `frontend/dist`, which only `npm run build` updates, and `uv sync` installs changed Python dependencies.

Database migrations run by themselves when the server starts. Make a backup first if you want a way back; see [Backup, restore and upgrades](../backup-and-upgrade.md).

## Next steps

- [First steps in the app](../README.md#first-steps)
- [Configuration](../configuration.md)
- [Security](../security.md)
