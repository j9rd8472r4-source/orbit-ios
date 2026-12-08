# Dispatch

A personal, ad-free mail and calendar client for existing Outlook.com and Gmail accounts, for Windows and iPhone.
Mail stays with the provider; Dispatch is a client, not a mail server. Planning package: [docs/handover](docs/handover).

## Layout

| Path | What |
|---|---|
| `app/src/core` | Shared engine: model, cache (`store.ts`), sync + outbox (`engine.ts`), Gmail / Graph / mock adapters, OAuth (PKCE), MIME, search, HTML sanitiser |
| `app/src/ui` | Shared UI: `desktop/` (Windows three-pane), `mobile/` (iPhone), `shared/` (reader, composer, platform bridge) |
| `app/test` | Vitest suite (`npm test`) |
| `windows/src-tauri` | Windows host (Tauri 2, Rust): HTTP, Credential Manager, loopback sign-in, notifications |
| `ios` | iPhone host (Swift, XcodeGen): URLSession, Keychain, ASWebAuthenticationSession, file cache |
| `tools/set-version.mjs` | Writes `VERSION` into every manifest |
| `tools/windows/Update-Dispatch.ps1` | PC updater: saves every IPA, installs the newest Windows build, repoints the desktop shortcut |
| `docs/` | Decisions (ADR), status and limitations, account setup, rollback |

## Develop

```
cd Dispatch/app
npm ci
npm test          # engine + adapters
npm run dev       # browser preview (demo mailbox; ?layout=mobile for the iPhone layout)
```

## Release

1. Bump `Dispatch/VERSION`, add a `## <version>` section to `CHANGELOG.md`.
2. Push. `.github/workflows/dispatch.yml` tests, builds Windows (ARM64 + x64) and the iPhone IPA, and publishes release `dispatch-v<version>`.
3. The PC's scheduled updater (every 30 minutes) downloads it. Rollback: [docs/ROLLBACK.md](docs/ROLLBACK.md).

## iPhone install

The IPA is unsigned. Install it with Sideloadly using your Apple ID (Developer Mode on, trust the profile under
VPN & Device Management). Free Apple IDs need a reinstall every 7 days. Bundle id: `app.dispatch.mail`.
