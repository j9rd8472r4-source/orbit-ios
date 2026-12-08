# Approved roadmap, verification and acceptance

User-approved four-phase plan, 7 December 2026. This replaces the earlier eight-stage proposal. Do not add standalone feasibility, design, calendar or testing phases. Build small working vertical slices within the four phases. Record build artefacts, design decisions, tests and limitations at each phase. Maintain a stable branch; keep official clients available as fallback. No fake API implementations shipped as working sync.

## Phase 1 — Core email functionality
Develop the shared email engine, initially using Windows for development and debugging, followed immediately by iPhone integration. Do not complete the entire Windows product before starting iPhone.

- Verify Microsoft and Google account permissions, OAuth, platform build/signing feasibility and native push feasibility early. Compare mature libraries/stacks and hosting constraints as part of this phase, not a separate phase.
- Implement provider adapters, secure credentials, local cache, initial historical mailbox retrieval and incremental synchronisation.
- Implement two-way sync of emails, read/unread status, drafts, flags/stars, folders/labels, sent mail and attachments, respecting provider differences.
- Implement basic inbox, reader, composing, sending, replying, forwarding, search, multiple accounts, unified inbox and offline caching/reconciliation.
- Use synthetic fixtures and test accounts first, read-only before writes. Validate both device directions and official webmail.

**Exit gate:** Two testable applications with basic interfaces and reliable cross-device mail synchronisation; no unexplained data loss or duplicate sends. Document permission or signing blockers explicitly.

## Phase 2 — Interface and feature completion
Develop both dedicated interfaces in parallel on the established engine.

- Implement the Outlook-inspired iPhone screens from the reference images and wireframes, and the proposed resizable Windows desktop layout with keyboard navigation.
- Complete message viewer, rich composer, account switching, drawer/folders, search, filters, contextual menus, gestures, floating navigation, settings and smooth animations.
- Integrate Outlook and Google calendars: account selection, day/week/month/agenda, event creation/editing, invitations, recurrence, time zones and reminder settings.
- Integrate files and contacts, app tab ordering and customisation as described in the requirements.

**Exit gate:** Both applications visually polished and feature-complete for foreground use, with working calendar and mail across devices; background delivery is completed in Phase 3. Desktop layout and exact visual choices remain proposals until approved.

## Phase 3 — Background functionality
Implement platform-specific background integration without unnecessarily duplicating shared business logic.

- Instant or near-real-time email push notifications, calendar reminders, unread badges where supported, per-account notification controls and deep links.
- Background sync within operating-system limits, relay subscription renewal, recovery from missed events, reconnects, restarts and expired authentication.
- Synchronise app-specific preferences where practical, without overwriting provider mailbox data.
- Resolve iPhone signing and notification infrastructure constraints. Evaluate no-subscription alternatives if necessary; do not silently substitute polling or claim full push parity without physical-device evidence. No paid services without approval.

**Exit gate:** Both applications operate independently of each other and Outlook; demonstrate locked-iPhone notification delivery with laptop switched off, and Windows background notifications. If native push or another requirement is blocked, report it and obtain a decision before treating the phase as complete.

## Phase 4 — Optimisation and final release
- Profile and optimise cold startup, response times, RAM, CPU, storage, battery, network usage and large-mailbox performance.
- Stress-test cross-device sync, offline reconciliation, concurrent drafts, send recovery, calendar recurrence, account isolation and security.
- Refine animations, accessibility and remaining visual inconsistencies; resolve bugs and undertake a real-world daily-driver trial.
- Produce stable Windows and iPhone release builds; document installation, signing, setup, recovery and known limitations.

**Exit gate:** Both applications are demonstrably stable, lightweight daily-driver candidates. Keep official clients as fallback until the user confirms replacement is satisfactory.

