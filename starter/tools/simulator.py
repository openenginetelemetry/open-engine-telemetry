"""Turn this computer into an engine logger with made-up readings, for testing a phone app or a gauge over Bluetooth.

    python simulator.py                          opens a page with a slider for each sensor
    python simulator.py --replay drive.oet       sends a saved log, over and over
    python simulator.py --lan                    lets a phone on the same Wi-Fi open the page too
    python simulator.py --load-board             makes an ESP32 on USB the Bluetooth part, once
    python simulator.py --board --pin 123456     sends through that ESP32, and asks for a PIN

Ctrl+C stops it. Runs on a Mac or Windows, and from WSL. With an ESP32 it runs on Linux too. The first run puts what it needs in a folder beside this file.
Needs Python 3.9 or later. Everything it sends is marked as simulated.
"""
import argparse
import asyncio
import contextlib
import json
import math
import os
import platform
import random
import re
import secrets
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from bisect import bisect_right
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from socketserver import TCPServer

import logger
from logger import CONTROL, DESCRIBE, LIVE, ORANGE, SERVICE, TYPES, WSL, Stop, clean

HERE = Path(__file__).resolve().parent
NAME = "OET Sim"  # A Mac leaves out a name much longer than this, because the service's id takes most of the room.
FAST, SLOW = 100, 1000  # ms between samples. --rate changes the first
BOARD_RATE = 25  # samples a second through an ESP32
SMALLEST = 20  # bytes a notification can carry on any link. Every stream here fits it.
MOST = 200  # sensors
AWAY, STARTING = 10, 3  # seconds without Bluetooth
REGISTRY = 4
LIST = 2  # the command that asks for stored drives

# Every standard channel: what to call it, its unit, a gauge's ends, decimals, ms between samples,
# then its reading with the engine off, idling, cruising and at full throttle. None is no reading.
STANDARD = {
    "engine.rpm": ("Engine speed", "rpm", 0, 6000, 0, FAST, 0, 820, 2200, 5600),
    "engine.timing_advance": ("Timing advance", "deg", -10, 50, 1, FAST, 0, 12, 38, 34),
    "engine.coolant_temp": ("Coolant temperature", "degC", 0, 130, 1, SLOW, 88, 88, 86, 91),
    "engine.coolant_pressure": ("Coolant pressure", "kPa", 0, 200, 1, SLOW, 90, 95, 95, 104),
    "engine.head_temp": ("Cylinder head temperature", "degC", 0, 250, 1, SLOW, 140, 150, 165, 190),
    "engine.oil_temp": ("Oil temperature", "degC", 0, 160, 1, SLOW, 92, 92, 95, 103),
    "engine.oil_pressure": ("Oil pressure", "kPa", 0, 700, 0, FAST, 0, 170, 310, 420),
    "engine.hours": ("Engine hours", "h", 0, 5000, 2, SLOW, 1240.5, 1240.5, 1240.5, 1240.5),
    "intake.map": ("Manifold pressure", "kPa", 0, 105, 1, FAST, 101.3, 38, 55, 98),
    "intake.vacuum": ("Manifold vacuum", "kPa", 0, 85, 1, FAST, 0, 63.3, 46.3, 3.3),
    "intake.air_temp": ("Intake air temperature", "degC", -20, 80, 1, SLOW, 34, 34, 28, 26),
    "intake.air_flow": ("Air flow", "g/s", 0, 300, 1, FAST, 0, 6.2, 28, 215),
    "intake.throttle": ("Throttle position", "%", 0, 100, 1, FAST, 0, 0, 14, 100),
    "ambient.pressure": ("Barometric pressure", "kPa", 60, 110, 1, SLOW, 101.3, 101.3, 101.3, 101.3),
    "ambient.temp": ("Ambient temperature", "degC", -30, 50, 1, SLOW, 22, 22, 22, 22),
    "ambient.humidity": ("Relative humidity", "%", 0, 100, 0, SLOW, 45, 45, 45, 45),
    "mixture.lambda": ("Lambda", "lambda", 0.7, 1.3, 3, FAST, None, 0.95, 1.02, 0.86),
    "mixture.o2_voltage": ("Narrowband O2 voltage", "V", 0, 1, 3, FAST, None, 0.72, 0.35, 0.86),
    "mixture.sensor_ok": ("O2 sensor ready", "bool", 0, 1, 0, SLOW, 0, 1, 1, 1),
    "mixture.sensor_supply": ("Wideband supply voltage", "V", 8, 16, 2, SLOW, 12.3, 13.6, 13.9, 13.8),
    "exhaust.temp": ("Exhaust gas temperature", "degC", 0, 1000, 0, FAST, 60, 420, 640, 810),
    "fuel.pressure": ("Fuel pressure", "kPa", 0, 70, 1, FAST, 0, 43, 41, 36),
    "fuel.temp": ("Fuel temperature", "degC", 0, 80, 1, SLOW, 36, 36, 33, 32),
    "fuel.flow": ("Fuel flow", "L/h", 0, 120, 1, FAST, 0, 2.6, 9.5, 92),
    "fuel.used": ("Fuel used", "L", 0, 80, 3, SLOW, 0, 0, 0, 0),
    "fuel.level": ("Fuel tank level", "%", 0, 100, 0, SLOW, 62, 62, 62, 62),
    "fuel.ethanol": ("Ethanol content", "%", 0, 100, 0, SLOW, 10, 10, 10, 10),
    "carburetor.bowl_level": ("Float bowl fuel level", "mm", -10, 10, 1, FAST, 0, 0, -0.4, -2.1),
    "carburetor.secondary_throttle": ("Secondary throttle position", "%", 0, 100, 1, FAST, 0, 0, 0, 100),
    "carburetor.choke": ("Choke position", "%", 0, 100, 0, SLOW, 0, 0, 0, 0),
    "carburetor.venturi_vacuum": ("Venturi vacuum", "kPa", 0, 10, 2, FAST, 0, 0.2, 1.1, 6.4),
    "electrical.battery": ("Battery voltage", "V", 8, 16, 2, SLOW, 12.5, 13.8, 14.1, 14.0),
    "vehicle.speed": ("Speed", "km/h", 0, 200, 1, FAST, 0, 0, 72, 148),
    "vehicle.gear": ("Gear", "count", -1, 6, 0, FAST, 0, 0, 3, 3),
    "vehicle.transmission_temp": ("Transmission temperature", "degC", 0, 150, 1, SLOW, 80, 80, 82, 88),
    "vehicle.transmission_pressure": ("Transmission pressure", "kPa", 0, 2000, 0, FAST, 0, 410, 620, 1250),
    "vehicle.accel_forward": ("Forward acceleration", "g", -1.5, 1.5, 3, FAST, 0, 0, 0, 0.42),
    "vehicle.accel_right": ("Sideways acceleration", "g", -1.5, 1.5, 3, FAST, 0, 0, 0.03, 0),
    "vehicle.yaw_rate": ("Turn rate", "deg/s", -60, 60, 1, FAST, 0, 0, 0.8, 0),
    "position.latitude": ("Latitude", "deg", -90, 90, 6, SLOW, 40.6892, 40.6892, 40.6892, 40.6892),
    "position.longitude": ("Longitude", "deg", -180, 180, 6, SLOW, -74.0445, -74.0445, -74.0445, -74.0445),
    "position.altitude": ("Altitude", "m", -100, 3000, 1, SLOW, 12, 12, 12, 12),
    "input.voltage": ("Analog input", "V", 0, 5, 3, FAST, 0.5, 1.2, 2.5, 4.1),
    "input.temp": ("Temperature input", "degC", 0, 150, 1, SLOW, 40, 54, 54, 58),
    "input.switch": ("Switch input", "bool", 0, 1, 0, FAST, 0, 0, 0, 1),
    "input.frequency": ("Pulse input", "Hz", 0, 500, 1, FAST, 0, 54.7, 146.7, 373.3),
}
CLIMBS = {"engine.rpm", "vehicle.speed", "intake.air_flow", "fuel.flow", "exhaust.temp", "input.frequency", "engine.oil_pressure"}  # with the engine's speed, not at once
FLAT = {"bool", "count"}  # whole steps
STEADY = {"engine.hours", "fuel.used", "fuel.level", "fuel.ethanol", "ambient.pressure", "ambient.temp", "ambient.humidity", "position.latitude", "position.longitude", "position.altitude", "carburetor.choke"}
START = ["engine.rpm", "mixture.lambda", "intake.map", "intake.throttle", "engine.coolant_temp", "engine.oil_pressure", "electrical.battery"]
ENGINES = ["loop", "off", "idle", "cruise", "full", "sweep"]
SWEEP = 20  # seconds from the lowest reading to the highest and back
OWN_ID = re.compile(r"([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*/[a-z0-9_.]+")

