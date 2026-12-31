import { describe, expect, it } from 'vitest';
import { buildRaw, decodeEntities, mapMsg, mapThread, parseAddr } from './gmail';

const enc = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_');
const dec = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

const h = (o: Record<string, string>) => Object.entries(o).map(([name, value]) => ({ name, value }));

/** Shaped like Gmail's threads.get response; the content is made up. */
const RAW = {
  id: 'th1',
  messages: [
    {
      id: 'm1',
      labelIds: ['INBOX', 'CATEGORY_PERSONAL'],
      internalDate: '1798600000000',
      snippet: 'Can you send the signed form by Friday? It&#39;s the last piece.',
      payload: {
        mimeType: 'multipart/alternative',
        headers: h({ From: '"Dana Reyes" <Dana@Example.com>', To: 'me@example.com', Subject: 'Signed form', 'Message-ID': '<a1@example.com>' }),
        parts: [
          { mimeType: 'text/plain', body: { data: enc('Can you send the signed form by Friday? ¡Gracias!') } },
          { mimeType: 'text/html', body: { data: enc('<p>Can you send the <b>signed form</b>?</p>') } },
        ],
      },
    },
    {
      id: 'm2',
      labelIds: ['SENT'],
      internalDate: '1798650000000',
      snippet: 'Sending it today.',
      payload: { mimeType: 'text/plain', headers: h({ From: 'Me <me@example.com>', To: 'Dana Reyes <dana@example.com>', Subject: 'Re: Signed form' }), body: { data: enc('Sending it today.') } },
    },
  ],
};

describe('reading Gmail responses', () => {
  it('maps a thread to what the sorter needs', () => {
    const t = mapThread(RAW, 'me@example.com')!;
    expect(t.subject).toBe('Signed form');
    expect(t.from).toEqual({ name: 'Dana Reyes', email: 'dana@example.com' });
    expect(t.snippet).toContain("It's the last piece");
    expect(t.count).toBe(2);
    expect(t.hasMine).toBe(true);
    expect(t.lastFromMe).toBe(true);
    expect(t.date).toBe(1798650000000);
    expect(t.messageIds).toEqual(['m1', 'm2']);
    expect(t.replyMessageId).toBe('<a1@example.com>');
    expect(t.bulkHeader).toBe(false);
  });

  it('names the recipient when only I have written', () => {
    const t = mapThread({ id: 'th2', messages: [RAW.messages[1]] }, 'me@example.com')!;
    expect(t.from.email).toBe('dana@example.com');
    expect(t.lastFromMe).toBe(true);
  });

  it('spots list mail from its headers', () => {
    const raw = { id: 'th3', messages: [{ id: 'm', labelIds: ['INBOX', 'CATEGORY_UPDATES', 'UNREAD'], internalDate: '1', snippet: '', payload: { headers: h({ From: 'News <news@example.com>', Subject: 'Hi', 'List-Unsubscribe': '<https://example.com/u>', Precedence: 'bulk' }) } }] };
    const t = mapThread(raw, 'me@example.com')!;
    expect(t.listUnsubscribe).toBe('<https://example.com/u>');
    expect(t.bulkHeader).toBe(true);
    expect(t.unread).toBe(true);
  });

  it('decodes message bodies, including accents', () => {
    const m = mapMsg(RAW.messages[0]);
    expect(m.bodyText).toBe('Can you send the signed form by Friday? ¡Gracias!');
    expect(m.bodyHtml).toContain('<b>signed form</b>');
    expect(m.sent).toBe(false);
    expect(mapMsg(RAW.messages[1]).sent).toBe(true);
  });

  it('returns nothing for an empty thread', () => {
    expect(mapThread({ id: 'x', messages: [] }, 'me@example.com')).toBeNull();
  });
});

describe('helpers', () => {
  it('parses addresses', () => {
    expect(parseAddr('Jo Park <jo@example.com>')).toEqual({ name: 'Jo Park', email: 'jo@example.com' });
    expect(parseAddr('JO@EXAMPLE.COM')).toEqual({ name: '', email: 'jo@example.com' });
  });
  it('decodes entities', () => {
    expect(decodeEntities('Don&#39;t &amp; won&#x27;t &lt;3')).toBe("Don't & won't <3");
  });
});

describe('sending', () => {
  it('builds a reply Gmail will thread correctly', () => {
    const raw = dec(buildRaw({ to: 'dana@example.com', subject: 'Re: Señal', body: 'Line one\nLine two ✓', reply: { threadId: 'th1', messageId: '<a1@example.com>', references: '<a0@example.com> <a1@example.com>' } }));
    const [head, body] = raw.split('\r\n\r\n');
    expect(head).toContain('To: dana@example.com');
    expect(head).toContain('In-Reply-To: <a1@example.com>');
    expect(head).toContain('References: <a0@example.com> <a1@example.com>');
    expect(head).toMatch(/Subject: =\?UTF-8\?B\?.+\?=/);
    expect(dec(body.replace(/\r\n/g, ''))).toBe('Line one\r\nLine two ✓');
  });

  it('cannot be tricked into adding headers', () => {
    const raw = dec(buildRaw({ to: 'a@example.com\r\nBcc: evil@example.com', subject: 'Hi\r\nX-Bad: 1', body: 'x' }));
    const head = raw.split('\r\n\r\n')[0];
    expect(head.split('\r\n').filter((l) => /^(Bcc|X-Bad):/i.test(l))).toHaveLength(0);
  });
});
