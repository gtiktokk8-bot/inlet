/** Talks to Gmail straight from the browser. Nothing here goes through Inlet's server. */
import { AuthError, tokenFor, type Account } from './auth';
import type { Addr, MailSource, Msg, SendParams, Thread } from './types';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me/';
const HEADERS = ['From', 'To', 'Subject', 'Date', 'List-Unsubscribe', 'List-Id', 'Precedence', 'Auto-Submitted', 'Message-ID', 'References'];

export class MailError extends Error {
  constructor(public code: 'offline' | 'rate_limited' | 'failed', message: string) {
    super(message);
  }
}

export function parseAddr(raw: string): Addr {
  const m = raw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim(), email: m[2].trim().toLowerCase() };
  const email = raw.trim().toLowerCase();
  return { name: '', email };
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : all;
    }
    return ENT[code.toLowerCase()] ?? all;
  });
}

function header(msg: any, name: string): string {
  const h = (msg.payload?.headers || []).find((x: any) => String(x.name).toLowerCase() === name.toLowerCase());
  return h ? String(h.value) : '';
}

function b64urlToText(data: string): string {
  const bin = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}

function findBody(part: any, mime: string): string {
  if (!part) return '';
  if (part.mimeType === mime && part.body?.data) return b64urlToText(part.body.data);
  for (const p of part.parts || []) {
    const got = findBody(p, mime);
    if (got) return got;
  }
  return '';
}

export function mapMsg(raw: any): Msg {
  const labels: string[] = raw.labelIds || [];
  return {
    id: raw.id,
    from: parseAddr(header(raw, 'From')),
    to: header(raw, 'To'),
    date: Number(raw.internalDate) || Date.parse(header(raw, 'Date')) || 0,
    snippet: decodeEntities(raw.snippet || ''),
    unread: labels.includes('UNREAD'),
    sent: labels.includes('SENT'),
    messageId: header(raw, 'Message-ID') || undefined,
    references: header(raw, 'References') || undefined,
    bodyHtml: findBody(raw.payload, 'text/html') || undefined,
    bodyText: findBody(raw.payload, 'text/plain') || undefined,
  };
}

/** Turns Gmail's thread JSON into the small shape the sorter needs. */
export function mapThread(raw: any, account: string): Thread | null {
  const msgs: any[] = raw.messages || [];
  if (!msgs.length) return null;
  const isSent = (m: any) => (m.labelIds || []).includes('SENT');
  const last = msgs[msgs.length - 1];
  const incoming = [...msgs].reverse().find((m) => !isSent(m)) || last;
  const precedence = header(incoming, 'Precedence').toLowerCase();
  const auto = header(incoming, 'Auto-Submitted').toLowerCase();
  const refs = [header(incoming, 'References'), header(incoming, 'Message-ID')].filter(Boolean).join(' ');
  return {
    id: raw.id,
    account,
    subject: header(msgs[0], 'Subject') || '(no subject)',
    snippet: decodeEntities(incoming.snippet || ''),
    date: Number(last.internalDate) || 0,
    // Always the other party: in a thread only I have written in, that is who I wrote to.
    from: msgs.some((m) => !isSent(m)) ? parseAddr(header(incoming, 'From')) : parseAddr(header(last, 'To').split(',')[0] || ''),
    unread: msgs.some((m) => (m.labelIds || []).includes('UNREAD')),
    labels: incoming.labelIds || [],
    count: msgs.length,
    lastFromMe: isSent(last),
    hasMine: msgs.some(isSent),
    listUnsubscribe: header(incoming, 'List-Unsubscribe') || undefined,
    bulkHeader: ['bulk', 'list', 'junk'].includes(precedence) || (!!auto && auto !== 'no') || !!header(incoming, 'List-Id'),
    messageIds: msgs.map((m) => m.id),
    replyMessageId: header(incoming, 'Message-ID') || undefined,
    replyReferences: refs || undefined,
  };
}