# The loop, as (seconds, from idle to cruise, throttle open, engine speed's climb): idle, pull away, cruise, a pull, slow down.
LOOP = [(0, 0, 0, 0), (12, 0, 0, 0), (17, 1, 0, 0), (32, 1, 0, 0), (32.4, 1, 1, 0), (40, 1, 1, 1), (40.5, 1, 0, 0.95), (45, 1, 0, 0), (52, 1, 0, 0), (58, 0, 0, 0), (62, 0, 0, 0)]


# ---- What is made up


def mix(a, b, x):
    return a + (b - a) * x


def engine_at(seconds):
    """Where the loop is: how much of cruising, of full throttle, and of the engine speed's climb."""
    seconds %= LOOP[-1][0]
    i = sum(p[0] <= seconds for p in LOOP)
    a, b = LOOP[i - 1], LOOP[i]
    return tuple(mix(a[k], b[k], (seconds - a[0]) / (b[0] - a[0])) for k in (1, 2, 3))


def kind_of(channel):
    """The standard channel an id belongs to: exhaust.temp.2 is a second exhaust.temp. None for a maker's own."""
    base = re.sub(r"\.([2-9]|[1-9]\d+)$", "", channel)
    return base if base in STANDARD else None


def decimals_for(low, high):
    """Enough for a thousand steps or more, and no more than two bytes hold."""
    size = max(abs(low), abs(high), 1e-6)
    return min(9, max(0, 3 - math.floor(math.log10(size))))


class Sensor:
    """One sensor, and what its reading does."""

    def __init__(self, id, name, unit, low, high, decimals, every, held=None, plugged=True, recorded=None):
        self.id, self.name, self.unit, self.low, self.high, self.decimals, self.every = id, name, unit, low, high, decimals, every
        self.held, self.plugged, self.recorded = held, plugged, recorded
        self.type = "i32" if max(abs(low), abs(high)) * 10**decimals > 32000 else "i16"
        self.phase = random.random() * 60

    @classmethod
    def standard(cls, id, **rest):
        name, unit, low, high, decimals, every = STANDARD[kind_of(id)][:6]
        return cls(id, f"{name} {id.rsplit('.', 1)[1]}" if id not in STANDARD else name, unit, low, high, decimals, every, **rest)

    @classmethod
    def wanted(cls, item):
        """From the page or a saved setup. Raises ValueError, in words for the person, when it can't be made."""
        id = str(item.get("id", "")).strip().lower()
        held = item.get("held")
        rest = {"held": None if held is None else finite(held), "plugged": item.get("plugged", True) is not False}
        if kind_of(id):
            return cls.standard(id, **rest)
        if not OWN_ID.fullmatch(id) or len(id) > 80:
            raise ValueError("Name your own sensor under a web domain, such as example.com/knock_level.")
        low, high = finite(item.get("low", 0)), finite(item.get("high", 100))
        if low >= high or max(abs(low), abs(high)) > 1e9:
            raise ValueError("The highest reading has to be above the lowest, and neither beyond a billion.")
        unit = clean(item.get("unit") or "").strip()
        if not unit:
            raise ValueError("Give it a unit, such as V or kPa.")
        every = int(finite(item.get("every", FAST)))
        if not 20 <= every <= 10000:
            raise ValueError("The time between samples has to be from 20 to 10,000 ms.")
        name = clean(item.get("name") or "").strip() or id.split("/")[1].replace("_", " ").capitalize()
        return cls(id, name, unit, low, high, decimals_for(low, high), every, **rest)

    def saved(self):
        own = {} if kind_of(self.id) else {"name": self.name, "unit": self.unit, "low": self.low, "high": self.high, "every": self.every}
        return {"id": self.id, **own, "held": self.held, "plugged": self.plugged}

    def reading(self, seconds, engine, run_seconds):
        """Its reading now, or None for no reading."""
        if not self.plugged:
            return None
        if self.held is not None:
            return self.held
        if self.recorded is not None:
            return self.recorded.at(seconds)
        kind = kind_of(self.id)
        t = seconds + self.phase
        if engine == "sweep" or not kind:  # Nobody knows what a maker's own does, so it always goes from end to end.
            value = mix(self.low, self.high, 0.5 - 0.5 * math.cos((seconds if engine == "sweep" else t) * math.tau / SWEEP))
            return round(value) if self.unit in FLAT else value
        off, idle, cruise, full = STANDARD[kind][6:]
        if engine == "off":
            value = off
        else:
            cruising, throttle, climb = {"loop": engine_at(seconds), "idle": (0, 0, 0), "cruise": (1, 0, 0), "full": (1, 1, 1)}[engine]
            opening = climb if kind in CLIMBS else throttle
            value = mix(mix(idle, cruise, cruising), full, opening)
            if self.unit in FLAT:
                return round(value)
            if kind == "engine.hours":
                value += run_seconds / 3600
            elif kind == "fuel.used":
                value += run_seconds * 9.5 / 3600
            elif kind not in STEADY:
                wobble = 0.004 if throttle else 0.008
                value += (self.high - self.low) * wobble * (math.sin(t * 5.1) + math.sin(t * 2.3 + 1)) / 2
                value = max(value, 0) if self.low >= 0 else value
        return value

    def raw(self, value):
        """What goes in the frame. Beyond what fits, the nearest that does."""
        code, missing = TYPES[self.type]
        most = -missing - 1
        return missing if value is None else max(-most, min(most, round(value * 10**self.decimals)))

    def channel(self):
        packing = {"type": self.type, **({"scale": float(f"1e-{self.decimals}")} if self.decimals else {})}
        return {"id": self.id, "unit": self.unit, "name": self.name, "min": self.low, "max": self.high, **packing}


