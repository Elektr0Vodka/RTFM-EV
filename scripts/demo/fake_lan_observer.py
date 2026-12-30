#!/usr/bin/env python3
"""Publish invented LAN observers to a broker, to try the LAN pages and Viewpoints.

    python scripts/demo/fake_lan_observer.py 127.0.0.1 --port 21883

Development only: give it a scratch broker. Two listed-looking nodes report status,
settings and filter statistics, a third only shows up as "also on your broker", and a few broken
messages show the counters. Each round has packets too: one that both observers heard,
one that the shed sent itself, and in the first round one with a wrong hash. The hash
comes from RTFM-EV's own code. Six invented relays advertise themselves over each other,
and the attic sends its neighbour table, for the map, list and links of a viewpoint.
Keys, names, places and packets are invented.

`--also-own HEX` adds a packet you put into the scratch database yourself, to see
"Also my radio".
"""

import argparse
import json
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import paho.mqtt.client as mqtt
from nacl.signing import SigningKey

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from app.path_utils import calculate_packet_hash  # noqa: E402

ATTIC = "a1" * 32
SHED = "b2" * 32
UNLISTED = "c3" * 32


def now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.000000")


def status(key: str, name: str, step: int, **stats: int) -> dict:
    return {
        "status": "online",
        "timestamp": now(),
        "origin": name,
        "origin_id": key.upper(),
        "model": "Demo Board",
        "firmware_version": "v1.19.0-demo",
        "radio": "869.617981,62.5,8,8",
        "role": "repeater",
        "stats": {
            "battery_mv": 4120 - step % 40,
            "uptime_secs": 86400 + step * 5,
            "noise_floor": -108 + step % 6,
            "tx_air_secs": 640 + step,
            "rx_air_secs": 5200 + step * 2,
            "packets_sent": 910 + step,
            "packets_received": 15230 + step * 3,
            "mqtt_slots_up": 2,
            "mqtt_slots_total": 3,
            **stats,
        },
    }


def config(key: str, name: str) -> dict:
    return {
        "timestamp": now(),
        "origin": name,
        "origin_id": key.upper(),
        "node_name": name,
        "radio": {"freq": 869.618, "bw": 62.5, "sf": 8, "cr": 8, "tx_power": 22},
        "repeat": {"disable_fwd": 0, "flood_max": 64},
        "mqtt": {
            "status": 1,
            "packets": 1,
            "raw": 0,
            "tx": 2,
            "rx": 1,
            "iata": "TST",
            "slot_presets": ["none", "none", "none", "custom", "none", "none"],
            "slot_filters": [65535, 65535, 65535, 16, 65535, 65535],
        },
    }


def packet(key: str, name: str, frame: bytes, direction: str = "rx", **changes: str) -> dict:
    signal = {"SNR": "6.25", "RSSI": "-97", "score": "840"} if direction == "rx" else {}
    return {
        "origin": name,
        "origin_id": key.upper(),
        "timestamp": now(),
        "type": "PACKET",
        "direction": direction,
        "len": str(len(frame)),
        "raw": frame.hex().upper(),
        "hash": calculate_packet_hash(frame),
        **signal,
        **changes,
    }


def flood_ack(path: str, step: int) -> bytes:
    """A flood acknowledgement: header, path length, path, four bytes of its own."""
    hops = bytes.fromhex(path)
    return bytes([0x0D, len(hops)]) + hops + (0xC0DE0000 + step).to_bytes(4, "big")


RELAYS = [SigningKey(bytes([n]) * 32) for n in range(1, 7)]


def relay_key(n: int) -> bytes:
    return bytes(RELAYS[n].verify_key)


def advert(n: int, path: tuple[int, ...] = ()) -> bytes:
    """A signed flood advert of an invented relay, as heard over the relays in path."""
    lat, lon = 52.0 + 0.05 * n, 5.0 + 0.09 * (n * 2 % 5)
    data = bytes([0x92])  # repeater, with a position and a name
    data += b"".join(int(v * 1e6).to_bytes(4, "little", signed=True) for v in (lat, lon))
    data += f"Demo Relay {n + 1}".encode()
    key, stamp = relay_key(n), int(time.time()).to_bytes(4, "little")
    payload = key + stamp + RELAYS[n].sign(key + stamp + data).signature + data
    hops = b"".join(relay_key(hop)[:2] for hop in path)
    return bytes([0x11, 0x40 | len(path)]) + hops + payload


