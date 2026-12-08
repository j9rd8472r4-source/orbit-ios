// Dispatch core domain model. Provider objects are normalised into these shapes, but the provider's own
// identity (accountId + providerId) is always the key, and provider-specific metadata is kept in `meta`.

export type ProviderKind = 'microsoft' | 'google' | 'imap' | 'mock';

export interface Account {
  id: string;                 // stable local id, e.g. "google:3f2a…" (never the email address alone)
  provider: ProviderKind;
  email: string;
  displayName: string;
  color: string;              // badge colour
  status: 'ok' | 'syncing' | 'auth-required' | 'error';
  lastSyncAt?: string;
  error?: string;
  /** IMAP/SMTP accounts only: server settings (the password lives in the OS credential store). */
  imap?: ImapAccountSettings;
}

export interface ImapAccountSettings {
  provider: string;
  user: string;
  imap: { host: string; port: number; tls: boolean };
  smtp: { host: string; port: number; security: 'tls' | 'starttls' };
}

/** Well-known roles. Gmail system labels and Graph well-known folders both map here. */
export type FolderRole = 'inbox' | 'sent' | 'drafts' | 'archive' | 'junk' | 'trash' | 'starred' | 'important' | 'all' | 'custom';

export interface Folder {
  accountId: string;
  id: string;                 // provider folder id / Gmail label id
  name: string;               // provider name, never silently renamed
  role: FolderRole;
  kind: 'folder' | 'label';   // Graph = folder (one per message), Gmail = label (many per message)
  parentId?: string;
  unread: number;
  total: number;
  /** Gmail category labels (CATEGORY_*) are not shown as folders but used for Focused/Other. */
  hidden?: boolean;
}

export interface Address { name?: string; email: string }

export interface AttachmentMeta {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  inline?: boolean;
  contentId?: string;
}

export interface Message {
  key: string;                // `${accountId}|${id}`
  accountId: string;
  id: string;                 // provider message id (Graph immutable id / Gmail id)
  threadId?: string;          // Gmail threadId / Graph conversationId
  folderIds: string[];        // Graph: exactly one; Gmail: every label
  from?: Address;
  to: Address[];
  cc: Address[];
  bcc: Address[];
  replyTo?: Address[];
  subject: string;
  preview: string;
  receivedAt: string;         // ISO
  isRead: boolean;
  isFlagged: boolean;         // Graph flag / Gmail STARRED
  isDraft: boolean;
  hasAttachments: boolean;
  categories: string[];       // Graph categories (Gmail: user labels are folders, not categories)
  /** Focused/Other: Graph inferenceClassification, Gmail CATEGORY_PRIMARY vs other categories. */
  focus?: 'focused' | 'other';
  isMeetingMessage?: boolean;
  mentionsMe?: boolean;       // Graph mentionsPreview.isMentioned; unsupported for Gmail
  internetMessageId?: string;
  /** Local-only app metadata (clearly not synced to the provider). */
  local?: { pinned?: boolean };
  /** Pending local mutations on this message, so the UI can mark it "syncing". */
  pending?: number;
  meta?: Record<string, unknown>;
}

export interface MessageBody {
  key: string;
  html?: string;
  text?: string;
  attachments: AttachmentMeta[];
  fetchedAt: string;
}

export const messageKey = (accountId: string, id: string) => `${accountId}|${id}`;

/** What each provider genuinely supports. The UI hides or labels anything that's false. */
export interface Capabilities {
  focusedOther: 'native' | 'categories' | 'none';
  categories: boolean;
  mentions: boolean;
  multiLabel: boolean;
  archiveFolder: boolean;
  serverSearch: boolean;
  scheduledSend: boolean;
  pinned: 'local';            // neither provider exposes pins through a public API
}

// ---------- Mutations (the outbox) ----------

export type Mutation =
  | { type: 'markRead'; ids: string[]; value: boolean }
  | { type: 'flag'; ids: string[]; value: boolean }
  | { type: 'move'; ids: string[]; to: string; from?: string }
  | { type: 'archive'; ids: string[]; from?: string }
  | { type: 'trash'; ids: string[]; from?: string }
  | { type: 'junk'; ids: string[]; from?: string }
  | { type: 'saveDraft'; draft: Draft }
  | { type: 'deleteDraft'; draftId: string }
  | { type: 'send'; draft: Draft };

export interface OutboxItem {
  id: string;                 // local id; also the send correlation id
  accountId: string;
  mutation: Mutation;
  createdAt: string;
  attempts: number;
  nextAttemptAt?: string;
  state: 'queued' | 'running' | 'failed' | 'uncertain';
  error?: string;
  /** Snapshot of affected messages before the optimistic change, used to revert on permanent failure. */
  undo?: Message[];
}

export interface DraftAttachment { name: string; mimeType: string; dataBase64: string; size: number }

export interface Draft {
  localId: string;            // stable across saves
  accountId: string;
  providerDraftId?: string;   // Gmail draft id / Graph message id
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  html: string;
  text?: string;
  attachments: DraftAttachment[];
  inReplyTo?: { messageId: string; internetMessageId?: string; mode: 'reply' | 'replyAll' | 'forward' };
  updatedAt: string;
}

export interface SyncProgress { accountId: string; phase: 'idle' | 'folders' | 'recent' | 'backfill' | 'delta'; fetched: number; done: boolean }
