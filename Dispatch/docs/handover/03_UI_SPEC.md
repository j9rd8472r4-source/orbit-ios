# UI reference specification

## Mobile visual language (observed)
Dark Outlook iOS screenshots: near-black content, charcoal header/sheets, high contrast white primary text and grey secondary text, blue active accents, circular account/avatar icons, large bold section titles, subtle separators, rounded popups and floating translucent navigation. Use native iOS controls where possible, not screenshot tracing or fake keyboard. Approximate tokens for a first prototype (not pixel measurements): background #000000, content/sheet #151515, header #212121, elevated drawer #323232, divider #303030, primary #F5F5F5, secondary #A3A3A3, accent #5599E8. Respect system appearance and Dynamic Type; proposed light theme equivalent. Do not reproduce Outlook logo; use neutral account/provider indicators and original app identity.

### Screen inventory
| Screen | Reference | Layout / interaction |
|---|---|---|
| Inbox | wireframe A | Large Inbox title + account button left; notification and search controls right; Focused/Other selector and filter below; flat mail rows grouped by date; floating compose/drafts and bottom Email/Calendar/Apps dock. |
| Filter | filter-menu.webp | Anchored rounded popup: Unread, Flagged, Pinned, Categorised, To Me, Has Files, Mentions Me, Events. Active filter visible; dismiss outside/tap, accessible fallback. |
| Search | wireframe B | Search field includes account/folder scope, Cancel, horizontally scrollable All/Email/People/Files/Events pills, recent contacts horizontally, recent items/search history vertically, native keyboard. |
| Account drawer | account-drawer.webp | Slide-in from left; narrow rail of unified/account/add circles; header selected account; editable favourites and all folders with counts; help/settings low on rail. Tap outside to close. |
| Add account | add-account.webp | Bottom action sheet: Add Email Account (existing accounts), Create New Account (provider-hosted optional link), Cancel. Start with existing Outlook/Gmail only; no own account service. |
| Compose | compose.webp | Rounded sheet/full-screen modal; cancel left, selected sender identity and dropdown, send right; To row expandable for Cc/Bcc, subject, body, keyboard-aware toolbar. Draft persists on close. |
| Attachment sheet | attach-sheet.webp | Native-style action sheet: Attach File, Use Last Photo Taken, Choose Photo From Library, Attach Email, Cancel. Camera also accessible in compose toolbar. Ask system permissions only on use. |
| Calendar | calendar-day.webp | Month title, view/search buttons; weekday/date strip with selected blue circle, drag handle, expandable month grid; scrolling hour grid with current-time line, all-day lane; floating create controls and same bottom dock. |
| Event editor | event-editor.webp / event-keyboard.webp | Rounded groups: title, people, all-day, date/time and duration, time zone, repeat, location, description, reminder, busy/free and private. Header account dropdown, cancel and save. Native keyboard, scroll to focused field. |
| Apps menu | apps-sheet.webp | Bottom sheet with Files and Contacts shortcuts, Customise, close. |
| Reorder apps | reorder-apps.webp | Pinned and More Apps sections with drag handles. Preserve at least a reliable route back to Email. |

### Interaction details — proposed
- Keep bottom dock floating but reserve safe-area and content padding so no final row is inaccessible. Hide/condense when typing or opening full-screen detail; keep navigation state and scroll on tab switch.
- Use quick, interruptible transitions (roughly 150–250 ms), interactive drawer/swipe progress, native sheet detents, selection animation and subtle haptic feedback where helpful. No waiting for animations before handling input. Respect Reduce Motion and VoiceOver. Minimum interactive target approximately 44 pt.
- Instant local UI feedback with clear queued/syncing/error state; use undo for appropriate actions. Avoid redundant loaders or full-screen empty states during refresh; display cached content first and preserve scroll position.
- Preserve consistent typography, icons, padding and affordances across all screens, accounts, folders, empty/error states and light/dark modes. Use a tokenised component system, not duplicated one-off styles.

## Windows — proposed, no desktop references supplied
Classic resizable three-pane layout: left account/folder rail, centre date-grouped mail list, right reading pane; top search and action toolbar, visible Mail/Calendar/Files/Contacts navigation. Allow reading pane hidden/right/bottom, adjustable widths and keyboard shortcuts. Compose as separate window or docked panel. Calendar uses left calendar list plus week/month/agenda area, with event editor in a panel/dialog. Windows-native accessibility, keyboard navigation, system scaling, file drag/drop and system notifications. Share semantic actions/design tokens with iPhone but adapt layout to pointer and keyboard rather than stretching a phone UI.
