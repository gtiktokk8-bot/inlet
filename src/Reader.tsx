import { useEffect, useRef, useState } from 'react';
import { emailFrame, hasRemoteImages } from './lib/sanitize';
import type { Item, MailSource, Msg, Overrides, SendParams } from './lib/types';
import { Avatar, Icon, Sheet, displayName, shortDate } from './ui';

const QUICK = ['Got it, thanks!', 'Yes, that works.', "I'll get back to you tomorrow."];

/** Drops the quoted history under a reply, so a thread reads like a conversation. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n');
  const cut = lines.findIndex((l) => /^On .{5,200}wrote:\s*$/.test(l.trim()) || /^-{2,}\s*Original Message\s*-{2,}/i.test(l.trim()) || /^_{10,}$/.test(l.trim()));
  const kept = (cut >= 0 ? lines.slice(0, cut) : lines).filter((l) => !l.trim().startsWith('>'));
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function EmailFrame({ html }: { html: string }) {
  const [images, setImages] = useState(false);
  const [height, setHeight] = useState(120);
  const ref = useRef<HTMLIFrameElement>(null);
  const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  const measure = () => {
    const doc = ref.current?.contentDocument;
    if (doc?.documentElement) setHeight(Math.min(20000, Math.max(60, doc.documentElement.scrollHeight + 8)));
  };
  return (
    <div className="email">
      {hasRemoteImages(html) && !images && (
        <button type="button" className="link-row left" onClick={() => setImages(true)}>
          Show images
        </button>
      )}
      {/* No allow-scripts: nothing in the email can run. */}
      <iframe ref={ref} title="Email content" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={emailFrame(html, images, dark)} style={{ height }} onLoad={measure} />
    </div>
  );
}

function Message({ m, chat, now }: { m: Msg; chat: boolean; now: number }) {
  const text = m.bodyText ? stripQuoted(m.bodyText) : '';
  const asChat = chat && text.length > 0 && text.length < 1200;
  if (asChat) {
    return (
      <div className={m.sent ? 'bubble mine' : 'bubble'}>
        <div className="bubble-text">{text}</div>
        <div className="bubble-time">{shortDate(m.date, now)}</div>
      </div>
    );
  }
  return (
    <article className="letter">
      <header>
        <Avatar name={m.from.name} email={m.from.email} size={36} />
        <div className="col grow">
          <span className="title sm">{m.sent ? 'You' : displayName(m.from.name, m.from.email)}</span>
          <span className="detail clip">{m.sent ? `to ${m.to}` : m.from.email}</span>
        </div>
        <span className="detail">{shortDate(m.date, now)}</span>
      </header>
      {m.bodyHtml ? <EmailFrame html={m.bodyHtml} /> : <div className="plain-body">{m.bodyText || m.snippet}</div>}
    </article>
  );
}

interface ReaderProps {
  item: Item;
  source: MailSource;
  now: number;
  focusReply: boolean;
  overrides: Overrides;
  onOverride(email: string, value: 'needs' | 'bulk' | null): void;
  onArchive(item: Item): void;
  onSent(): void;
  onClose(): void;
  notify(text: string): void;
}