def finite(value):
    try:
        value = float(value)
    except (TypeError, ValueError):
        raise ValueError("That isn't a number.")
    if not math.isfinite(value):
        raise ValueError("That isn't a number.")
    return value


class Recorded:
    """One channel of a saved log, over and over. Between samples it stays at the last one."""

    def __init__(self):
        self.times, self.values, self.length = [], [], 1

    def at(self, seconds):
        i = bisect_right(self.times, seconds % self.length)
        return self.values[i - 1] if i else None


def read_log(path):
    """A saved log's channels as sensors, and what its setup calculates from them."""
    streams, found, calculated = {}, {}, {}
    run, start, now = None, 0, 0
    try:
        lines = Path(path).read_bytes().split(b"\n")
    except OSError as e:
        raise Stop(f"Can't open {path}. {e.strerror}.")
    for line in lines:
        try:
            item = json.loads(re.sub(rb"\*[0-9A-Fa-f]{2}$", b"", line.rstrip()))
            if isinstance(item, dict) and "oet" in item:
                if not str(item["oet"]).startswith("0.3") or item.get("requires"):
                    raise Stop(f"{Path(path).name} is version {clean(item['oet'])} of the format, or needs a feature that this program can't read.")
                if item["run"] != run:
                    run, start = item["run"], None  # Another clock. It goes on from the end of the one before.
                streams = {s["id"]: s for s in item["streams"]}
                calculated.update({c["id"]: c for c in item.get("calculated", [])})
                for s in item["streams"]:
                    for c in s["channels"]:
                        found.setdefault(c["id"], (c, s.get("everyMs"), Recorded()))
            elif isinstance(item, list) and item[0] in streams and len(item) - 2 == len(streams[item[0]]["channels"]):
                if start is None:
                    start = item[1] - (now + 0.1) * 1000
                at = (item[1] - start) / 1000
                now = max(now, at)
                for c, value in zip(streams[item[0]]["channels"], item[2:]):
                    recorded = found[c["id"]][2]
                    if not recorded.times or at > recorded.times[-1]:
                        recorded.times.append(at)
                        recorded.values.append(None if value is None else finite(value))
        except (ValueError, KeyError, IndexError, TypeError, AttributeError):
            continue  # A damaged line loses that line only.
    sensors = []
    for id, (c, every, recorded) in found.items():
        numbers = [v for v in recorded.values if v is not None]
        # Anyone near can read what this sends, so a recording's places stay out of it.
        if not numbers or id.startswith("position."):
            continue
        first = min(r.times[0] for _, _, r in found.values() if r.times)
        recorded.times = [t - first for t in recorded.times]
        recorded.length = now - first + 1
        low, high = c.get("min", min(numbers)), c.get("max", max(numbers))
        biggest = max(abs(low), abs(high), *map(abs, numbers))
        decimals = max(len(f"{v:.9f}".rstrip("0").split(".")[1]) for v in numbers)
        decimals = min(decimals, max(0, 8 - math.floor(math.log10(biggest or 1))), 9)  # what four bytes hold
        sensor = Sensor(id, clean(c.get("name") or (STANDARD[kind_of(id)][0] if kind_of(id) else id)), clean(c["unit"]), low, high if high > low else low + 1, decimals, max(20, int(every or FAST)), recorded=recorded)
        sensor.type = "i32" if biggest * 10**decimals > 32000 else "i16"
        sensors.append(sensor)
    if not sensors:
        raise Stop(f"{Path(path).name} has no readings to send.")
    ids = {s.id for s in sensors}
    return sensors[:MOST], [c for c in calculated.values() if c.get("from") in ids]


