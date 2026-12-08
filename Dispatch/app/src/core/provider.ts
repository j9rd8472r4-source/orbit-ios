import type { Account, Capabilities, Draft, Folder, Message, MessageBody, Mutation } from './model';

/** One page of changes from a provider. `state` is the opaque cursor to persist after applying the page. */
export interface SyncPage {
  upserts: Message[];
  /** Provider ids removed from the mailbox (or from the synced scope). */
  deletes: string[];
  /** Partial label/flag updates (Gmail history). Applied on top of existing rows. */
  patches?: { id: string; addFolders?: string[]; removeFolders?: string[]; isRead?: boolean; isFlagged?: boolean }[];
  state: SyncCursor;
  more: boolean;
  /** Drop every cached message in this folder (IMAP UIDVALIDITY changed: the old ids mean nothing now). */
  purgeFolder?: string;
  /** Provider told us our cursor is too old; the engine must restart a full sync (never deletes remote mail). */
  reset?: boolean;
}

export type SyncCursor = Record<string, unknown>;

export interface MutationResult {
  /** Replacement ids (e.g. a Graph move without immutable ids, or a created draft). */
  idMap?: Record<string, string>;
  draftId?: string;
  sentMessageId?: string;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly kind: 'auth' | 'rate' | 'transient' | 'permanent' | 'not-found' | 'ambiguous',
    public readonly retryAfterMs?: number,
  ) { super(message); }
}

export interface MailProvider {
  readonly kind: Account['provider'];
  readonly capabilities: Capabilities;
  profile(): Promise<{ email: string; displayName: string }>;
  listFolders(): Promise<Folder[]>;
  /** Newest-first page of headers for quick first paint. */
  listRecent(folderId: string, pageToken?: string): Promise<{ messages: Message[]; next?: string }>;
  /** Incremental sync from a saved cursor (or start one when cursor is empty). */
  sync(cursor: SyncCursor): Promise<SyncPage>;
  getBody(id: string): Promise<MessageBody>;
  getAttachment(messageId: string, attachmentId: string): Promise<{ dataBase64: string; mimeType: string; name: string }>;
  apply(mutation: Mutation, correlationId: string): Promise<MutationResult>;
  /** Used after an ambiguous send: did a message with this correlation id reach Sent? */
  findSent(correlationId: string): Promise<string | undefined>;
  search(query: string): Promise<Message[]>;
  saveDraft(draft: Draft): Promise<string>;
}

/** Transport supplied by the platform (Rust on Windows, URLSession on iPhone, fetch in the browser preview). */
export interface HttpRequest { method: string; url: string; headers?: Record<string, string>; body?: string }
export interface HttpResponse { status: number; headers: Record<string, string>; body: string }
export type HttpClient = (req: HttpRequest) => Promise<HttpResponse>;

export interface TokenSource { accessToken(forceRefresh?: boolean): Promise<string> }
