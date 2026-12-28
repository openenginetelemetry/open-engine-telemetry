"""Reads an Open Engine Telemetry log (.oet or .oet.gz) and prints chosen readings as CSV.

    python read_oet.py drive.oet engine.rpm mixture.lambda

Needs Python 3.9 or later, and nothing else. Format: https://openenginetelemetry.org/llms.txt
"""
import csv
import gzip
import json
import sys


def calculate(channel, value):
    """A calculated channel's value: straight lines between its points."""
    points = channel["points"]
    if value is None:
        return None
    if not points[0][0] <= value <= points[-1][0]:
        if channel.get("outside") != "clamp":
            return None
        return points[0][1] if value < points[0][0] else points[-1][1]
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        if value <= x1:
            return round(y0 + (y1 - y0) * (value - x0) / (x1 - x0), 4)


def read(path):
    """Yields (run, time in ms, readings by channel id) for each sample. A missing reading is None."""
    streams, calculated, run = {}, [], None
    latest = {}  # Each stream's last time, to drop repeats.
    opened = gzip.open if path.endswith(".gz") else open
    with opened(path, "rt", encoding="utf-8", errors="replace") as lines:
        for line in lines:
            try:
                item = json.loads(line)
            except ValueError:
                continue  # Half a line, from a power cut, or not JSON.
            if isinstance(item, dict) and "oet" in item:
                if not str(item["oet"]).startswith("0.3") or item.get("requires"):
                    print("Skipping a part this script can't read", file=sys.stderr)
                    streams = {}
                    continue
                if item.get("run") != run:
                    latest = {}  # Another start of the device, on a new clock.
                run = item.get("run")
                streams = {s["id"]: [c["id"] for c in s["channels"]] for s in item["streams"]}
                calculated = item.get("calculated", [])
            elif isinstance(item, list) and len(item) > 2 and item[0] in streams:
                stream, time, *values = item
                if len(values) != len(streams[stream]) or time <= latest.get(stream, -1):
                    continue
                latest[stream] = time
                readings = dict(zip(streams[stream], values))
                for c in calculated:
                    if c["from"] in readings:
                        readings[c["id"]] = calculate(c, readings[c["from"]])
                yield run, time, readings


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    path, *wanted = sys.argv[1:]
    out = csv.writer(sys.stdout, lineterminator="\n")
    out.writerow(["run", "ms", *wanted])
    for run, time, readings in read(path):
        if any(id in readings for id in wanted):
            out.writerow([run, time, *(readings.get(id) for id in wanted)])
