# Proposed architecture and feasibility

## Architecture decision to validate first
```
 Microsoft Graph (Outlook mail/calendar/contacts)   Google Gmail / Calendar / People
                   ↕                                      ↕
        provider adapters + OAuth + normalised domain interfaces
                   ↕                                      ↕
       iPhone cache / outbox / UI              Windows cache / outbox / UI
                   ↖                                      ↗
       optional minimal shared app preferences / notification relay
                Graph webhooks + Gmail Pub/Sub → relay → APNs / Web Push
```
Each client can communicate directly with providers. The relay is not the primary mail store and the Windows laptop is not a server dependency. Provider-side objects remain authoritative for supported fields. Compare direct device access plus minimal relay against a central sync service; document privacy, token ownership, operating costs and failure modes. Prefer direct access unless concrete tests justify centralisation. No need for a new mail server or scraping Outlook/Gmail. Use stable production API versions.

## Stack options (not approved)
- iPhone: native Swift/SwiftUI with UIKit where needed (rich text, mail HTML renderer); investigate native tab/drawer interactions. Requires Xcode/macOS build environment, local or CI, and actual iPhone signing/deployment. Existing Windows development environment alone cannot compile iOS natively.
- Windows: compare WinUI 3/.NET, Avalonia, or lightweight Tauri UI against actual startup/RAM/HTML rendering/accessibility. Cross-platform shared UI (Flutter, .NET MAUI, etc.) is a legitimate alternative if it achieves native interaction quality and signing is workable. Select on evidence, not preference alone.
- Share domain schemas, adapter contracts, fixtures and conformance tests; share actual code only when practical. SQLite with transactional writes and full-text search where appropriate. Protect cache via OS data protection/encryption; secure token storage in Keychain and Windows protected credential storage. Store attachment cache separately with expiry and controls.
- Evaluate maintained open-source email components for MIME parsing, HTML rendering, rich editor, OAuth, search. Check licences, active maintenance, dependency/security footprint, iOS compatibility; avoid inheriting a large app merely for one library. Do not adopt abandoned or proprietary code without permission.

## Account access — early blockers
Microsoft: register app for personal Microsoft accounts (and work/school if needed), delegated OAuth authorization-code flow with PKCE, system browser and correct redirect URIs. Start read-only, then request appropriate write/send/calendar/contact permissions incrementally. Do not embed client secrets in distributed binaries.
Google: separate Google Cloud OAuth registration/clients as appropriate; enable Gmail, Calendar and People APIs if needed. Least privilege. Personal-use exception to verification may apply, but Workspace administrators may block scopes and unverified clients. External OAuth projects in Testing can issue seven-day refresh tokens for mail/calendar scopes; validate a legitimate sustainable configuration. University account sign-in does not guarantee access. Never bypass admin policies; offer supported alternatives or partial features.

## Synchronisation engine
- Distinguish `accountId + providerId` (and provider mailbox) as identity, not subject or sender. Preserve provider metadata in addition to normalised fields. Graph: request immutable IDs where available; track folder/message deltas independently; handle pagination, moves, expired tokens and reconciliation. Gmail: messages/threads/labels/drafts, initial list/get then history.list with saved history ID; full sync if history ID expired. Gmail drafts have draft IDs and replaceable message IDs. Use explicit provider mapping; never treat Gmail multi-label messages as Outlook-style single-folder items.
- Sync read/unread, flags/stars, categories/labels, drafts, sent, archive/trash, attachment metadata. Provider capabilities matrix: pins, flag due dates, focused inbox, rules, favourites, scheduled send, snooze and categories may not have portable APIs. Mark app-local features clearly and sync custom metadata between our clients only if shared store exists; don't silently change official webmail semantics. Distinguish unsupported vs not yet implemented.
- Initial sync read-only and resumable; page newest-first where supported and background index older history, show actual backfill progress. Never erase remote messages to resolve local cache discrepancies. Separate account/folder sync cursors, transactional updates, deletion tombstones and idempotent event processing. Respect 429 Retry-After, exponential backoff with jitter, network changes and API quotas.
- Local optimistic changes with durable outbox; use explicit pending/failed UI, account-scoped mutations, version/change checks where possible. For simultaneous draft edits preserve both versions rather than silently overwriting text. Reconcile folder moves and send state. Never blindly retry an ambiguous send after timeout: check provider sent/draft state, use correlation IDs where supported, surface uncertainty for manual resolution. No unsupported exactly-once delivery guarantee.
- Attachments on demand; MIME/inline CID images, HTML and plain text, filenames and size limits; safe file preview, cancellation, upload sessions where applicable. No remote scripts or automatic external fetches from email HTML. Never log message contents, tokens or recipient identifiers by default.
- Calendar: Graph calendar APIs and Google Calendar incremental sync. Preserve recurrence, exceptions, attendee responses, original zones, UTC offsets, all-day dates and ownership. API-specific permissions and recurrence constraints need testing. Contacts via supported Graph/Google People resources; use recent correspondents as a distinct local view.

## Ordinary push notifications
```
 New mail → provider mailbox change event → authenticated hosted receiver
          → durable queue / dedupe / fetch minimal event metadata
          → Apple APNs → locked iPhone (native push)
                       ↘ optional Windows notification while supported client/agent online
```
Microsoft Graph subscriptions with HTTPS endpoint validation, client-state verification and renewals before expiry. Gmail watch + Cloud Pub/Sub with authenticated delivery, renew at least every seven days (prefer daily), reconcile via history cursor. Acknowledge events promptly after durable queueing, retry safely, detect expired subscriptions and dropped/out-of-order events. Sync on launch/resume regardless of notifications. A push is a signal, not an authoritative message or guarantee of delivery time. Avoid duplicate alerts for read/status changes, existing mail on initial sync or repeated events.

APNs: confirm real signing profile contains push entitlement, token registration works on physical iPhone, server auth key and topic are valid. Free personal signing generally cannot provision native push; paid developer membership may be necessary. Do not assume sideloading bypasses entitlements. Native app remains the target. A Home Screen-installed web app can receive Web Push on modern iOS; test optional companion notification-only PWA with a deep link to native app as a zero-Apple-membership alternative. It may show a different notification identity and linking into native app is not guaranteed; get approval before adopting. Do not replace the native mail app with a PWA by default. Another fallback is leaving official mail app for alerts only; not full independent parity. Background fetch is opportunistic, not instant. Lock screen/Focus/OS settings can suppress or delay notifications.

For relay hosting: compare free-tier always-reachable HTTPS serverless + durable storage/queue and scheduled renewal against low-cost hosting. Check limits, quotas, sleeping services, billing triggers, timeouts, OAuth renewal and privacy. Use no paid plan without explicit approval. Keep secrets encrypted and server-side, store only necessary refresh tokens/metadata, protect endpoints, allow revocation/deletion. Prefer generic notification content by default; optional sender/subject only with consent. Do not store full mailbox centrally for push alone. Actual zero cost is unverified.
