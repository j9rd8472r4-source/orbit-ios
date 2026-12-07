# Low-fidelity wireframes
All labels/data below are illustrative. These are layout notes, not pixel-perfect mockups. No personal mailbox content.

## A — iPhone inbox and filter
```
┌─────────────────────────────────┐
│ (acct) Inbox          (bell)(⌕) │
│ [Focused | Other]       Filter⌄ │
├─────────────────────────────────┤
│ (AB) Alex Brown          12:54  │
│      Meeting confirmation    ⌕  │
│      Thanks for confirming...   │
│ Yesterday                       │
│ •(ST) Studio Team        Sunday │
│      Project update             │
│      The latest version is...   │
│ •(HR) Help Desk          Sunday │
│      Account information        │
│ Last Week                       │
│      ...                        │
│                 [Drafts][New]   │
│      [ Email | Calendar | Apps ]│
└─────────────────────────────────┘
Filter popover anchored to Filter:
┌─────────────────┐
│ Unread          │
│ Flagged         │
│ Pinned          │
│ Categorised     │
│ To Me           │
│ Has Files       │
│ Mentions Me     │
│ Events          │
└─────────────────┘
```

## B — Search
```
┌─────────────────────────────────┐
│ [Account ▾ All Folders   ⌕] Cancel│
│ [All][Email][People][Files][Events]│
│ (AB)    (ST)    (HR)     (JD)     │
│ Alex    Studio  Help     Jordan   │
│ Recent email result               │
│ Another result                    │
│ ↶ Previous search                 │
│ ↶ Previous search                 │
│ ┌──── native keyboard ─────────┐  │
│ └──────────────────────────────┘  │
└─────────────────────────────────┘
```

## C — Account drawer and add account
```
┌──────┬───────────────────────┬──┐
│ All  │ Outlook.com            │  │
│ MS   │ user@example.com       │  │
│ G    │ Favourites       Edit  │  │
│ +    │ Inbox           20     │  │
│      │ Sent                   │  │
│      │ Drafts           7     │  │
│      │ All folders            │  │
│      │ Custom folder          │  │
│      │ Inbox / Junk / Drafts  │  │
│      │ Sent / Trash / Archive │  │
│ Help │ Conversation History   │  │
│ Gear │                        │  │
└──────┴───────────────────────┴──┘
+ opens: [Add Email Account] [Create New Account] [Cancel]
```

## D — Composer / message detail
```
┌───────────────────────────────┐
│ ×  New Message           Send │
│    Sending account ▾          │
│ To:                        ▾  │
│ Subject:                      │
│                               │
│ Message body                  │
│                               │
│ [Attach][Camera][Format][…]   │
│ [     native keyboard       ] │
└───────────────────────────────┘
Proposed reader (no source screenshot):
┌───────────────────────────────┐
│ ‹ Inbox       [Flag][Move][…]  │
│ Subject                       │
│ Avatar  Sender         Date   │
│ To: me ▾                      │
│ [Attachment.pdf]              │
│ Safe rendered email body      │
│                               │
│ [Reply][Reply All][Forward]   │
└───────────────────────────────┘
```

## E — Calendar / event editor
```
┌───────────────────────────────┐  ┌───────────────────────────────┐
│ (acct) December     [View][⌕] │  │ × New Event    [calendar ▾] ✓ │
│ M   Tu  W   Th  F   Sa  Su    │  │ [Title]                       │
│(7)  8   9   10  11  12  13    │  │ [People                     >]│
│             ━                 │  │ [All Day                 off] │
│ All day │                     │  │ [Date     | Start → End     ] │
│  1 pm   │                     │  │ [Time Zone                  >]│
│  2 pm   │                     │  │ [Repeat                     >]│
│  2:52   ├─────────────────────│  │ [Location                   >]│
│  3 pm   │  Event              │  │ [Description                >]│
│  4 pm   │                     │  │ [Remind Me        15 min    >]│
│               [Drafts][+Event]│  │ [Show As          Busy      >]│
│   [ Email | Calendar | Apps ] │  │ [Private                 off] │
└───────────────────────────────┘  └───────────────────────────────┘
```

## F — Apps and reorder
```
┌───────────────────────────────┐
│ ×          Apps     Customise │
│ [Files]     [Contacts]        │
└───────────────────────────────┘
Reorder Apps:
Pinned    Email ≡ / Calendar ≡
More Apps Files ≡ / Contacts ≡
```

## G — Windows (proposed)
```
┌────────────────────────────────────────────────────────────────────────────┐
│ App title       [ Search all accounts / folders                  ]   Gear │
│ New mail | Reply | Archive | Move | Flag | Delete | …                       │
├────────────────┬─────────────────────────┬─────────────────────────────────┤
│ Mail Calendar  │ Inbox   [Focused/Other] │ Subject                         │
│ Files Contacts │ [Filter]                │ Sender · date · recipients      │
│ All accounts   │ Today                   │ [attachment]                    │
│ Outlook        │ Alex · Meeting          │                                 │
│  Inbox         │ Studio · Update         │ Message content                 │
│  Favourites    │ Yesterday               │                                 │
│  Drafts        │ Help · Account          │                                 │
│  Sent          │                         │ [Reply] [Reply all] [Forward]    │
│ Gmail          │                         │                                 │
├────────────────┴─────────────────────────┴─────────────────────────────────┤
│ Connected · last sync · queued actions only when needed                   │
└────────────────────────────────────────────────────────────────────────────┘
```
