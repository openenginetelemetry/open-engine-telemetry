"""Turns a CSV log from another logger into an Open Engine Telemetry log.

    python csv_to_oet.py log.csv drive.oet

Change TIME and COLUMNS to match your file's first row. Needs Python 3.9 or later, and nothing else.
Standard names and units: https://openenginetelemetry.org/registry.json
"""
import csv
import json
import math
import os
import sys
import uuid

# The time column, and how many milliseconds one of its units is: 1000 for seconds.
TIME, TO_MS = "Time (s)", 1000

# Your column: (standard name, standard unit, how to convert it). Leave out the columns you don't need.
COLUMNS = {
    "RPM": ("engine.rpm", "rpm", lambda v: v),
    "AFR": ("mixture.lambda", "lambda", lambda v: v / 14.7),  # If your gauge shows gasoline AFR.
    "MAP (psi)": ("intake.map", "kPa", lambda v: v * 6.895),  # Absolute pressure, not boost.
    "Coolant (F)": ("engine.coolant_temp", "degC", lambda v: (v - 32) / 1.8),
}


def convert(source, target):
    with open(source, newline="", encoding="utf-8-sig") as rows, open(target, "w", encoding="utf-8", newline="\n") as out:
        table = csv.DictReader(rows)
        names = table.fieldnames or []
        found = [c for c in COLUMNS if c in names]
        if TIME not in names or not found:
            sys.exit(f"Change TIME and COLUMNS to match this file. Its columns are: {', '.join(names)}")

        def write(item):
            out.write(json.dumps(item, separators=(",", ":")) + "\n")

        channels = [{"id": COLUMNS[c][0], "unit": COLUMNS[c][1]} for c in found]
        write({"oet": "0.3", "run": uuid.uuid4().hex[:8], "streams": [{"id": 1, "channels": channels}]})
        write({"log": {"id": str(uuid.uuid4()), "title": os.path.basename(source)}})
        last = -1
        for row in table:
            try:
                time = round(float(row[TIME]) * TO_MS)
            except (TypeError, ValueError, OverflowError):
                continue  # A row of units, or a cut-off one.
            if time <= last:
                continue
            last = time
            values = []
            for c in found:
                try:
                    value = float(row[c])
                except (TypeError, ValueError):
                    value = math.nan
                # An empty cell is no reading, not zero.
                values.append(round(COLUMNS[c][2](value), 4) if math.isfinite(value) else None)
            write([1, time, *values])


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    convert(*sys.argv[1:])
