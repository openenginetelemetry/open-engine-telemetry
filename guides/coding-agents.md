# Use the format with a coding agent

If an AI agent is writing your firmware or app, one line is enough to have it use Open Engine Telemetry.

## Tell it once

Paste this into your request:

```text
Log and stream the engine data in Open Engine Telemetry format. Read https://openenginetelemetry.org/llms.txt first.
```

## Tell it every time

Put this in your project's `AGENTS.md`, or whatever file your agent reads at the start:

```text
## Engine data

Log and stream engine data in Open Engine Telemetry format (.oet).
Read https://openenginetelemetry.org/llms.txt before changing that code.
Use a standard channel id and its unit from https://openenginetelemetry.org/registry.json when there is one.
A missing reading is null, never 0.
Check that a log it writes has no problems before saying that the work is done.
```

## Check its work

Agents make mistakes that look right, such as a zero for a missing sensor or a made-up name. Open a log from your device in [Check a log](https://openenginetelemetry.org/check/), or have the agent run [the checker](../README.md#check-your-work).

## What it reads

`llms.txt` is a short page that lists the specification, the standard names, the examples and these guides as plain text.