class Device:
    """The logger being simulated. The page and the radio both use it, from their own threads, one at a time."""

    def __init__(self, sensors, calculated=(), keep=None, fast=FAST):
        self.fast = fast
        self.lock = threading.RLock()
        self.sensors, self.calculated, self.keep = list(sensors), list(calculated), keep
        self.engine, self.lose = "loop", 0
        self.layout = random.randrange(256)
        self.away_until = 0.0
        self.sent = 0
        self.restart()

    def restart(self):
        self.run, self.began = random.getrandbits(32), time.monotonic()
        self.arrange()

    def arrange(self):
        """Puts the sensors in streams that each fit any link, one pace to a stream."""
        with self.lock:
            self.layout = (self.layout + 1) % 256
            self.streams, room = [], {}
            for sensor in self.sensors:
                size = struct.calcsize(TYPES[sensor.type][0])
                every = self.fast if sensor.every == FAST and not sensor.recorded else sensor.every
                stream = room.get(every)
                if not stream or stream["size"] + size > SMALLEST:
                    stream = room[every] = {"id": len(self.streams) + 1, "every": every, "sensors": [], "size": 8, "sequence": 0, "due": 0.0}
                    self.streams.append(stream)
                stream["sensors"].append(sensor)
                stream["size"] += size
            description = {"oet": "0.3", "run": self.run, "registry": REGISTRY, "layout": self.layout, "device": {"make": "Open Engine Telemetry", "model": "Simulator"}, "simulated": True}
            description["streams"] = [{"id": s["id"], "everyMs": s["every"], "channels": [x.channel() for x in s["sensors"]]} for s in self.streams]
            ids = {s.id for s in self.sensors}
            calculated = [c for c in self.calculated if c["from"] in ids]
            if calculated:
                description["calculated"] = calculated
            self.description = json.dumps(description, separators=(",", ":"), ensure_ascii=False).encode()

    def readings(self):
        seconds = time.monotonic() - self.began
        return {s.id: s.reading(seconds, self.engine, seconds) for s in self.sensors}

    def due(self):
        """The frames to send now, without the samples that are lost on purpose."""
        with self.lock:
            seconds = time.monotonic() - self.began
            frames = []
            for s in self.streams:
                if seconds < s["due"]:
                    continue
                every = s["every"] / 1000
                # Late by more than a sample, such as after the computer slept: those were never taken.
                s["due"] = s["due"] + every if seconds - s["due"] < every else seconds + every
                sequence, s["sequence"] = s["sequence"], (s["sequence"] + 1) & 0xFFFF
                if random.random() * 100 < self.lose:
                    continue
                values = [x.raw(x.reading(seconds, self.engine, seconds)) for x in s["sensors"]]
                packing = "<BBHI" + "".join(TYPES[x.type][0] for x in s["sensors"])
                frames.append(struct.pack(packing, s["id"], self.layout, sequence, int(seconds * 1000) & 0xFFFFFFFF, *values))
            return frames

    def answers(self, command, room):
        """What Control says to a command: the description in chunks, or a result."""
        if len(command) != 9:
            return [bytes([(command[0] if command else 0) | 128, 1])]
        op, _, start = struct.unpack("<BII", command)
        if op not in (DESCRIBE, LIST):
            return [bytes([op | 128, {3: 2, 4: 2, 5: 0}.get(op, 1)])]  # It has no stored drives.
        body, size = self.description if op == DESCRIBE else b'{"logs":[]}', max(1, room - 9)
        return [struct.pack("<BII", op, at, len(body)) + body[at:at + size] for at in range(start, len(body), size)] or [bytes([op | 128, 1])]

    # What the page asks for

    def state(self):
        with self.lock:
            now = self.readings()
            return {
                "engine": self.engine, "lose": self.lose, "sent": self.sent, "replay": self.keep is None,
                "away": max(0, math.ceil(self.away_until - time.monotonic())),
                "sensors": [{"id": s.id, "name": s.name, "unit": s.unit, "low": s.low, "high": s.high, "decimals": s.decimals, "held": s.held is not None, "plugged": s.plugged, "now": now[s.id]} for s in self.sensors],
            }

    def change(self, want):
        """One change from the page. Raises ValueError, in words for the person, when it can't be done."""
        with self.lock:
            do = want.get("do")
            if do == "engine" and want.get("to") in ENGINES:
                self.engine = want["to"]
            elif do == "lose":
                self.lose = min(100, max(0, finite(want.get("percent"))))
            elif do == "restart":
                self.restart()
                self.away_until = time.monotonic() + STARTING
            elif do == "away":
                self.away_until = time.monotonic() + AWAY
            elif do in ("add", "all", "reset") and self.keep is None:
                raise ValueError("This is a replay. Start without --replay to choose sensors.")
            elif do == "all":
                have = {s.id for s in self.sensors}
                self.sensors += [Sensor.standard(id) for id in STANDARD if id not in have][: MOST - len(have)]
                self.arrange()
            elif do == "reset":  # As on the very first start.
                self.sensors, self.engine, self.lose, self.away_until = [Sensor.standard(id) for id in START], "loop", 0, 0.0
                self.arrange()
            elif do == "add":
                sensor = Sensor.wanted(want)
                if any(s.id == sensor.id for s in self.sensors):
                    raise ValueError(f"{sensor.id} is there already. For a second one, end it with .2")
                if len(self.sensors) >= MOST:
                    raise ValueError(f"{MOST} sensors is the most.")
                self.sensors.append(sensor)
                self.arrange()
            else:
                sensor = next((s for s in self.sensors if s.id == want.get("id")), None)
                if not sensor:
                    raise ValueError("That sensor isn't there any more.")
                if do == "hold":
                    sensor.held = finite(want.get("at"))
                elif do == "free":
                    sensor.held = None
                elif do == "plug":
                    sensor.plugged = want.get("in") is True
                elif do == "remove":
                    if len(self.sensors) == 1:
                        raise ValueError("Leave at least one sensor.")
                    self.sensors.remove(sensor)
                    self.arrange()
                else:
                    raise ValueError("This program doesn't know how to do that.")
            if self.keep:
                with contextlib.suppress(OSError):  # A folder that can't be written to loses the setup, not the test.
                    self.keep.write_text(json.dumps({"sensors": [s.saved() for s in self.sensors]}, indent=1), encoding="utf-8")


def load(path):
    """The sensors from last time, or the usual ones."""
    if not path.exists():
        return [Sensor.standard(id) for id in START]
    try:
        sensors = {s.id: s for s in map(Sensor.wanted, json.loads(path.read_text(encoding="utf-8"))["sensors"][:MOST])}
        if sensors:
            return list(sensors.values())
    except (ValueError, KeyError, TypeError, AttributeError, OSError):
        pass
    raise Stop(f"Can't read the sensors in {path}. Fix that file, or delete it to start again.")


# ---- Bluetooth. Each radio has the same four calls:
#   start(name)            offers the service to phones. Raises Stop when it can't
#   stop()                 takes it away
#   listeners()            how many phones get live readings
#   send(uuid, data, to)   one notification. False when the computer has too many waiting. `to` is one phone, or None for all
# It calls asked(phone, room, command) in the program's own thread, for each command a phone writes.


