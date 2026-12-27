# Read an engine log in Python

An `.oet` log is text with one JSON value on each line, so Python can read it with nothing to install. This script turns the readings you choose into CSV, for a spreadsheet or pandas.

## Use it

```sh
python read_oet.py drive.oet engine.rpm mixture.lambda
```

```text
run,ms,engine.rpm,mixture.lambda
41,61000,820,0.901
41,61050,835,
41,61100,1900,0.8364
```

An empty cell means that the sensor gave no reading. It isn't zero.

Don't have a log yet? [Download a sample](../examples/drive.oet).

## The script

[read_oet.py](python/read_oet.py)

## Use it in your own code

```python
from read_oet import read

fastest = max(r["engine.rpm"] or 0 for _, _, r in read("drive.oet") if "engine.rpm" in r)
print(fastest)
```

## What it takes care of

- **Half a line at the end,** from a power cut, is skipped.
- **Restarts:** `run` changes when the logger restarts, and its clock starts again.
- **Calculated readings:** a log often holds a wideband's volts, with the points that turn them into lambda. The script works out lambda for you.

It reads one drive from a file. If you join several logs into one file, tell them apart by [their `log` lines](../SPEC.md#several-logs-in-one-file).

## Next

- [All standard readings and their units](../registry.json)
- [The rules for readers](../SPEC.md#rules-for-readers), if you're writing an app
