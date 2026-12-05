# Signal 4.4 handover for Claude Code

**Handover date:** 5 December 2026, Melbourne. **Released baseline:** Signal 4.4, iOS build 404. **Next release:** Signal 4.5, build 405, after the independent architecture review. This package supplies evidence and source navigation. It adds no runtime changes.

**Start from the shipped commit** [`a4bf7fc3ce7c6e6e9c5a3dfe5d14722f538d87cd`](https://github.com/j9rd8472r4-source/orbit-ios/tree/a4bf7fc3ce7c6e6e9c5a3dfe5d14722f538d87cd). The Windows checkout has a dirty tree, an older local HEAD, and three preload files that differ from the release. Keep it as a reference and make a clean checkout or worktree for review. See [Build and deployment](06_BUILD_AND_DEPLOYMENT.md).

| Read | What it contains |
| --- | --- |
| [1. Project background](01_PROJECT_BACKGROUND.md) | Why the original fast architecture was replaced, roadmap, product constraints and visual design references |
| [2. Development history](02_DEVELOPMENT_HISTORY.md) | What shipped in each release, which experiments ran, decisions and links to exact commits and IPAs |
| [3. Real-world performance](03_REAL_WORLD_PERFORMANCE.md) | The user's 4.4 observations, both recording timelines, and hypotheses to test |
| [4. Playback architecture](04_PLAYBACK_ARCHITECTURE.md) | Sequence and state diagrams, exact entry points, WebKit lifecycle, routing and preload behavior |
| [5. Diagnostics and experiments](05_DIAGNOSTICS_AND_NEXT_RELEASE.md) | Export format, safeguards, experiment design and iPhone measurement matrix |
| [6. Build and deployment](06_BUILD_AND_DEPLOYMENT.md) | Clean baseline, build commands, artifacts, verification, installer and authorization |
| [Full 4.4 vs 4.3 benchmark report](EVIDENCE/PERFORMANCE_4.4_VS_4.3.md) | Full previous report, measured values, estimates and device gaps |
| [Evidence index](EVIDENCE/README.md) | Earlier reports, diagnostic sample, test results and recording availability |

**Primary objective:** reduce tap-to-first-visible-frame time on the first playback after a cold launch, on warm but unprepared taps, and across rapid consecutive selections. The user reports that 4.4 remains extremely slow outside some recommendation transitions. Review the app on the shipped source, quantify the actual playback stages, then decide how far to take supported preparation, pooling, player reuse, or route simplification. The release is an opportunity to revisit the architecture rather than inherit 4.4's tuning as a requirement.

Keep NouTube's site-mediated playback, ad-free acceptance, the existing 4.x install identity and the 3.9 fallback. Existing restrictions must stop work for the affected route. Retain the ordinary-playback path and document the impact on network, data, memory, and playback quality. Leave the design phase pending.
