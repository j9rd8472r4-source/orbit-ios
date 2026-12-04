# Signal 4.0 (based on NouTube)

Signal 4.0 is a modified build of [NouTube](https://github.com/nonbili/NouTube) by Nonbili,
licensed under the GNU Affero General Public License v3 (see `LICENSE`). All upstream copyright
notices are kept.

Changes from upstream (branch `signal-4.0`, based on upstream `d623235`):

- `app.config.ts`: app name "Signal", iOS bundle id `app.signal.noutube`, iOS version 4.0 (build 400),
  no Apple team id (the IPA is unsigned and signed at install time).
- `.github/workflows/signal-ios.yml`: builds the unsigned IPA on a cloud Mac.
- This file.

Complete corresponding source: https://github.com/j9rd8472r4-source/orbit-ios/tree/signal-4.0