class MacRadio:
    def __init__(self, asked):
        import objc
        from CoreBluetooth import CBPeripheralManager
        from Foundation import NSObject
        from libdispatch import DISPATCH_QUEUE_SERIAL, dispatch_queue_create

        self.asked, self.loop = asked, asyncio.get_running_loop()
        self.changed = asyncio.Event()
        self.phones, self.parts, self.trouble, self.offered = {}, {}, None, False
        radio, call = self, self.loop.call_soon_threadsafe

        class SimulatorDelegate(NSObject, protocols=[objc.protocolNamed("CBPeripheralManagerDelegate")]):
            def peripheralManagerDidUpdateState_(self, manager):
                call(radio.changed.set)

            def peripheralManager_didAddService_error_(self, manager, service, error):
                call(radio.settled, error)

            def peripheralManagerDidStartAdvertising_error_(self, manager, error):
                call(radio.settled, error, True)

            def peripheralManager_central_didSubscribeToCharacteristic_(self, manager, central, characteristic):
                if characteristic.UUID().UUIDString().lower() == LIVE:
                    call(radio.phones.__setitem__, central.identifier().UUIDString(), central)

            def peripheralManager_central_didUnsubscribeFromCharacteristic_(self, manager, central, characteristic):
                if characteristic.UUID().UUIDString().lower() == LIVE:
                    call(radio.phones.pop, central.identifier().UUIDString(), None)

            def peripheralManager_didReceiveWriteRequests_(self, manager, requests):
                for request in requests:
                    phone = request.central()
                    call(radio.asked, phone, phone.maximumUpdateValueLength(), bytes(request.value() or b""))
                manager.respondToRequest_withResult_(requests[0], 0)

        self.delegate = SimulatorDelegate.alloc().init()
        self.manager = CBPeripheralManager.alloc().initWithDelegate_queue_(self.delegate, dispatch_queue_create(b"simulator", DISPATCH_QUEUE_SERIAL))

    def settled(self, error, offered=False):
        self.trouble = str(error.localizedDescription()) if error else None
        self.offered = offered and not error
        self.changed.set()

    async def until(self, ready, seconds):
        """Waits for the Mac to say so. False when it took too long."""
        end = self.loop.time() + seconds
        while not ready():
            self.changed.clear()
            try:
                await asyncio.wait_for(self.changed.wait(), max(0.01, end - self.loop.time()))
            except asyncio.TimeoutError:
                return bool(ready())
        return True

    async def start(self, name):
        from CoreBluetooth import CBUUID, CBMutableCharacteristic, CBMutableService

        # 2 is no Bluetooth, 3 not allowed, 4 off, 5 on. A Mac that is asking the person to allow it says 0 until they answer.
        await self.until(lambda: self.manager.state() in (2, 3, 5), 5)
        state = self.manager.state()
        if state in (0, 1):
            await self.until(lambda: self.manager.state() in (2, 3, 4, 5), 60)
            state = self.manager.state()
        if state != 5:
            raise Stop({2: "This Mac's Bluetooth can't do this.", 3: "This app may not use Bluetooth. Allow it in System Settings > Privacy & Security > Bluetooth, then run this again.", 4: "Bluetooth is off. Turn it on, then run this again."}.get(state, "Bluetooth didn't start. Turn it off and on, then run this again."))
        # Control can be written to (8) and notifies (16). Live only notifies. Permission 2 is to write, 1 to read.
        make = lambda uuid, does, may: CBMutableCharacteristic.alloc().initWithType_properties_value_permissions_(CBUUID.UUIDWithString_(uuid), does, None, may)
        self.parts = {CONTROL: make(CONTROL, 8 | 16, 2), LIVE: make(LIVE, 16, 1)}
        service = CBMutableService.alloc().initWithType_primary_(CBUUID.UUIDWithString_(SERVICE), True)
        service.setCharacteristics_(list(self.parts.values()))
        self.trouble, self.offered = None, False
        self.manager.addService_(service)
        self.manager.startAdvertising_({"kCBAdvDataLocalName": name, "kCBAdvDataServiceUUIDs": [CBUUID.UUIDWithString_(SERVICE)]})
        if not await self.until(lambda: self.trouble or self.offered, 10) or self.trouble:
            raise Stop(f"This Mac can't be found over Bluetooth. {self.trouble or 'It gave no reason.'}")

    async def stop(self):
        self.manager.stopAdvertising()
        self.manager.removeAllServices()
        self.phones.clear()

    def listeners(self):
        return len(self.phones)

    async def send(self, uuid, data, to=None):
        from Foundation import NSData

        return self.manager.updateValue_forCharacteristic_onSubscribedCentrals_(NSData.dataWithBytes_length_(data, len(data)), self.parts[uuid], [to] if to else None)