function b64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}
const b64url = (text: string) => b64(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const encodeWord = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const clean = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

/** Builds the raw message Gmail's send endpoint expects. */
export function buildRaw(p: SendParams): string {
  const body = b64(p.body.replace(/\r?\n/g, '\r\n'));
  const lines = [
    `To: ${clean(p.to)}`,
    `Subject: ${encodeWord(clean(p.subject))}`,
    ...(p.reply?.messageId ? [`In-Reply-To: ${clean(p.reply.messageId)}`] : []),
    ...(p.reply?.references ? [`References: ${clean(p.reply.references)}`] : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    body.replace(/(.{76})/g, '$1\r\n'),
  ];
  return b64url(lines.join('\r\n'));
}

async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const k = next++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}

export class GmailSource implements MailSource {
  account: string;
  name: string;
  constructor(private acc: Account, private onAuthChange: () => void) {
    this.account = acc.email;
    this.name = acc.name;
  }

  private async call(path: string, init: RequestInit = {}, retried = false): Promise<any> {
    const token = await tokenFor(this.acc, false);
    let r: Response;
    try {
      r = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) } });
    } catch {
      throw new MailError('offline', 'No connection.');
    }
    if (r.status === 401) {
      if (!retried) {
        try {
          await tokenFor(this.acc, true);
          this.onAuthChange();
          return this.call(path, init, true);
        } catch {
          /* fall through to the sign-in error */
        }
      }
      this.onAuthChange();
      throw new AuthError('needs_reauth', `${this.acc.email} needs to sign in again`, this.acc.email);
    }
    if (r.status === 429) throw new MailError('rate_limited', 'Gmail is busy. Try again in a moment.');
    if (!r.ok) {
      let msg = '';
      try {
        msg = (await r.json()).error.message;
      } catch {
        /* no detail */
      }
      throw new MailError('failed', msg || `Gmail error ${r.status}`);
    }
    return r.status === 204 ? {} : r.json();
  }

  private async list(query: string, max: number): Promise<Thread[]> {
    const res = await this.call(`threads?maxResults=${max}&q=${encodeURIComponent(query)}`);
    const ids: string[] = (res.threads || []).map((t: any) => t.id);
    const fields = HEADERS.map((h) => `metadataHeaders=${h}`).join('&');
    const raws = await pool(ids, 6, (id) => this.call(`threads/${id}?format=metadata&${fields}`));
    return raws.map((raw) => mapThread(raw, this.account)).filter((t): t is Thread => !!t);
  }

  async load(): Promise<Thread[]> {
    // The inbox, plus recent threads I wrote in, so "waiting on them" can be worked out.
    const [inbox, sent] = await Promise.all([this.list('in:inbox', 60), this.list('in:sent newer_than:14d -in:inbox', 15)]);
    const seen = new Set(inbox.map((t) => t.id));
    return [...inbox, ...sent.filter((t) => !seen.has(t.id) && t.lastFromMe)];
  }

  search(q: string): Promise<Thread[]> {
    return this.list(q, 25);
  }

  async thread(id: string): Promise<Msg[]> {
    const raw = await this.call(`threads/${id}?format=full`);
    return (raw.messages || []).map(mapMsg);
  }

  private async relabel(threads: Thread[], change: { addLabelIds?: string[]; removeLabelIds?: string[] }): Promise<void> {
    const ids = threads.flatMap((t) => t.messageIds);
    for (let i = 0; i < ids.length; i += 500) {
      await this.call('messages/batchModify', { method: 'POST', body: JSON.stringify({ ids: ids.slice(i, i + 500), ...change }) });
    }
  }
  archive(threads: Thread[]): Promise<void> {
    return this.relabel(threads, { removeLabelIds: ['INBOX'] });
  }
  unarchive(threads: Thread[]): Promise<void> {
    return this.relabel(threads, { addLabelIds: ['INBOX'] });
  }
  markRead(t: Thread): Promise<void> {
    return this.relabel([t], { removeLabelIds: ['UNREAD'] });
  }

  async send(p: SendParams): Promise<void> {
    await this.call('messages/send', { method: 'POST', body: JSON.stringify({ raw: buildRaw(p), ...(p.reply ? { threadId: p.reply.threadId } : {}) }) });
  }
}