export function Reader({ item, source, now, focusReply, overrides, onOverride, onArchive, onSent, onClose, notify }: ReaderProps) {
  const t = item.t;
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [replying, setReplying] = useState(item.kind === 'person' || focusReply);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    source
      .thread(t.id)
      .then((m) => live && setMsgs(m))
      .catch((e) => live && setError(e?.message || 'Could not open this email.'));
    return () => {
      live = false;
    };
  }, [source, t.id]);

  useEffect(() => {
    if (!msgs) return;
    if (item.kind === 'person') end.current?.scrollIntoView?.({ block: 'end' });
    if (focusReply) box.current?.focus();
  }, [msgs, focusReply, item.kind]);

  const chat = item.kind === 'person';
  const email = t.from.email.toLowerCase();
  const forced = overrides[email];
  // A contact-form notice comes from the form tool; reply to the address inside it.
  const formAddress = item.why.includes('contact form') ? (msgs?.map((m) => m.bodyText || m.snippet).join(' ').match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/)?.[0] ?? '') : '';
  const replyTo = formAddress || email;

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    const p: SendParams = {
      to: replyTo,
      subject: /^re:/i.test(t.subject) ? t.subject : `Re: ${t.subject}`,
      body,
      reply: formAddress ? undefined : { threadId: t.id, messageId: t.replyMessageId, references: t.replyReferences },
    };
    try {
      await source.send(p);
      setDraft('');
      notify(`Sent to ${replyTo}`);
      onSent();
      setMsgs(await source.thread(t.id));
    } catch (e: any) {
      notify(e?.message || 'Could not send. Your reply is still here.');
    } finally {
      setSending(false);
    }
  }

  return (
    <Sheet
      title={chat ? displayName(t.from.name, t.from.email) : t.subject}
      onClose={onClose}
      action={
        <button type="button" className="btn small" onClick={() => onArchive(item)}>
          Done
        </button>
      }
    >
      <div className="reader">
        {chat && <div className="thread-subject">{t.subject}</div>}
        <details className="why">
          <summary>Why is this here?</summary>
          <p>{item.why}</p>
          <div className="why-actions">
            {forced ? (
              <button type="button" className="btn small" onClick={() => onOverride(email, null)}>
                Undo my rule for this sender
              </button>
            ) : (
              <>
                <button type="button" className="btn small" onClick={() => onOverride(email, 'bulk')}>
                  Always bundle this sender
                </button>
                <button type="button" className="btn small" onClick={() => onOverride(email, 'needs')}>
                  Always show this sender
                </button>
              </>
            )}
          </div>
        </details>
        {error && <p className="error">{error}</p>}
        {!msgs && !error && <p className="sub pad">Opening…</p>}
        <div className={chat ? 'msgs chat' : 'msgs'}>
          {msgs?.map((m) => (
            <Message key={m.id} m={m} chat={chat} now={now} />
          ))}
          <div ref={end} />
        </div>
      </div>
      {!replying && (
        <footer className="reply">
          <button type="button" className="link-row" onClick={() => setReplying(true)}>
            Reply to this email
          </button>
        </footer>
      )}
      {replying && <footer className="reply">
        {chat && !draft && (
          <div className="chips">
            {QUICK.map((q) => (
              <button type="button" className="chip" key={q} onClick={() => { setDraft(q); box.current?.focus(); }}>
                {q}
              </button>
            ))}
          </div>
        )}
        <div className="reply-row">
          <label className="sr" htmlFor="reply-box">Reply to {replyTo}</label>
          <textarea id="reply-box" ref={box} rows={draft.split('\n').length > 2 || draft.length > 80 ? 4 : 1} placeholder="Reply" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button type="button" className="btn primary" disabled={!draft.trim() || sending} onClick={send}>
            {sending ? 'Sending' : 'Send'}
          </button>
        </div>
      </footer>}
    </Sheet>
  );
}

export function Compose({ sources, onClose, onSent, notify }: { sources: MailSource[]; onClose(): void; onSent(): void; notify(text: string): void }) {
  const [from, setFrom] = useState(sources[0]?.account ?? '');
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim()) && body.trim().length > 0;

  async function send() {
    const source = sources.find((s) => s.account === from);
    if (!source || !valid || sending) return;
    setSending(true);
    try {
      await source.send({ to: to.trim(), subject: subject.trim() || '(no subject)', body: body.trim() });
      notify(`Sent to ${to.trim()}`);
      onSent();
      onClose();
    } catch (e: any) {
      notify(e?.message || 'Could not send. Your message is still here.');
      setSending(false);
    }
  }

  return (
    <Sheet
      title="New message"
      onClose={onClose}
      action={
        <button type="button" className="btn primary small" disabled={!valid || sending} onClick={send}>
          {sending ? 'Sending' : 'Send'}
        </button>
      }
    >
      <div className="compose">
        {sources.length > 1 && (
          <label>
            <span>From</span>
            <select value={from} onChange={(e) => setFrom(e.target.value)}>
              {sources.map((s) => (
                <option key={s.account} value={s.account}>{s.account}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          <span>To</span>
          <input type="email" autoCapitalize="off" autoCorrect="off" value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com" />
        </label>
        <label>
          <span>Subject</span>
          <input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} />
        </label>
        <label className="grow">
          <span className="sr">Message</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write your message" />
        </label>
      </div>
    </Sheet>
  );
}
