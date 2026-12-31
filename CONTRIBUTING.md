# Contributing

Reports from people building a real logger or app are the most useful thing you can send while this is a draft. Open an issue and say what you tried.

By taking part you agree to the [code of conduct](CODE_OF_CONDUCT.md).

## What needs an issue first

| Change | How |
| --- | --- |
| A sensor, part or event of your own | Nothing to ask. Name it under a domain you control: `example.com/knock_level`. See [Extending the format](SPEC.md#extending-the-format) |
| A standard channel, unit, part, position or event | A "Standard channel" issue, then a line in `registry.json` |
| The format itself | An issue that says what can't be done today. Please don't start with a pull request |
| A bug in the code, or something unclear in the spec | A pull request is welcome straight away |

**A channel becomes standard** when more than one maker would measure it. It has one unit for good: the one OBD-II uses if it measures the same thing, otherwise SI or what tuners already use. After 1.0 its meaning and unit never change.

**The format stays small.** A change has to help a device or app that exists or is being built, and must work on a small microcontroller. Anything a domain name or `ext` can already do stays out.

## Pull requests

```bash
npm ci
npm run check
```

- Keep the spec, `schema/line.schema.json`, `oet.mjs` and its types in `oet.d.mts` in step, with a test for new behaviour.
- After a change to the format or a technical detail, [check everything that describes it](#what-to-check-after-a-change).
- The website is built from `site/`, `SPEC.md` and `registry.json`: `npm run site` writes it to `_site/`. A new channel appears there once it has an example in `site/readings.json`.
- Any addition to the registry raises its `revision`.
- Add a line to `CHANGELOG.md` under "Unreleased".
- `oet.mjs` has no dependencies. Please keep it that way. The same goes for the Arduino library, which must also fit an Uno.
- `npm run check` tests the Arduino library if there is a C++ compiler, the starter's `tools/simulator.py` with a pretend phone, and its `tools/logger.py` if you have run it once. GitHub compiles it and the starter for real boards.
- Don't include a recording with a location, a serial number or anyone's name.

### What to check after a change

Read each of these, not just the file you changed, and fix what is no longer true:

- `SPEC.md`, including its tables, examples and links between sections
- `README.md`, `CONTRIBUTING.md`, `SECURITY.md` and `brand/README.md`
- `site/index.html`, `site/footer.html` and `site/llms.txt`
- `site/status.html`, `site/works-with.html`, `site/check.html` and `site/readings.html`, with the examples in `site/readings.json`
- The drawings in `site/` (`connect`, `connecting`, `lost-sample`, `resuming` and `frame.svg`), and the text that describes each in `SPEC.md`
- `examples/`, with the comments in the Arduino sketch
- `guides/`, with the comments in their sketches and scripts. The tests run that code, the sketches on a pretend ESP32 in `test/arduino/`. A new guide also goes in `GUIDES` in `tools/site.mjs`
- `schema/line.schema.json`, `registry.json` and `oet.d.mts`, with their descriptions
- `arduino/` and `starter/`, with their READMEs, `starter/AGENTS.md` and `starter/HARDWARE.md`
- `.github/`, for the issue forms and the pull request checklist

Examples that were there before a new rule have to follow it too. The tests check that the examples are valid. They can't tell whether the words are true, so passing tests don't replace the reading.

## License

Your contribution is under the [Apache License 2.0](LICENSE), as its section 5 says. There's nothing to sign.

## Versions

The version is the format's, in each description's `oet`. Before 1.0 any 0.x can break the one before. From 1.0, a second-number change only adds, and older readers keep working. The maintainers decide what goes in, and say why in the issue.
