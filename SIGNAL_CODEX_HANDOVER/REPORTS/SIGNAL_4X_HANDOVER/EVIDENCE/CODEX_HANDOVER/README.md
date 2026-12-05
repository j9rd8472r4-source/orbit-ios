> Archived from CODEX_HANDOVER. For shipped version 4.4, see [Start here](../../START_HERE.md). Links have been adjusted for this copy.

# Signal 4.0: Codex handover (start here)

Updated 2026-12-04 after checking the foundation build and handover against the checkout and local IPAs.

## Where things are
| What | Path |
|---|---|
| **Open this folder in Codex** | `C:\Projects\SoftwareProjects\Orbit\signal4\Signal-4.0` (git, branch `signal-4.0`) |
| Pristine NouTube clone (read only) | `C:\Projects\SoftwareProjects\Orbit\signal4\NouTube-upstream` |
| Built IPAs | `C:\Projects\SoftwareProjects\Orbit\builds\SIGNALbuilds\` (`Signal-4.0.ipa`, plus fallbacks `Signal-3.7.ipa` to `Signal-3.9.ipa`) |
| Signal 3.x source (fallback, do not edit) | `C:\Projects\SoftwareProjects\Orbit\ios` and `C:\Projects\SoftwareProjects\Orbit\orbit-app` |
| Signal 3.x history and rules | `C:\Projects\SoftwareProjects\Orbit\AI_HANDOFF.md` (section 3 = versions, rule 9 = playback/bot-check history) |
| Cloud build | GitHub `j9rd8472r4-source/orbit-ios`, branch `signal-4.0`, workflow `.github/workflows/signal-ios.yml` |

`signal4\` sits inside the Orbit git repo but is excluded through `Orbit\.git\info\exclude`. It is not part of the Orbit repo.

## Reading order
1. `STATUS.md`: what is done, what is untested, what comes next.
2. `DECISIONS.md`: why Signal is moving to NouTube, decisions already made, and two open conflicts.
3. `BUILD.md`: how to build, package, sideload and test.
4. `ARCHITECTURE.md`: how NouTube is structured and where changes go.
5. `DESIGN_REFERENCES.md`: where the Dark Aerospace design and the 3.9 features are documented (for roadmap steps 3 and 4).
6. [HISTORY.md](HISTORY.md) records the complete shipped delta from NouTube.
7. [TEST_LOG.md](TEST_LOG.md) contains the iPhone test matrix and baseline observations.

## Resume from Phase 2

1. Open the Signal 4.0 checkout above. Confirm the branch and inspect the working tree with git status. The verified IPA was built from a2e2cf7. The local handover is newer.
2. Use the installed build 400 and TEST_LOG.md to establish the baseline. Capture cold-start timings first, then playback, ads, account state and network handoffs. Use the 3.9 IPA for a matched comparison where available.
3. Capture reproducible failures and exact visible errors. Use ARCHITECTURE.md to trace the responsible component, then record the evidence and remaining uncertainty in STATUS.md.
4. Apply the Phase 2 exit criteria before starting Dark Aerospace. Compare 3.9 features against NouTube before proposing ports. Follow BUILD.md when a new binary is needed.

