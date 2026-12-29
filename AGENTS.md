# Instructions for coding agents

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Its rules apply to you too.

After a change to the format or any technical detail, such as a field, unit, number, rule, name or behaviour, do all of this before you call the work done:

1. Read every file under ["What to check after a change"](CONTRIBUTING.md#what-to-check-after-a-change) from start to end, and fix what is no longer true.
2. Add a line to `CHANGELOG.md` under "Unreleased".
3. Run `npm run check`, then `npm run site`, and look at the pages that changed.
4. Say what you checked, what you fixed and what you could not confirm.

## Release the Arduino library

Arduino's Library Manager offers only what is released in [the library's own repository](https://github.com/openenginetelemetry/open-engine-telemetry-arduino). A change merged here doesn't reach Arduino users until you do this.

Release when a change in `arduino/` matters to people who use the library: a fix, a new feature, or a new version of the format. Wording alone can wait for the next release.

1. In the pull request with the change, raise the version in both `arduino/library.properties` and `arduino/library.json`. They have to match. Raise the last number for a fix, and the middle one for a new feature or for a change that breaks sketches.
2. Once it is merged, run `npm run release` on `main`. Send `_release/arduino` and `_release/starter` to their own repositories, as a pull request to each. The starter holds a copy of the library.
3. Once those are merged, and a maintainer has said yes to the release, publish a GitHub release in the library's repository. Its tag is the version alone, such as `0.1.1`, and its notes say what changed.
4. Arduino picks it up by itself, usually within a day. Check that the new version is in the Library Manager. If it isn't, read the [indexer's log](http://downloads.arduino.cc/libraries/logs/github.com/openenginetelemetry/open-engine-telemetry-arduino/).

Never move or reuse a tag. If a release is wrong, fix it in a new version.
