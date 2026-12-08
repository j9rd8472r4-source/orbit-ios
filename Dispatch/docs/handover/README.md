# Personal mail + calendar client — Codex handover
Prepared 7 December 2026. Working project name: undecided. This is a planning package, not application source code.

## Start here
1. Read `01_CODEX_PROMPT.md` (copy/paste into a new Codex project).
2. Read `02_REQUIREMENTS.md` and `03_UI_SPEC.md`; inspect the small images in `references/` alongside the diagrams in `04_WIREFRAMES.md`.
3. Read `05_ARCHITECTURE.md`, `06_ROADMAP_TESTS.md`, and `07_OFFICIAL_DOCS.md`.
4. Follow the approved four-phase roadmap in `06_ROADMAP_TESTS.md`. Start Phase 1 with feasibility checks and synthetic test data; do not touch real mail until the relevant test gates are met.

## Decision status
- **User requirements:** personal Outlook replacement, Windows + iPhone, existing Outlook and Gmail accounts, complete two-way mailbox sync, normal app notifications, no ads, avoid recurring subscriptions, familiar Outlook-inspired layout. Screenshots indicate mail, calendar, files, contacts, account drawer, search, filters and composition are important reference surfaces.
- **Reference, not frozen:** screenshots are the desired approximate mobile layout. They are not an instruction to copy Microsoft trademarks or every pixel, nor final approval of every control, spacing or animation.
- **Approved development plan:** four phases (core email, interface and feature completion, background functionality, optimisation and final release); Windows and iPhone progress together using a shared engine where practical, with Windows used for initial engine debugging. Both platforms receive testable builds at each phase gate.
- **Proposed:** all desktop layouts, detailed architecture and stack, performance targets, customisation options and optional enhancements in this package. Validate with user before locking design decisions; don't block feasibility work on cosmetic choices.
- **Unverified:** account permissions, university Google Workspace admin restrictions, native push signing, exact recurring costs, provider support for Outlook-specific features. No live API or device tests have been performed.

## Privacy and package size
The 16 uploads contain 12 distinct views (four exact duplicates by visual content). Ten compressed WebP references are included (nine screen images and one menu crop), with personal identifiers/underlying mailbox details masked where retained. Full inbox and search screenshots are omitted deliberately; diagrams describe them using dummy data. No real account addresses, mail bodies, account tokens or passwords are needed for development. Do not use reference screenshots as production UI assets.
