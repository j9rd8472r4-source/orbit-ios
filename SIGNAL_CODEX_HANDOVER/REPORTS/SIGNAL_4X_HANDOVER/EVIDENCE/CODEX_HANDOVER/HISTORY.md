> Archived from CODEX_HANDOVER. For shipped version 4.4, see [Start here](../../START_HERE.md). Links have been adjusted for this copy.

# Change inventory

The pristine sibling checkout is at `d623235eed0224f0221beec2a31ed722398abe75` (desktop 0.3.5 tag-era commit, mobile package 0.7.11, upstream iOS app version 0.7.6). The successful Signal build is `a2e2cf7`. `7a8aaad` added the original handover locally after that build.

| Change | Scope |
|---|---|
| `app.config.ts` | Changed Expo display name from NouTube to Signal, which also gives the generated iOS app, workspace and scheme their name. Replaced iOS bundle ID `jp.nonbili.noutube` with `app.signal.noutube`. Set iOS version 4.0 and build 400 directly, removed the upstream Apple team setting, and removed unused imports of the upstream iOS version and build number. |
| `.github/workflows/signal-ios.yml` | Added the GitHub-hosted Mac build and unsigned IPA packaging workflow. |
| `SIGNAL.md` | Added the upstream attribution, change summary and corresponding source pointer. |
| `AGENTS.md` and `CODEX_HANDOVER/` | Added agent guidance and handover documentation. This handover audit revises those docs. |

Inspect the exact shipped delta from the 4.0 checkout.

```powershell
git diff --name-status d623235..a2e2cf7
git diff d623235..a2e2cf7
git diff --name-status d623235
git log --oneline d623235..HEAD
```

The stock NouTube view, playback, account, ad filtering and content injection shipped from the pinned upstream source. The original Signal 3.x network stack and UI are in the sibling Orbit project and were outside the shipped delta.


