# ADR-001: Shared TypeScript engine with native hosts (Tauri on Windows, Swift on iPhone)

Status: accepted for Phase 1 (7 Dec 2026). Revisit at the Phase 1 gate with measured numbers.

## Context
The handover asks for one shared mail engine where practical, dedicated Windows and iPhone interfaces, low resource use,
privacy, and testable builds of both platforms at every phase gate. Constraints found:
- The only Mac available is GitHub's hosted macOS runner (the repo already builds unsigned IPAs there for Sideloadly).
  Day-to-day development happens on Linux/Windows, so iOS code that can only be checked on a Mac must stay small.
- The Windows PC is ARM64 (Windows on ARM): the Windows build must be native ARM64, with x64 as a second build.
- No paid services, no client secrets in binaries, tokens in OS credential stores.

## Options considered
1. Fully native twice (Swift/SwiftUI + WinUI 3/C#): best native feel, but two engines (sync, outbox, MIME, conflict
   handling) to write and keep identical, and every iOS change needs a cloud Mac round trip. Rejected for Phase 1.
2. Cross-platform UI framework (Flutter, .NET MAUI): one codebase, but heavy toolchains, weaker HTML mail rendering
   integration, and the same cloud-Mac loop for iOS. Rejected.
3. Electron on Windows + web view on iPhone: shared code, but ~150 MB installs and ~300 MB RAM on Windows. Rejected on
   resource use.
4. **Shared TypeScript engine and UI in the system web view (WebView2 / WKWebView), thin native hosts.** Chosen.

## Decision
- Engine (`app/src/core`): provider adapters, cache, sync, outbox, search. Pure TypeScript, unit-tested on any machine
  with synthetic fixtures and simulated HTTP.
- UI (`app/src/ui`): separate desktop and iPhone layouts over the same engine (not a stretched phone UI).
- Windows host: Tauri 2 (Rust). ~10 MB, uses the system WebView2, native ARM64. Rust handles provider HTTP (allow-listed
  hosts only), Windows Credential Manager, loopback OAuth redirect, notifications.
- iPhone host: small Swift app (XcodeGen) with WKWebView, URLSession, Keychain, ASWebAuthenticationSession, and a
  file-protected cache.
- Native-feel work (sheets, haptics, native keyboard behaviour, background refresh, push) moves into the Swift host in
  Phases 2–3 where the web view can't match it.

## Consequences
- One engine, one test suite, both platforms always on the same logic. A fix ships to both.
- Mail HTML renders in a sandboxed iframe (no scripts, CSP blocks network) inside the web view.
- iPhone cache is JSON files per table for Phase 1; large mailboxes need SQLite (planned for Phase 4 optimisation,
  same bridge API). Windows uses IndexedDB.
- Risks to measure at the gate: cold start ≤ 2 s, list scrolling smoothness on iPhone, RAM on Windows.
