# Evidence index

| File | Provenance and purpose |
| --- | --- |
| [Full 4.4 versus 4.3 benchmark](PERFORMANCE_4.4_VS_4.3.md) | Complete delivered benchmark report, including all reported measurements and estimates, and the balanced replicate data |
| [Artifact manifest](ARTIFACTS.md) | Verified IPA locations and checksums |
| [Recording provenance](RECORDINGS.md) | Private recording locations and reported timeline, no exported footage |
| [Synthetic schema-4 diagnostic](diagnostics-schema4.synthetic.json) | Example only; no real device, account or media data |
| [Original evidence inventory](CODEX_HANDOVER/README.md) | Archived Windows handover available before this package |
| [Original architecture](CODEX_HANDOVER/ARCHITECTURE.md), [Build](CODEX_HANDOVER/BUILD.md), [Decisions](CODEX_HANDOVER/DECISIONS.md), [Design](CODEX_HANDOVER/DESIGN_REFERENCES.md), [History](CODEX_HANDOVER/HISTORY.md), [Status](CODEX_HANDOVER/STATUS.md) | Historical snapshots preserved for background; use the current numbered documents for release 4.4 |
| [Phase 2A](CODEX_HANDOVER/PHASE_2A.md), [4.2 performance](CODEX_HANDOVER/PERFORMANCE_4.2.md), [4.3 performance](CODEX_HANDOVER/PERFORMANCE_4.3.md), [Device test log](CODEX_HANDOVER/TEST_LOG.md) | Prior measurements, timing scope, test evidence and known failures |

## 4.4 release validation

- [Final Mac job](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47457351643/job/145474061679) ran 10 tests with zero failures and successfully built, packaged and uploaded the iPhone Release. The job printed version 4.4, build 404, bundle identifier `app.signal.noutube`, ARM64 Mach-O, clean IPA ZIP validation and the SHA-256 in the manifest.
- The first 4.4 run stopped on an outdated test expectation after adding the `mediaLoad` stage. The expectation was corrected, and the final job includes the passing assertion and preload sanitization checks. This was an automated-test mismatch, rather than a device regression result.
- Controlled media/bridge checks exercised insufficient buffering, matching and mismatching selection, consumed and expired tap tokens, evicted buffer, access-challenge cancellation, resource budget, actual frame versus playing proxy, and continuous playback. These were synthetic/integration checks. No 4.4 iPhone diagnostics export accompanies this package.
