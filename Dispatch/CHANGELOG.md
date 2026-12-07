# Dispatch changelog

Versions follow `Dispatch/VERSION`. Each version is a GitHub release `dispatch-v<version>` with the Windows builds
(ARM64 and x64, installer and portable), the unsigned iPhone IPA and `SHA256SUMS.txt`.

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
