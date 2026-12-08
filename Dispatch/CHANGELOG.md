# Dispatch changelog

Versions follow `Dispatch/VERSION`. Each version is a GitHub release `dispatch-v<version>` with the Windows builds
(ARM64 and x64, installer and portable), the unsigned iPhone IPA and `SHA256SUMS.txt`.

## 0.3.0
Google sign-in built in.
- Dispatch's Google app registration (project "Dispatch Mail", Testing mode) is built into the Windows app and the
  iPhone app, so "Add Gmail / Google account" works. On Windows the Google desktop client secret is entered once in
  Settings (kept on the PC, never in the code); Dispatch says so if it's missing.
- Settings is reachable from the welcome screen (no need to open the demo mailbox first).
- Microsoft sign-in still waits on an Azure directory for the app registration.

## 0.2.0
iCloud and most other email providers (IMAP + SMTP).
- "Add iCloud / other email" on both platforms: email address plus app-specific password. Servers are filled in
  automatically from built-in presets (iCloud, Yahoo, AOL, Fastmail, Zoho, GMX, Mail.com, Yandex, Gmail via app
  password), then Thunderbird's public ISP database, then common host names; all editable under "Server settings".
- Both incoming and outgoing servers are checked before the account is saved. Passwords go to Windows Credential
  Manager / the iPhone Keychain and are only ever sent over TLS (STARTTLS is required on plain ports).
- Native socket bridge (Rust on Windows, CFStream on iPhone) with a shared IMAP client (UIDPLUS, MOVE, CONDSTORE,
  SPECIAL-USE), SMTP sender and MIME parser.
- Two-way sync: new mail, read/flag changes and deletions from webmail or other apps; read, flag, archive, delete,
  move, drafts and send from Dispatch. Sent copies are filed once (no duplicates when the server files its own).
  A send interrupted after hand-off is never resent blindly, same as Gmail/Outlook.
- Outlook.com/Hotmail addresses are pointed to the Microsoft sign-in (Microsoft no longer accepts passwords there).
- 48 automated tests, including end-to-end runs against a simulated IMAP/SMTP server.

## 0.1.0
Phase 1, first testable builds (foundation slice).
- Shared mail engine (TypeScript, runs inside both apps): local cache with transactional writes, resumable newest-first
  backfill, incremental sync (Gmail history / Graph per-folder delta), durable outbox with optimistic changes, undo,
  per-account ordering, backoff with Retry-After, revert on permanent failure.
- Safe sending: a correlation header on every send; an ambiguous send is checked against Sent and is never resent automatically.
- Gmail adapter (labels kept as labels, categories for Focused/Other) and Microsoft Graph adapter (immutable ids, folders,
  native Focused/Other, categories, mentions). Both written against the official REST APIs; not yet tested against live
  accounts (needs the app registrations, see docs/SETUP-ACCOUNTS.md).
- Reader with HTML sanitising, remote images blocked by default, link confirmation, inline images, attachments.
- Composer: To/Cc/Bcc, sending account, rich text basics, attachments, autosaved drafts, reply/reply all/forward.
- Windows: three-pane layout, reading pane right/bottom/hidden, Outlook-style keyboard shortcuts, status bar.
- iPhone: inbox with Focused/Other and filter popover, account drawer, swipe actions, pull to refresh, search screen,
  reader, full-screen composer, floating dock.
- Demo mailbox (synthetic data) on both platforms, for trying the interface before accounts are connected.
- 31 automated tests (engine, adapters with simulated HTTP, MIME, search, sanitiser).
