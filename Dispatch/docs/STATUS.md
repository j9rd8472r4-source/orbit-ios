# Status against the approved roadmap

## Phase 1: Core email functionality (in progress)

| Item | State |
|---|---|
| Stack and feasibility decision | Done: [ADR-001](ADR-001-stack.md) |
| Shared engine: cache, backfill, incremental sync, outbox, conflicts, safe send | Done, 31 automated tests on synthetic data |
| iCloud / standard IMAP + SMTP accounts (0.2.0) | Done; tested end to end against a simulated IMAP/SMTP server. Live iCloud test pending on device |
| Gmail and Microsoft Graph adapters | Written against the official REST APIs; tested with simulated HTTP only |
| Secure credentials (Credential Manager / Keychain), OAuth PKCE, system browser | Written; untested live |
| Windows app (ARM64 + x64), iPhone IPA | Built by CI on every push, published as releases |
| Inbox, reader, composer, reply/forward, search, multiple accounts, unified inbox | Done in both UIs (demo mailbox) |
| Live account tests (read-only first, then writes, both directions + webmail) | **Blocked**: needs the app registrations in [SETUP-ACCOUNTS](SETUP-ACCOUNTS.md) |
| Physical iPhone install and test | Pending: Sideloadly install of the IPA |

Phase 1 exit gate is not met until live two-way sync has been verified on both devices against real test accounts.

## Known limitations (honest list)
- Live Gmail/Graph behaviour is unverified until the app registrations exist. iCloud/IMAP can be tested now with an app-specific password.
- IMAP accounts sync while the app is open (no IMAP IDLE push yet); search covers Inbox, Sent and Archive on the server.
- No background sync or notifications yet (Phase 3). The apps sync while open (every 60 s, on focus, on reconnect).
- Calendar, Files and Contacts screens are placeholders (Phase 2).
- Pins are app-local (neither provider has a public pin API) and are marked "this app only".
- Graph attachments over 3 MB need upload sessions (not yet implemented; the app says so instead of failing silently).
- Scheduled send and undo send: not implemented (no fake versions).
- iPhone cache is JSON files; large mailboxes will need SQLite (Phase 4).