class WindowsRadio:
    def __init__(self, asked):
        self.asked, self.loop = asked, asyncio.get_running_loop()
        self.provider, self.parts, self.tasks = None, {}, set()

    async def start(self, name):
        from winrt.windows.devices.bluetooth import BluetoothAdapter, BluetoothError
        from winrt.windows.devices.bluetooth import genericattributeprofile as gatt
        from uuid import UUID

        try:
            adapter = await BluetoothAdapter.get_default_async()
            if not adapter:
                raise Stop("Can't use Bluetooth. This computer doesn't have it, or it's off.")
            if not adapter.is_peripheral_role_supported:
                raise Stop("This computer's Bluetooth can only look for devices. It can't be one. Another Bluetooth adapter may do it.")
            made = await gatt.GattServiceProvider.create_async(UUID(SERVICE))
            if made.error != BluetoothError.SUCCESS:
                raise Stop("Can't use Bluetooth. Turn it on in Windows' settings, then run this again.")
            self.provider, does = made.service_provider, gatt.GattCharacteristicProperties
            for uuid, properties in ((CONTROL, does.WRITE | does.NOTIFY), (LIVE, does.NOTIFY)):
                parameters = gatt.GattLocalCharacteristicParameters()
                parameters.characteristic_properties = properties
                parameters.write_protection_level = parameters.read_protection_level = gatt.GattProtectionLevel.PLAIN
                part = await self.provider.service.create_characteristic_async(UUID(uuid), parameters)
                if part.error != BluetoothError.SUCCESS:
                    raise Stop(f"Windows wouldn't offer this over Bluetooth ({part.error.name}).")
                self.parts[uuid] = part.characteristic
            self.parts[CONTROL].add_write_requested(self.written)
            parameters = gatt.GattServiceProviderAdvertisingParameters()
            parameters.is_connectable = parameters.is_discoverable = True
            self.provider.start_advertising_with_parameters(parameters)
            for _ in range(50):
                status = self.provider.advertisement_status
                if status in (gatt.GattServiceProviderAdvertisementStatus.STARTED, gatt.GattServiceProviderAdvertisementStatus.STARTED_WITHOUT_ALL_ADVERTISEMENT_DATA):
                    return
                await asyncio.sleep(0.1)
            raise Stop(f"Windows can't be found over Bluetooth ({status.name}). Turn Bluetooth off and on, then run this again.")
        except OSError as e:
            raise Stop(f"Can't use Bluetooth. Check that this computer has it and that it's on.\n{e}")

    def written(self, _, args):
        # Windows calls this in a thread of its own, and waits for the deferral.
        asyncio.run_coroutine_threadsafe(self.answer(args, args.get_deferral()), self.loop)

    async def answer(self, args, deferral):
        from winrt.windows.devices.bluetooth.genericattributeprofile import GattWriteOption

        try:
            request = await args.get_request_async()
            if not request:
                return
            command = bytes(request.value)
            if request.option == GattWriteOption.WRITE_WITH_RESPONSE:
                request.respond()
            phone = args.session.device_id.id
            for client in self.parts[CONTROL].subscribed_clients:
                if client.session.device_id.id == phone:
                    self.asked(client, client.max_notification_size, command)
        finally:
            deferral.complete()

    async def stop(self):
        if self.provider:
            self.provider.stop_advertising()
        self.provider, self.parts = None, {}  # Windows takes the service away once nothing here holds it.

    def listeners(self):
        return len(self.parts[LIVE].subscribed_clients) if self.parts else 0

    async def send(self, uuid, data, to=None):
        from winrt.windows.storage.streams import Buffer

        buffer = Buffer(len(data))
        buffer.length = len(data)
        with memoryview(buffer) as view:
            view[:] = data
        part = self.parts[uuid]
        try:
            await (part.notify_value_for_subscribed_client_async(buffer, to) if to else part.notify_value_async(buffer))
        except OSError:
            return False  # The phone left while this was on its way.
        return True


def summed(text):
    """A line for the board: what it says, *, and the XOR of its bytes."""
    total = 0
    for byte in text.encode():
        total ^= byte
    return f"{text}*{total:02X}\n".encode()


class BoardRadio:
    """An ESP32 on USB with the program in board/. The top of board/src/main.cpp has the lines the two exchange."""

    def __init__(self, asked, port, pin=None):
        self.asked, self.port, self.pin = asked, port, pin
        self.loop = asyncio.get_running_loop()
        self.device = self.wanted = self.failed = None
        self.version, self.on, self.count, self.joined, self.number = None, False, 0, 0, 0
        self.waiting = {}  # packets on their way to the board, until it says what became of them

    def open(self):
        import serial

        try:
            self.device = serial.serial_for_url(self.port, 230400, timeout=0.2, write_timeout=2)
        except (serial.SerialException, OSError) as e:
            raise Stop(logger.cannot_open(self.port, e))
        self.failed = None
        threading.Thread(target=self.read, args=(self.device,), daemon=True).start()

    def read(self, device):
        rest = b""
        try:
            while True:
                *lines, rest = (rest + device.read(device.in_waiting or 1)).split(b"\n")
                for line in lines:
                    self.loop.call_soon_threadsafe(self.heard, line.rstrip(b"\r"))
        except Exception as e:  # pyserial raises several kinds when a board is unplugged.
            with contextlib.suppress(RuntimeError):  # The program may have ended first.
                self.loop.call_soon_threadsafe(self.lost, device, e)

    def lost(self, device, error):
        if device is self.device:
            self.failed = error

    def heard(self, line):
        try:
            text = line[:-3].decode("ascii")
            if summed(text).rstrip() != line:
                return  # What the chip prints as it starts, or a damaged line.
            kind, *words = text.split(" ")
            if kind == "H":
                self.version = int(words[0])
                self.on, self.count, self.joined = words[1] == "on", int(words[2]), int(words[3])
            elif kind == "W":
                self.asked(int(words[0]), int(words[1]), bytes.fromhex(words[2]))
            elif kind in "+-":
                done = self.waiting.pop(int(words[0]), None)
                if done and not done.done():
                    done.set_result(kind == "+")
        except (ValueError, IndexError):
            pass

    def write(self, text):
        import serial

        try:
            self.device.write(summed(text))
        except (serial.SerialException, OSError) as e:
            self.failed = self.failed or e

    async def until(self, ready, line, seconds):
        """Says the line until the board has done it. A board that starts again misses what came before."""
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if self.failed:  # One with USB in its own chip leaves for a moment when it starts again.
                self.device.close()
                with contextlib.suppress(Stop):
                    self.open()
            if not self.failed:
                self.write(line)
            for _ in range(25):
                if ready():
                    return True
                await asyncio.sleep(0.02)
        return False

    async def start(self, name):
        if not self.device:
            self.open()
            if not await self.until(lambda: self.version, "?", 6):
                raise Stop(f"The board on {self.port} doesn't answer. Load the simulator's program on it first, with --load-board. That replaces the program it has now.")
            if self.version != 2:
                raise Stop("The board has another version of the simulator's program. Load this one with --load-board.")
        self.on = False
        self.wanted = f"N {self.pin or '-'} {name}"
        if not await self.until(lambda: self.on, self.wanted, 8):
            raise Stop("The board can't start its Bluetooth. Unplug it, plug it in again, then run this again.")
        self.beating = asyncio.ensure_future(self.beat())

    async def beat(self):
        """The board hides once it hasn't heard this for a while, and one that started again has to be told the name."""
        while not self.failed:
            await asyncio.sleep(1)
            self.write("?" if self.on else self.wanted)

    async def stop(self):
        self.beating.cancel()
        self.count = self.joined = 0
        if not self.failed:
            await self.until(lambda: not self.on, "X", 1)

    def listeners(self):
        if self.failed:
            raise Stop("The board was unplugged, or another program took its port. Plug it in, then run this again.")
        return self.count

    async def send(self, uuid, data, to=None):
        if len(self.waiting) > 50:
            return False  # The cable is as full as it gets.
        self.number += 1
        number, done = self.number, self.loop.create_future()
        self.waiting[number] = done
        self.write(f"{'L' if uuid == LIVE else 'C'} {number} {'' if uuid == LIVE else f'{to} '}{data.hex()}")
        try:
            return await asyncio.wait_for(done, 1)
        except asyncio.TimeoutError:
            return False
        finally:
            self.waiting.pop(number, None)


