/** What an email is, as far as Inlet cares. */
export type Kind =
  | 'code' // sign-in code or link, short-lived
  | 'security' // new sign-in, password change
  | 'payment' // a charge failed
  | 'bill' // money due
  | 'renewal' // trial or subscription about to charge
  | 'deadline' // something with a time limit
  | 'person' // a real person wrote
  | 'unsure' // Inlet can't tell; shown in "Not sure"
  | 'bulk'; // everything else

export type Bundle = 'newsletters' | 'promotions' | 'social' | 'receipts' | 'updates';

export interface Addr {
  name: string;
  email: string;
}

export interface Msg {
  id: string;
  from: Addr;
  to: string;
  date: number;
  snippet: string;
  unread: boolean;
  sent: boolean;
  messageId?: string;
  references?: string;
  bodyHtml?: string;
  bodyText?: string;
}

/** One conversation, with just enough detail to sort it. */
export interface Thread {
  id: string;
  account: string;
  subject: string;
  snippet: string;
  date: number;
  /** Who the latest incoming message is from. */
  from: Addr;
  unread: boolean;
  labels: string[];
  count: number;
  /** The newest message in the thread is one I sent. */
  lastFromMe: boolean;
  /** I have written in this thread at some point. */
  hasMine: boolean;
  listUnsubscribe?: string;
  /** Headers say this was sent by a machine to a list. */
  bulkHeader: boolean;
  messageIds: string[];
  /** For replying: ids of the latest incoming message. */
  replyMessageId?: string;
  replyReferences?: string;
}

export interface Item {
  t: Thread;
  kind: Kind;
  bundle?: Bundle;
  /** Plain-language reason, shown under "Why is this here?" */
  why: string;
  code?: string;
  expiresAt?: number;
}

/** Several emails about the same problem, shown as one card. */
export interface Group {
  key: string;
  kind: Kind;
  items: Item[];
  latest: Item;
  since: number;
}

export interface SendParams {
  to: string;
  subject: string;
  body: string;
  reply?: { threadId: string; messageId?: string; references?: string };
}

/** Where mail comes from: a Gmail account, or the built-in demo inbox. */
export interface MailSource {
  account: string;
  name: string;
  load(): Promise<Thread[]>;
  thread(id: string): Promise<Msg[]>;
  archive(threads: Thread[]): Promise<void>;
  unarchive(threads: Thread[]): Promise<void>;
  markRead(t: Thread): Promise<void>;
  send(p: SendParams): Promise<void>;
  search(q: string): Promise<Thread[]>;
}

/** The person's own corrections: sender email -> always show, or always bundle. */
export type Overrides = Record<string, 'needs' | 'bulk'>;