## Standing development rules
- One project/repository, shared email/calendar engine and data contracts wherever practical, with dedicated Windows and iPhone interfaces and platform-specific integrations. The exact technology stack remains a technical decision to validate; do not assume all code can be shared.
- Both platforms progress together. Produce a testable Windows build and iPhone IPA (with signing/install instructions) at the end of every phase. Validate on physical devices, including cross-device operation, before advancing either platform. Report blockers honestly instead of inventing passing tests.
- Security, reliability, performance and testing apply throughout, not just Phase 4. Fix critical issues before advancing and preserve previously working functionality.
- No subscriptions, ads or paid infrastructure without approval. No unnecessary scope or phase expansion. Feasibility and architectural decisions are integrated into Phase 1.

## Test matrix (minimum)
Use disposable mail/calendar accounts first; synthetic data for unit/UI fixtures. Repeat for Outlook and Gmail, both device directions, plus webmail. Account permissions and provider feature gaps must be reported independently.

- Existing history: compare counts where provider semantics match, sample oldest/newest and nested folders/labels; verify no duplicate rows after repeated delta/history sync. Resume interrupted backfill without losing cursor or pending mutations.
- Read/flag/move/archive: change iPhone → check webmail and Windows; change Windows → check iPhone and webmail; reverse externally. Test same subject in different accounts and Gmail multi-label behaviour. No cross-account writes.
- Draft: create on laptop; verify on phone; edit and attach file on phone; verify on laptop/webmail; test simultaneous edits, offline edits, closing app and restart. Preserve conflicts. Send only to an explicit test recipient; test network failure during send, restart and ensure no automatic duplicates.
- Mail detail: HTML with inline images, malformed MIME, non-Latin/RTL text, large threads, attachments, external links, tracking images and suspicious HTML. No executable content or unintended network access.
- Offline: cached read, queued flags/moves/drafts; connection loss, provider rejection, backoff, reconnect; no permanent deletion due to local cache. Revoke access and reauthenticate; expired cursors and rate limiting; disconnect account clears local tokens and selected cache safely.
- Calendar: create/edit/delete test events both directions, all-day, overlapping calendars, DST (Australia/Melbourne and other zones), recurring single-instance changes, series, attendee invitation/RSVP; verify no unintended duplicate invitations.
- Notifications: send test email with iPhone locked and app backgrounded/not running and laptop off. Verify delivery and correct account, badge and deep link; test no duplicates, missed event recovery, renewal, delayed push, network outage and Focus settings. Compare 30+ deliveries across both providers; report median/p95 and failures, not just a best case. Native and PWA alternatives evaluated separately.
- UI: screen-by-screen comparison against reference, keyboard/drawer/toolbar, no blocked bottom rows, navigation restoration, accessibility (VoiceOver, Windows keyboard, scaling, contrast, Reduce Motion). Compare desktop with proposed layout, not a nonexistent approved mockup.

## Proposed performance targets (measure, don't promise)
| Metric | Initial target |
|---|---|
| Cold launch to usable cached inbox | ≤ 2 s on actual devices |
| Cached folder/tab switch | ≤ 200 ms |
| Cached email open | ≤ 300 ms, excluding remote assets |
| Local search first results | ≤ 300 ms |
| User mutation visible locally | ≤ 100 ms; clearly mark pending |
| Active-client sync convergence | Aim ≤ 5–10 s under healthy network, report provider variability |
| Push arrival | Aim median ≤ 5 s and p95 ≤ 15 s under healthy network; no guarantee |
| Scrolling | Smooth at native refresh rate; report frame timing, RAM, CPU, startup and storage |

Record device, network, mailbox size, cold/warm state, sample count, p50/p95 and failure modes. Establish baselines before optimisation. Profile idle battery/network use. A stable slow operation with clear progress is preferable to unsafe data mutations.

## Open decisions for user / project owner
App name/branding, desktop design and platform stack; exact account access permissions; whether native push membership is acceptable or a companion web push is acceptable; hosting and any costs; local archives; which provider-specific features require exact parity; design density/theme; calendar/file/contact depth. Resolve technical blockers first; seek design approval only when decisions materially change the experience.