def load_board(port, chip, sure, console):
    """Puts the program in board/ on an ESP32, in place of the one it has."""
    from serial.tools import list_ports

    if not sure:
        if not sys.stdin.isatty():
            raise Stop(f"This replaces the program on {port}. To go on, name the port: --load-board {port}")
        if console.input(f"This replaces the program on the board at [{ORANGE}]{port}[/]. Type y to go on: ").strip().lower() != "y":
            raise Stop("Nothing was changed.")
    if not chip:
        # Espressif's own USB number means that the USB is in the chip, as on many ESP32-S3 boards.
        chip = "esp32-s3" if any(p.device == port and p.vid == 0x303A for p in list_ports.comports()) else "esp32"
    pio = shutil.which("pio") or shutil.which("platformio")
    if pio:
        pio = [pio]
    else:
        console.print("Getting PlatformIO, which builds programs for boards.")
        if subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "--disable-pip-version-check", "platformio>=6,<7"]).returncode:
            raise Stop("That didn't work. Check the internet connection, then run it again.")
        pio = [sys.executable, "-m", "platformio"]
    console.print(f"Building it for an {chip.upper()}. The first time takes a few minutes.")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) if sys.version_info >= (3, 10) else tempfile.TemporaryDirectory() as folder:
        # A copy, because its tools can't work in WSL's folders from Windows.
        shutil.copytree(HERE / "board", Path(folder) / "board", ignore=shutil.ignore_patterns(".pio"))
        if logger.run([*pio, "run", "--project-dir", str(Path(folder) / "board"), "--environment", chip, "--target", "upload", "--upload-port", port]):
            raise Stop("The program wasn't loaded. The lines above say why. If they say it can't connect, hold the board's BOOT button and run this again. If they say it's another chip, add --chip esp32-s3 or --chip esp32.")
    console.print("[bold green]✓[/] The board is ready. Start the simulator with [bold]--board[/].")


def radio_for(asked):
    if sys.platform == "darwin":
        return MacRadio(asked)
    if os.name == "nt":
        return WindowsRadio(asked)
    raise Stop("On Linux this can't use the computer's own Bluetooth. Plug in an ESP32, load it with --load-board, then add --board.")


async def serve(device, name, status, done=lambda: False, radio_for=radio_for):
    """Offers the device to phones until `done`."""
    answering = {}

    async def answer(phone, room, command):
        for packet in device.answers(command, room):
            tries = 0
            while not await radio.send(CONTROL, packet, phone):
                tries += 1
                if tries > 500:
                    return  # It went away.
                await asyncio.sleep(0.01)

    def asked(phone, room, command):
        # A new question replaces the answer still being sent.
        before = answering.pop(str(phone), None)
        if before:
            before.cancel()
        answering[str(phone)] = asyncio.ensure_future(answer(phone, room, command))

    radio = radio_for(asked)
    status["text"] = "Starting Bluetooth…"
    await radio.start(name)
    here = True
    try:
        while not done():
            away = time.monotonic() < device.away_until
            if away and here:
                await radio.stop()
            elif not away and not here:
                await radio.start(name)
            here = not away
            phones = radio.listeners() if here else 0
            status["phones"] = phones
            status["text"] = "Gone for a moment, on purpose" if away else f"Sending to {phones} connected device{'s' if phones > 1 else ''}" if phones else f"Waiting for a phone or gauge to connect to {name}"
            silent = getattr(radio, "joined", 0) - phones
            if here and silent > 0:
                status["text"] += f". {silent} more connected, but not paired or not listening"
            frames = device.due()
            if phones:
                # A full link loses the sample, and the gap in the sequence says so.
                device.sent += sum(await asyncio.gather(*(radio.send(LIVE, frame) for frame in frames)))
            await asyncio.sleep(0.01)
    finally:
        if here:
            await radio.stop()


# ---- The page


