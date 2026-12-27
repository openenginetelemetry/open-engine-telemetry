# Convert a CSV engine log to .oet

Many loggers save CSV, each with its own column names and units. This script renames the columns and converts the units, so any Open Engine Telemetry app can open the result. It needs only Python.

## Use it

1. Open your CSV file and look at its first row.
2. Change `TIME` and `COLUMNS` in the script to match. Each column gets [a standard name](../registry.json), its standard unit and the sum that converts it.
3. Run it:

```sh
python csv_to_oet.py log.csv drive.oet
```

4. Open the result in [Check a log](https://openenginetelemetry.org/check/).

## The script

[csv_to_oet.py](python/csv_to_oet.py)

## Common conversions

| From | To | How |
| --- | --- | --- |
| °F | `degC` | Take away 32, then divide by 1.8 |
| psi | `kPa` | Multiply by 6.895 |
| inHg | `kPa` | Multiply by 3.386 |
| mph | `km/h` | Multiply by 1.609 |
| Gasoline AFR | `lambda` | Divide by 14.7 |

- **Lambda:** many gauges show gasoline AFR whatever the fuel, so 14.7 is usually right even with E10. Your wideband's manual says what it does.
- **Boost or vacuum** isn't manifold pressure. `intake.map` is absolute: add the air pressure to boost, about 101 kPa at sea level.

## Next

- [Read the log in Python](read-engine-log-python.md)
- [Use a name of your own](../SPEC.md#extending-the-format) for a column with no standard name