def neighbours(key: str, name: str) -> dict:
    rows = [
        {
            "pubkey": relay_key(n).hex().upper(),
            "snr": 9.5 - 4 * n,
            "heard_secs_ago": 60 * (n + 1),
            "scopes": "*",
            "status": "responded",
        }
        for n in range(3)
    ]
    return {
        "timestamp": now(),
        "origin": name,
        "origin_id": key.upper(),
        "total_neighbors": len(rows),
        "neighbors": rows,
    }


def filter_stats(key: str, name: str, step: int, *, newest_rules: bool) -> dict:
    """What a packet filter dropped; older firmware does not have the two newest rules."""
    message = {
        "timestamp": now(),
        "origin": name,
        "origin_id": key.upper(),
        "uptime_secs": 86400 + step * 5,
        "boot_id": 4711,
        "enabled": True,
        "dryrun": False,
        "totals": {
            "hops": 30 + step // 4,
            "rate": 1200 + step * 3,
            "channel": 12,
            "hash": 7,
            "malformed": 2,
            "advert": 40 + step,
            "path": 412 + step,
            "sender": 0,
            "text": 0,
            "age": 4,
            "allow": 9,
        },
        "air_ms": 7_260_000 + step * 900,
    }
    if newest_rules:
        message["totals"] |= {
            "forged": 1017 + step * 2,
            "forged_dm": 230 + step,
            "air_gate": 11 + step // 3,
        }
        message["forged"] = {"listed": 52, "run": 3, "dm": True}
        message["air_gate"] = {"enabled": True, "limit": 10.5, "over": step % 2}
    return message


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("host")
    parser.add_argument("--port", type=int, default=1883)
    parser.add_argument("--username")
    parser.add_argument("--password")
    parser.add_argument("--every", type=float, default=10, help="seconds between rounds")
    parser.add_argument("--rounds", type=int, default=0, help="0 = until stopped")
    parser.add_argument("--also-own", type=bytes.fromhex, metavar="HEX", help="one more packet")
    args = parser.parse_args()

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    if args.username:
        client.username_pw_set(args.username, args.password)
    client.connect(args.host, args.port)
    client.loop_start()

    def send(key: str, kind: str, message: dict | str) -> None:
        payload = message if isinstance(message, str) else json.dumps(message)
        client.publish(f"meshcore/TST/{key.upper()}/{kind}", payload, qos=1).wait_for_publish(10)

    step = 0
    while not args.rounds or step < args.rounds:
        send(ATTIC, "status", status(ATTIC, "Attic Observer", step))
        send(ATTIC, "config", config(ATTIC, "Attic Observer"))
        send(SHED, "status", status(SHED, "Shed <b>Observer</b>", step, battery_mv=0))
        for key, name in ((ATTIC, "Attic Observer"), (SHED, "Shed <b>Observer</b>")):
            send(key, "filter", filter_stats(key, name, step, newest_rules=key == ATTIC))
        send(UNLISTED, "status", status(UNLISTED, "Not On The List", step))
        shared = flood_ack("11", step * 2)
        send(ATTIC, "packets", packet(ATTIC, "Attic Observer", shared))
        send(SHED, "packets", packet(SHED, "Shed <b>Observer</b>", flood_ack("1122", step * 2)))
        sent = packet(SHED, "Shed <b>Observer</b>", flood_ack("33b2", step * 2 + 1), "tx")
        send(SHED, "packets", sent)
        n = step % len(RELAYS)
        over = tuple((n + 1 + hop) % len(RELAYS) for hop in range(step % 3))
        send(ATTIC, "packets", packet(ATTIC, "Attic Observer", advert(n, over)))
        if n % 2:
            send(SHED, "packets", packet(SHED, "Shed <b>Observer</b>", advert(n)))
        if step == 0:
            send(ATTIC, "neighbors", neighbours(ATTIC, "Attic Observer"))
            if args.also_own:
                send(ATTIC, "packets", packet(ATTIC, "Attic Observer", args.also_own))
            send(ATTIC, "packets", packet(ATTIC, "Attic Observer", shared, hash="0" * 16))
            send(SHED, "status", "{not json")
            send(SHED, "status", status(ATTIC, "Someone Else", step))
            send(SHED, "config", "x" * 20000)
        step += 1
        print(f"round {step} sent", flush=True)
        if not args.rounds or step < args.rounds:
            time.sleep(args.every)
    client.loop_stop()
    client.disconnect()


if __name__ == "__main__":
    main()
