# Requirements and scope

## Product goal
Replace Outlook as a client, not as a mail provider. Both devices use the same existing provider-side accounts; no migration or new address is inherently necessary. Keep official Outlook/Gmail available as fallback throughout development. No advertisements, trackers, upsells, forced subscriptions or unnecessary background services. Do not promise removal of provider storage charges; check quota and any bundled services before cancelling subscriptions.

## Mail — core release
- Sign in/out of more than one Microsoft/Google account; distinguish source and sending identity clearly; per-account and all-account inboxes. Account badges and counts, favourite folders, folder tree, archive/junk/trash/sent/drafts. Preserve server folders/labels without flattening or silently renaming them.
- Full history accessible, newest headers visible first, background paginated backfill and on-demand bodies/attachments. Local-only PST/OST or POP archives are separate; investigate an opt-in read-only import only if required. Do not upload archives automatically.
- Sender avatars/initials, timestamps, subject and preview, chronological groups, unread indicators, thread grouping toggle, flag/star, attachments, pin/category if possible. Swipe, selection, context actions, move, archive, mark as junk, delete with undo where feasible, restore. Avoid permanent deletion by default.
- Focused/Other as an Outlook reference. Microsoft inference classification and Gmail categories/importance are not equivalent; expose provider-native semantics or a clearly labelled app-local alternative. Filters: unread, flagged, pinned, categorised, to me, has files, mentions me, events. Confirm native support for each. No fabricated provider parity.
- Message viewer (not provided in screenshots): proposed native screen with subject, sender/to/date, safe HTML/plain text, attachment chips, reply/reply-all/forward, flag, archive, move, delete and overflow. Thread navigation and quoted text. Sanitize HTML, block remote tracking images by default or setting, confirm external links when appropriate.
- Composer: To/Cc/Bcc, account picker, subject, rich text, native keyboard, signature per account, attachment sources (Files, camera, photo library, attach email), undo, drafts shortcut, autosave across devices, reply/forward. No automatic branded signature. Scheduled send and send undo are desired refinements; test whether provider-native or require reliable queued server work; no fake scheduled send.
- Search all accounts or selected account/folder; recent searches, people suggestions; categories All, Email, People, Files, Events; query sender/recipient/subject/text/date/attachment. Use local index plus provider search as appropriate; distinguish partial offline results from full server results.

## Calendar — core Outlook-style experience
- Existing Outlook and Google calendars, individual calendar selection/visibility and colours, combined view without copying events between accounts. Day, week, month, agenda; all-day lane; current-time marker; Monday-first configurable; correct local time zone (default device setting).
- Create/read/update/delete events; title, calendar/account, people, start/end, duration, all-day, time zone, repeat, location, description, reminder, busy/free, private. RSVP, invitations and recurrence exceptions where supported; make effects of attendee notifications explicit. Distinguish edit one event vs series vs future occurrences; test DST boundaries and floating all-day dates.
- Event reminders and mail notifications should avoid duplicates with official apps; user controls per account.

## Files / contacts / settings
- Files: searchable list of email attachments, safe preview/save/share; cloud drive browser optional and separate consent. Contacts: provider contacts and recent correspondents distinguished; read/search first, editing later only where permissions permit. No assumption that device or university directories are accessible.
- Settings: accounts, theme, appearance, notifications, sync/storage, signatures, swipe actions, favourites, privacy, accessibility, diagnostics. Reorder pinned app modules (Email/Calendar by default, Files/Contacts optional). Sync app-specific preferences across devices if a secure minimal store is chosen; otherwise explicitly local. Provider preferences are not automatically portable.
- Proposed customisation: accent, density, preview lines, avatars, tab arrangement, swipe mapping, date grouping, calendar start day and time display, animation/reduced-motion. Defaults must be coherent rather than a settings-first app.

## Definition of success
A user can stop using the official Outlook client for daily tasks without changing accounts or losing server-side data. New messages, saved drafts, flags, calendar edits and normal notifications behave across Windows, iPhone and provider webmail. Unsupported provider-specific features must have a clearly described fallback, not silently drop information. All sensitive data stays on device/provider except minimal explicitly authorised relay data. No paid services without explicit approval.