def on_network():
    """This computer's address on its network."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 9))  # Sends nothing. It only picks the way out.
            return s.getsockname()[0]
        except OSError:
            raise Stop("This computer isn't on a network. Join the Wi-Fi your phone is on, or leave out --lan.")


def open_page(device, status, port, host="127.0.0.1", draw=None):
    """Serves the page at one of this computer's addresses, to this computer only if left out. Gives back its link.

    `draw` makes a QR code of the link, which the page shows on this computer.
    """
    key = secrets.token_urlsafe(16)  # Another website, open in the same browser, can't know it, nor can others on the network.
    fonts = {f"/fonts/{file.name}": file for file in (HERE / "fonts").glob("*.woff2")}

    class Page(BaseHTTPRequestHandler):
        timeout = 10  # seconds a silent visitor is waited for

        def reply(self, code, body, kind="application/json"):
            self.send_response(code)
            self.send_header("Content-Type", kind if kind.startswith("font") else f"{kind}; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Frame-Options", "DENY")
            self.end_headers()
            self.wfile.write(body)

        def state(self, error=None):
            self.reply(400 if error else 200, json.dumps({**device.state(), "status": status["text"], "phones": status.get("phones", 0), "error": error}).encode())

        def allowed(self):
            if secrets.compare_digest(self.headers.get("X-Key", "").encode(), key.encode()):
                return True
            self.reply(403, b"{}")
            return False

        def do_GET(self):
            if self.path == "/":
                self.reply(200, (HERE / "simulator.html").read_bytes(), "text/html")
            elif self.path in fonts:
                self.reply(200, fonts[self.path].read_bytes(), "font/woff2")
            elif self.path == "/standard":
                self.reply(200, json.dumps([{"id": id, "name": s[0], "unit": s[1]} for id, s in STANDARD.items()]).encode())
            elif self.path == "/state":
                if self.allowed():
                    self.state()
            elif self.path == "/share":
                if self.allowed():
                    here = draw and self.client_address[0] == host
                    self.reply(200, json.dumps({"link": link, "code": draw(link)} if here else {}).encode())
            else:
                self.reply(404, b"{}")

        def do_POST(self):
            if self.path != "/change":
                return self.reply(404, b"{}")
            if not self.allowed():
                return
            try:
                want = json.loads(self.rfile.read(min(10000, int(self.headers.get("Content-Length", 0)))))
                if not isinstance(want, dict):
                    raise ValueError("The page sent something this program can't read.")
                device.change(want)
            except ValueError as e:
                return self.state("The page sent something this program can't read." if isinstance(e, json.JSONDecodeError) else str(e))
            self.state()

        def log_message(self, *_):
            pass

    class Server(ThreadingHTTPServer):
        daemon_threads = True
        allow_reuse_address = os.name != "nt"  # On Windows it would let two programs share the port.

        def server_bind(self):
            # Python's own also looks up this computer's name, which can take a Mac many seconds.
            TCPServer.server_bind(self)
            self.server_name, self.server_port = self.server_address[:2]

    try:
        server = Server((host, port), Page)
    except OSError:
        server = Server((host, 0), Page)  # Another program has that port.
    link = f"http://{host}:{server.server_port}/#{key}"
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return link


# ---- Starting


def view(device, name, status, page, console):
    from rich import box
    from rich.panel import Panel
    from rich.table import Table
    from rich.text import Text

    table = Table.grid(padding=(0, 2))
    table.add_row("Bluetooth", Text(status["text"], style="green" if status.get("phones") else ""))
    table.add_row("Sensors", f"{len(device.sensors)}, all made up" if device.keep else f"{len(device.sensors)}, from a saved log")
    table.add_row("Sent", f"{device.sent:,} samples")
    if page:
        table.add_row("Change them", Text(page, style=ORANGE, overflow="fold"))
    return Panel(table, title=Text(f"Simulator, {name}", style="bold"), subtitle=Text("Ctrl+C stops it", style="dim"), title_align="left", subtitle_align="left", border_style=ORANGE, box=box.ROUNDED, width=min(console.width, logger.WIDEST))


def main():
    parser = argparse.ArgumentParser(description="Turn this computer into an engine logger with made-up readings, for testing a phone app or a gauge over Bluetooth. Ctrl+C stops it.")
    parser.add_argument("--replay", metavar="FILE", help="send a saved log, such as drive.oet, over and over. Its location is left out")
    parser.add_argument("--setup", metavar="FILE", help="where the sensors you pick are kept. Left out, it's a file beside this program")
    parser.add_argument("--name", default=NAME, help=f"what the phone shows. Left out, it's {NAME}. Without --board, a Mac may leave out one longer than 8 letters, and Windows shows the computer's own name")
    parser.add_argument("--port", type=int, default=8037, help="the page's port. Left out, it's 8037")
    pages = parser.add_mutually_exclusive_group()
    pages.add_argument("--lan", action="store_true", help="let a phone or another computer on the same network open the page too. It shows a code to scan. Only for a network you trust")
    pages.add_argument("--no-page", action="store_true", help="don't make or open the page")
    boards = parser.add_mutually_exclusive_group()
    boards.add_argument("--board", nargs="?", const=True, metavar="PORT", help="send through an ESP32 on USB in place of this computer's Bluetooth. Phones and gauges find it by the service's id, which a Mac leaves out")
    boards.add_argument("--load-board", nargs="?", const=True, metavar="PORT", help="put the simulator's program on that ESP32, then stop. It replaces the program the board has")
    parser.add_argument("--chip", choices=["esp32", "esp32-s3"], help="with --load-board, the board's chip. Left out, it's worked out from the USB port")
    parser.add_argument("--pin", help="with --board, six digits that a phone or gauge must give to pair")
    parser.add_argument("--rate", type=int, metavar="SAMPLES", help=f"samples a second, from 1 to 50, for readings that change quickly, such as engine speed. Left out, it's {1000 // FAST}, or {BOARD_RATE} with --board. Slow ones, such as temperatures, stay at one a second")
    options = parser.parse_args()
    if options.rate is not None and not (1 <= options.rate <= 50 and not options.replay):
        parser.error("--rate takes a number from 1 to 50, and a saved log keeps its own")
    if options.pin and not (options.board and re.fullmatch("[0-9]{6}", options.pin)):
        parser.error("--pin takes six digits, and needs --board")
    if options.chip and not options.load_board:
        parser.error("--chip goes with --load-board")
    if sys.version_info < (3, 9):
        sys.exit("This needs Python 3.9 or later.")
    if WSL:
        for option in ("replay", "setup"):
            path = getattr(options, option)
            if path:  # Windows' Python needs its own kind of path. argparse takes the last of two.
                sys.argv += [f"--{option}", subprocess.run(["wslpath", "-w", str(Path(path).resolve().parent)], check=True, capture_output=True, text=True).stdout.strip() + "\\" + Path(path).name]
        logger.hand_to_windows(__file__)
    logger.in_own_folder(__file__)

    from rich.console import Console
    from rich.live import Live

    console = Console()
    status = {"text": "Starting…"}
    try:
        if options.load_board:
            named = options.load_board is not True
            return load_board(options.load_board if named else logger.find_port(console), options.chip, named, console)
        port = logger.find_port(console) if options.board is True else options.board
        if options.replay:
            device = Device(*read_log(options.replay))
        else:
            keep = Path(options.setup) if options.setup else HERE / ".simulator.json"
            device = Device(load(keep), keep=keep, fast=round(1000 / (options.rate or (BOARD_RATE if port else 1000 / FAST))))
        name = platform.node() if os.name == "nt" and not port else clean(options.name)
        if options.no_page:
            page = None
        elif options.lan:
            import segno

            page = open_page(device, status, options.port, on_network(), lambda link: segno.make(link, micro=False).svg_inline(border=0, omitsize=True))
        else:
            page = open_page(device, status, options.port)

        async def go():
            started = asyncio.ensure_future(serve(device, name, status, radio_for=(lambda asked: BoardRadio(asked, port, options.pin)) if port else radio_for))
            await asyncio.wait([started], timeout=0.5)
            if page and not started.done():
                webbrowser.open(page)
            await started

        with Live(get_renderable=lambda: view(device, name, status, page, console), console=console, refresh_per_second=4, transient=True) if console.is_terminal else contextlib.nullcontext():
            if not console.is_terminal:
                print(f"Simulating {name}. Page: {page}", flush=True)
            asyncio.run(go())
    except KeyboardInterrupt:
        console.print(f"[bold green]✓[/] Stopped. Sent {device.sent:,} samples.")
    except Stop as e:
        sys.exit(str(e))


if __name__ == "__main__":
    main()
