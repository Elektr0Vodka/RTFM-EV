#!/usr/bin/env python3
"""Create a NEW scratch database filled with invented demo data, for screenshots.

Everything in it is made up: node names, keys (derived from fixed seeds),
positions (around a neutral spot near Lyon, France), channels and messages.
Nothing comes from a real mesh or a real database. Adverts and channel messages
are built as real MeshCore packets and fed through the app's own packet
pipeline (`app.packet_processor.process_raw_packet`), so contacts, paths, Mesh
Health data and the packet history look the way they do on a live install.
My Node history, repeater telemetry and fleet assets are written directly.

The target file must not exist yet; the script refuses to touch an existing
database. It never connects to a radio and never transmits.

Run from the repository root with the backend's Python environment:

  python scripts/demo/seed_demo_db.py --db /tmp/rtfm-demo.db

Then start a radio-less backend on that file, for example (port 1 on localhost
never answers, so the server neither auto-detects a serial radio nor connects):

  MESHCORE_DATABASE_PATH=/tmp/rtfm-demo.db MESHCORE_TCP_HOST=127.0.0.1 \\
  MESHCORE_TCP_PORT=1 uv run uvicorn app.main:app --port 8797

See docs/images/README.md for how the documentation screenshots are taken.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import hmac
import json
import math
import os
import random
import sys
import time
from pathlib import Path

CENTER = (45.764, 4.835)  # neutral demo area near Lyon, France
DAY = 86400

# (name, role, km north, km east). Roles: 1 companion, 2 repeater, 3 room server, 4 sensor.
NODES = [
    ("Ridge Repeater", 2, 6.0, -4.0),
    ("Riverside Rpt", 2, -2.5, 3.0),
    ("Old Mill Rpt", 2, 9.0, 8.0),
    ("Tower Hill Rpt", 2, -8.0, -7.5),
    ("Valley Rpt", 2, 1.0, 12.0),
    ("Lakeside Rpt", 2, -11.0, 5.0),
    ("Forest Edge Rpt", 2, 13.0, -10.0),
    ("Bridge Rpt", 2, 3.5, 1.0),
    ("Quarry Rpt", 2, -5.0, -14.0),
    ("Orchard Rpt", 2, 15.0, 3.0),
    ("Harbour Rpt", 2, -14.0, -2.0),
    ("Summit Rpt", 2, 7.5, 16.0),
    ("Town Hall Room", 3, 0.5, -0.5),
    ("Club Room", 3, -3.0, 7.0),
    ("Garden Sensor", 4, 2.0, -2.0),
    ("Weather Mast", 4, 10.0, -1.0),
    ("Greenhouse Sensor", 4, -6.0, 2.5),
    ("Alex", 1, 0.8, 0.3),
    ("Bea", 1, -1.2, 2.2),
    ("Chris", 1, 4.0, -1.5),
    ("Dana", 1, -4.5, -3.0),
    ("Eli", 1, 6.5, 4.0),
    ("Fenna", 1, -7.0, 6.0),
    ("Gus", 1, 8.0, -6.0),
    ("Hana", 1, 2.5, 9.0),
    ("Ivo", 1, -9.0, -6.0),
    ("Jules", 1, 11.0, 2.0),
    ("Kim", 1, -2.0, -9.0),
    ("Lou", 1, 5.0, 11.0),
    ("Mika", 1, -12.0, 1.0),
    ("Noor", 1, 12.5, -4.0),
    ("Otto", 1, -5.5, 10.0),
    ("Pia", 1, 3.0, -8.0),
    ("Quinn", 1, -10.0, -10.0),
    ("Rosa", 1, 9.5, 12.0),
    ("Sam", 1, -3.5, -5.5),
    ("Tess", 1, 0.0, 5.5),
    ("Uma", 1, 7.0, -11.0),
    ("Vik", 1, -8.5, 12.5),
    ("Wren", 1, 14.0, 9.0),
]

CHANNELS = ["#demo-chat", "#hiking", "#emergency-test"]

CONVERSATION = [
    ("#demo-chat", "Alex", "Morning all, anyone up for a range test today?"),
    ("#demo-chat", "Bea", "Count me in. I can take the hill road around 10."),
    ("#demo-chat", "Chris", "Riverside Rpt was quiet last night, is it back?"),
    ("#demo-chat", "Eli", "Yes, swapped the antenna yesterday. SNR looks a lot better."),
    ("#demo-chat", "Dana", "Hearing Old Mill Rpt at -6 dB from the station now"),
    ("#demo-chat", "Alex", "Nice. I'll post the trace results later"),
    ("#demo-chat", "Fenna", "Lakeside side is fine too, 3 hops to town"),
    ("#demo-chat", "Gus", "Anyone know who runs Summit Rpt? Want to ask about the region setting"),
    ("#demo-chat", "Hana", "That's the club, ask in Club Room"),
    ("#demo-chat", "Gus", "Thanks!"),
    ("#demo-chat", "Jules", "Battery on Orchard Rpt is getting low, I'll swap it on Sunday"),
    ("#demo-chat", "Bea", "Back from the hill. Reached 4 repeaters directly from the top"),
    ("#demo-chat", "Chris", "Great result, the new mast is paying off"),
    ("#demo-chat", "Kim", "Is the meetup still on Thursday?"),
    ("#demo-chat", "Alex", "Yes, 19:30 at the library. Bring your nodes"),
    ("#demo-chat", "Noor", "I'll bring a spare solar panel for the Weather Mast"),
    ("#hiking", "Lou", "Trail to the summit is open again"),
    ("#hiking", "Rosa", "Signal all the way up, even in the forest section"),
    ("#hiking", "Wren", "Took the north path, lost the mesh for 10 minutes near the quarry"),
    ("#hiking", "Lou", "Quarry Rpt should cover that once it's back up"),
    ("#hiking", "Otto", "Sunday morning walk, 9:00 at the car park?"),
    ("#hiking", "Rosa", "See you there"),
    ("Public", "Mika", "Hello mesh, new node here near the harbour"),
    ("Public", "Tess", "Welcome Mika! You should hear Harbour Rpt from there"),
    ("Public", "Mika", "I do, 2 hops to town. Thanks"),
    ("Public", "Sam", "Test from the south side"),
    ("Public", "Uma", "Loud and clear from the west"),
    ("Public", "Vik", "Anyone near the lake? Checking reach of my new antenna"),
    ("Public", "Fenna", "Got you direct, -8 dB"),
    ("#emergency-test", "Ivo", "Monthly test message, please ignore"),
    ("#emergency-test", "Quinn", "Test received, 3 hops"),
]

PUBLIC_CHANNEL_KEY = "8B3387E9C5CDEA6AC9E5EDBAA115CD72"

ROUTE_FLOOD = 0x01
PAYLOAD_ADVERT = 0x04
PAYLOAD_GRP_TXT = 0x05


def _key(index: int):
    from nacl.signing import SigningKey

    return SigningKey(hashlib.sha256(f"rtfm-ev-demo-node-{index}".encode()).digest())


def _position(north_km: float, east_km: float) -> tuple[float, float]:
    lat = CENTER[0] + north_km / 111.0
    lon = CENTER[1] + east_km / (111.0 * math.cos(math.radians(CENTER[0])))
    return round(lat, 5), round(lon, 5)


def _km(a: tuple[float, float], b: tuple[float, float]) -> float:
    dlat = (a[0] - b[0]) * 111.0
    dlon = (a[1] - b[1]) * 111.0 * math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot(dlat, dlon)


def _invented_rssi(km: float, rng: random.Random) -> float:
    """An invented received level at 869.6 MHz and 22 dBm: free-space loss plus
    14 dB and random shadowing. Only there to give the Reach forecast's
    calibration panel something to compare; it says nothing about real radio."""
    fspl = 20 * math.log10(max(km, 0.05)) + 20 * math.log10(869.6) + 32.44
    return 22 - fspl - 14 + rng.gauss(0, 6)


def _frame(payload_type: int, path: bytes, payload: bytes) -> bytes:
    header = ROUTE_FLOOD | (payload_type << 2)
    return bytes([header, len(path) & 0x3F]) + path + payload


def _advert_payload(key, timestamp: int, role: int, lat: float, lon: float, name: str) -> bytes:
    pub = bytes(key.verify_key)
    stamp = timestamp.to_bytes(4, "little")
    app_data = (
        bytes([0x80 | 0x10 | role])
        + int(lat * 1_000_000).to_bytes(4, "little", signed=True)
        + int(lon * 1_000_000).to_bytes(4, "little", signed=True)
        + name.encode()
    )
    signature = key.sign(pub + stamp + app_data).signature
    return pub + stamp + signature + app_data


def _group_text_payload(channel_key: bytes, timestamp: int, text: str) -> bytes:
    from Crypto.Cipher import AES

    plaintext = timestamp.to_bytes(4, "little") + b"\x00" + text.encode() + b"\x00"
    plaintext += bytes((16 - len(plaintext) % 16) % 16)
    ciphertext = AES.new(channel_key, AES.MODE_ECB).encrypt(plaintext)
    mac = hmac.new(channel_key + bytes(16), ciphertext, hashlib.sha256).digest()[:2]
    return hashlib.sha256(channel_key).digest()[:1] + mac + ciphertext


def _channel_key(name: str) -> bytes:
    if name == "Public":
        return bytes.fromhex(PUBLIC_CHANNEL_KEY)
    return hashlib.sha256(name.encode()).digest()[:16]


async def seed(now: int, rng: random.Random) -> dict:
    from app.database import db
    from app.packet_processor import process_raw_packet
    from app.repository import ChannelRepository

    await db.connect()
    stats = {"packets": 0}
    keys = [_key(i) for i in range(len(NODES))]
    positions = [_position(n, e) for _name, _role, n, e in NODES]
    repeaters = [i for i, node in enumerate(NODES) if node[1] == 2]

    def hop_path(src: int, hops: int) -> bytes:
        near = sorted(repeaters, key=lambda r: math.dist(positions[r], positions[src]))
        chosen = near[:hops]
        return bytes(bytes(keys[r].verify_key)[0] for r in chosen)

    async def feed(raw: bytes, ts: int, base_snr: float) -> None:
        snr = round(base_snr + rng.uniform(-2.0, 2.0), 1)
        rssi = int(-120 + snr * 2.5 + rng.uniform(-3, 3))
        await process_raw_packet(raw, timestamp=ts, snr=snr, rssi=rssi)
        stats["packets"] += 1

    await ChannelRepository.upsert(PUBLIC_CHANNEL_KEY, "Public", is_hashtag=False)
    for name in CHANNELS:
        await ChannelRepository.upsert(_channel_key(name).hex().upper(), name, is_hashtag=True)

    # Adverts: every node a few times a day over the last 7 days, different paths.
    for day in range(7, -1, -1):
        for i, (name, role, _n, _e) in enumerate(NODES):
            per_day = 3 if role == 2 else 1
            for _ in range(per_day):
                ts = now - day * DAY - rng.randint(0, DAY - 600)
                if ts > now - 120:
                    continue
                lat, lon = positions[i]
                distance = math.dist(positions[i], CENTER) * 111
                hops = 0 if distance < 4 else min(4, int(distance // 4))
                raw = _frame(
                    PAYLOAD_ADVERT,
                    hop_path(i, hops),
                    _advert_payload(keys[i], ts, role, lat, lon, name),
                )
                await feed(raw, ts, 9.0 - distance * 0.6)

    # Channel conversation over the last day, oldest first.
    names = {node[0]: i for i, node in enumerate(NODES)}
    start = now - len(CONVERSATION) * 1500
    for n, (channel, sender, text) in enumerate(CONVERSATION):
        ts = start + n * 1500 + rng.randint(0, 600)
        src = names[sender]
        distance = math.dist(positions[src], CENTER) * 111
        hops = 0 if distance < 3 else min(4, int(distance // 4) + 1)
        payload = _group_text_payload(_channel_key(channel), ts, f"{sender}: {text}")
        raw = _frame(PAYLOAD_GRP_TXT, hop_path(src, hops), payload)
        await feed(raw, ts, 8.0 - distance * 0.5)
        # A second copy through another relay, as a mesh would deliver it.
        if hops and rng.random() < 0.6:
            await feed(_frame(PAYLOAD_GRP_TXT, hop_path(src, hops + 1), payload), ts + 2, 2.0)

    async with db.tx() as conn:
        # Favorites and a bit of contact detail.
        for name in ("Ridge Repeater", "Town Hall Room", "Alex", "Bea", "Garden Sensor"):
            pub = bytes(keys[names[name]].verify_key).hex()
            await conn.execute("UPDATE contacts SET favorite = 1 WHERE public_key = ?", (pub,))
        await conn.execute(
            "UPDATE channels SET favorite = 1 WHERE name IN ('#demo-chat', 'Public')"
        )

        # Map start view on the demo area, and a few MeshDeck columns.
        await conn.execute(
            "UPDATE app_settings SET map_home_mode = 'home', map_home_lat = ?, "
            "map_home_lon = ?, map_home_zoom = 10.5 WHERE id = 1",
            CENTER,
        )
        deck = [
            {"id": "demo-chat", "kind": "channel", "key": _channel_key("#demo-chat").hex().upper()},
            {"id": "hiking", "kind": "channel", "key": _channel_key("#hiking").hex().upper()},
            {"id": "public", "kind": "channel", "key": PUBLIC_CHANNEL_KEY},
            {"id": "kw-rpt", "kind": "keyword", "keyword": "Rpt"},
        ]
        await conn.execute(
            "UPDATE app_settings SET meshdeck_columns = ? WHERE id = 1", (json.dumps(deck),)
        )

        # My Node history for the (absent) own radio: noise floor, battery, airtime.
        for t in range(now - 7 * DAY, now, 600):
            hour = (t // 3600) % 24
            noise = -118 + int(4 * math.sin(hour / 24 * 2 * math.pi)) + rng.randint(-2, 2)
            await conn.execute(
                "INSERT INTO noise_floor_samples (timestamp, noise_floor_dbm) VALUES (?, ?)",
                (t, noise),
            )
            battery = 4050 - int(((t - now) % DAY) / DAY * 150) + rng.randint(-10, 10)
            await conn.execute(
                "INSERT INTO battery_history (timestamp, battery_mv) VALUES (?, ?)",
                (t, battery),
            )
            elapsed = (t - (now - 7 * DAY)) // 600
            await conn.execute(
                "INSERT INTO airtime_history (timestamp, tx_air_secs, rx_air_secs) "
                "VALUES (?, ?, ?)",
                (t, 40 + elapsed * 2, 300 + elapsed * 25 + rng.randint(0, 5)),
            )

        # Repeater telemetry history for three repeaters.
        for name in ("Ridge Repeater", "Riverside Rpt", "Orchard Rpt"):
            pub = bytes(keys[names[name]].verify_key).hex()
            for step, t in enumerate(range(now - 7 * DAY, now, 8 * 3600)):
                low = name == "Orchard Rpt"
                data = {
                    "battery_volts": round((3.72 if low else 4.05) - step * 0.004, 3),
                    "noise_floor_dbm": -115 + rng.randint(-3, 3),
                    "last_rssi_dbm": -95 + rng.randint(-8, 8),
                    "last_snr_db": round(rng.uniform(-4, 9), 1),
                    "packets_received": 12000 + step * 900,
                    "packets_sent": 5200 + step * 400,
                    "airtime_seconds": 1500 + step * 60,
                    "rx_airtime_seconds": 21000 + step * 900,
                    "uptime_seconds": 400000 + step * 28800,
                    "tx_queue_len": 0,
                    "sent_flood": 4000 + step * 300,
                    "sent_direct": 1200 + step * 100,
                    "recv_flood": 9000 + step * 700,
                    "recv_direct": 3000 + step * 200,
                    "flood_dups": 2500 + step * 150,
                    "direct_dups": 40 + step,
                    "full_events": 0,
                    "recv_errors": 30 + step,
                }
                await conn.execute(
                    "INSERT INTO repeater_telemetry_history (public_key, timestamp, data) "
                    "VALUES (?, ?, ?)",
                    (pub, t, json.dumps(data)),
                )

        # Measured direct links for the Reach forecast's calibration panel.
        # Invented: on a live install the edge log only holds links into the
        # own radio; here two demo repeaters stand in for it. Ridge Repeater
        # gets every node within 12 km, Old Mill Rpt only two (too few to judge).
        packet_id = 10_000_000
        for site_name, limit in (("Ridge Repeater", None), ("Old Mill Rpt", 2)):
            site = names[site_name]
            site_pub = bytes(keys[site].verify_key).hex()
            peers = sorted(
                (i for i in range(len(NODES)) if i != site),
                key=lambda i: _km(positions[i], positions[site]),
            )
            peers = [i for i in peers if _km(positions[i], positions[site]) <= 12][:limit]
            for i in peers:
                pub = bytes(keys[i].verify_key).hex()
                level = _invented_rssi(_km(positions[i], positions[site]), rng)
                if level < -128:
                    continue  # not heard
                lo, hi = sorted((site_pub, pub))
                for _ in range(6):
                    packet_id += 1
                    rssi = int(level + rng.uniform(-2, 2))
                    snr = round(max(-15.0, min(12.0, (rssi + 118) / 2.5)), 2)
                    await conn.execute(
                        "INSERT INTO link_edge_events (raw_packet_id, ts, a_pubkey, b_pubkey, "
                        "hop_width, payload_type, route_type, confidence, snr, rssi) "
                        "VALUES (?, ?, ?, ?, 1, 'ADVERT', 'Flood', 'unique', ?, ?)",
                        (packet_id, now - rng.randint(60, 6 * DAY), lo, hi, snr, rssi),
                    )
                if NODES[i][1] == 2:
                    # The repeater's own neighbour list (SNR only, key prefix).
                    await conn.execute(
                        "INSERT INTO link_signal (observer_pubkey, subject_pubkey, source, snr, "
                        "rssi, secs_ago, observed_at) VALUES (?, ?, 'repeater_query', ?, NULL, "
                        "60, ?)",
                        (site_pub, pub[:8], round((level + 118) / 2.5, 2), now - 3600),
                    )

        # Wardrive receptions of Ridge Repeater's adverts around it (shown only
        # when the backend runs with MESHCORE_WARDRIVE=true).
        await conn.execute(
            "INSERT INTO wardrive_users (username, password_hash, visibility, created_at) "
            "VALUES ('demo-driver', 'x', 'own', ?)",
            (now,),
        )
        ridge = names["Ridge Repeater"]
        for n in range(80):
            north_km = rng.uniform(-8, 8)
            east_km = rng.uniform(-8, 8)
            lat = positions[ridge][0] + north_km / 111.0
            lon = positions[ridge][1] + east_km / (111.0 * math.cos(math.radians(lat)))
            level = _invented_rssi(math.hypot(north_km, east_km), rng)
            if level < -128:
                continue
            ts = now - DAY - n * 300
            lat, lon = round(lat, 5), round(lon, 5)
            raw = _frame(
                PAYLOAD_ADVERT,
                b"",
                _advert_payload(keys[ridge], ts, 2, *positions[ridge], "Ridge Repeater"),
            )
            stamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ts))
            await conn.execute(
                "INSERT INTO wardrive_obs (user_id, radio_key, rx_at, rx_ts, hash, raw, len, "
                "packet_type, route, payload_len, path, rssi, snr, lat, lon, accuracy, src, "
                "uploaded_at) VALUES (1, ?, ?, ?, ?, ?, ?, 4, 'F', ?, '[]', ?, ?, ?, ?, 8, "
                "'demo', ?)",
                (
                    "dd" * 32,
                    stamp,
                    ts,
                    hashlib.sha256(raw).hexdigest()[:16],
                    raw.hex(),
                    len(raw),
                    len(raw) - 2,
                    round(level),
                    round((level + 118) / 2.5, 1),
                    lat,
                    lon,
                    now,
                ),
            )

        # Fleet register: a few invented assets, some linked to demo nodes.
        assets = [
            ("Ridge Repeater", "RPT-001", "Heltec V3", "repeater", "Ridge mast", "deployed"),
            ("Riverside Rpt", "RPT-002", "RAK4631", "repeater", "Riverside", "deployed"),
            ("Orchard Rpt", "RPT-003", "RAK4631", "repeater", "Orchard", "maintenance"),
            ("Town Hall Room", "ROOM-01", "Heltec V3", "room_server", "Town hall", "deployed"),
            (None, "SPARE-01", "T-Beam", "companion", "Club store", "in_stock"),
            (None, "SPARE-02", "Heltec V3", "repeater", "Club store", "in_stock"),
        ]
        for node, serial, model, role, site, status in assets:
            pub = bytes(keys[names[node]].verify_key).hex() if node else None
            await conn.execute(
                "INSERT INTO fleet_assets (public_key, label, org_serial, model, role, "
                "site_name, status, assigned_to, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (pub, node or serial, serial, model, role, site, status, "Demo club", now, now),
            )

    await db.disconnect()
    return stats


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--db", required=True, help="path of the NEW scratch database")
    parser.add_argument("--seed", type=int, default=7, help="random seed (default 7)")
    args = parser.parse_args()

    target = Path(args.db).resolve()
    if target.exists():
        sys.exit(f"error: {target} exists; this script only creates a new scratch database")
    if target.name == "meshcore.db":
        sys.exit("error: use another file name than meshcore.db for a scratch database")

    # Point the app at the scratch file before any app module is imported.
    os.environ["MESHCORE_DATABASE_PATH"] = str(target)
    repo_root = Path(__file__).resolve().parents[2]
    sys.path.insert(0, str(repo_root))

    stats = asyncio.run(seed(int(time.time()), random.Random(args.seed)))
    print(f"Seeded {target}: {stats['packets']} packets, {len(NODES)} nodes")


if __name__ == "__main__":
    main()
