/** A made-up inbox, so anyone can try Inlet without signing in. Nothing here is real mail. */
import type { MailSource, Msg, SendParams, Thread } from './types';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

interface Seed {
  name: string;
  email: string;
  subject: string;
  body: string;
  html?: string;
  ago: number;
  cat?: 'PERSONAL' | 'UPDATES' | 'PROMOTIONS' | 'SOCIAL';
  list?: boolean;
  read?: boolean;
  /** Earlier messages in the thread; "me" marks one I sent. */
  thread?: { me?: boolean; body: string; ago: number }[];
}

const ME = 'you@inlet.demo';

const PITCH_HTML = `<div style="max-width:560px;margin:auto;font-family:Georgia,serif">
<h2 style="margin:0 0 4px">The Daily Pitch</h2><p style="color:#777;margin:0 0 16px">Five things to know today</p>
<img src="https://dailypitch.example/header.png" alt="" width="560" height="120">
<ol><li><b>Markets</b> opened flat after a quiet week.</li><li><b>Tech</b> earnings start Thursday.</li><li><b>Weather</b>: a cold front arrives this weekend.</li><li><b>Sports</b>: the playoffs begin tonight.</li><li><b>One good read</b>: how small shops survive the holidays.</li></ol>
<p><a href="https://dailypitch.example/today">Read the full brief</a></p>
<p style="font-size:12px;color:#888">You get this because you signed up. <a href="https://dailypitch.example/unsubscribe">Unsubscribe</a></p></div>`;

const SEEDS: Seed[] = [
  { name: 'Harbor Bank', email: 'no-reply@harborbank.example', subject: 'Your sign-in code', body: 'Your sign-in code is 482913. It is valid for 10 minutes. Never share this code.', ago: 1 * MIN, cat: 'UPDATES' },
  ...[1, 3, 5, 7, 9, 11].map((d) => ({ name: 'Shoplane', email: 'billing@shoplane.example', subject: 'A bill payment failed for your store', body: 'We tried to charge the card on file for your Shoplane plan and the payment failed. Update your payment details to keep your store open.', ago: d * DAY, cat: 'UPDATES' as const, read: d > 3 })),
  { name: 'Cloudhost', email: 'security@cloudhost.example', subject: 'Security alert: new sign-in on a Mac', body: 'We noticed a new sign-in to your Cloudhost account from a Mac in Miami at 8:12 PM. If this was you, there is nothing to do. If not, change your password now.', ago: 5 * HOUR, cat: 'UPDATES' },
  {
    name: 'Dana Reyes', email: 'dana.reyes@example.com', subject: 'Signed form', body: 'Can you send the signed form by Friday? It is the last piece I need before I can file.', ago: 2 * DAY, cat: 'PERSONAL',
    thread: [{ me: true, body: 'Hi Dana, what do you still need from me?', ago: 3 * DAY }],
  },
  { name: 'Form Tool', email: 'notifications@formtool.example', subject: 'New submission: Contact form', body: 'Name: Jo Park\nEmail: jo.park@example.com\nMessage: Hi, do you have availability for a small project in January? Happy to share details.', ago: 3 * HOUR, cat: 'UPDATES' },
  { name: 'StreamBox', email: 'accounts@streambox.example', subject: 'Your free trial ends in 2 days', body: 'Your StreamBox trial ends on Saturday. You will be charged $14.99 a month after that unless you cancel.', ago: 8 * HOUR, cat: 'UPDATES' },
  { name: 'Northline Mobile', email: 'billing@northline.example', subject: 'Your bill of $85.00 is due Friday', body: 'Your Northline Mobile bill of $85.00 is due Friday. Autopay is off for this account.', ago: 1 * DAY, cat: 'UPDATES' },
  { name: 'Dental Office', email: 'frontdesk@brightsmile.example', subject: 'Please confirm your appointment Tuesday 9 AM', body: 'Please confirm your appointment for Tuesday at 9:00 AM by replying to this email or calling the office.', ago: 1 * DAY, cat: 'UPDATES' },
  {
    name: 'Marcus Lee', email: 'marcus.lee@example.com', subject: 'Tuesday at 10?', body: 'Are we still on for Tuesday at 10? Let me know if the time still works.', ago: 4 * DAY, cat: 'PERSONAL',
    thread: [{ body: 'Want to catch up next week?', ago: 6 * DAY }],
  },
  {
    name: 'Elena Ruiz', email: 'elena.ruiz@example.com', subject: 'Lunch Thursday', body: 'Sounds good, see you then.', ago: 1 * DAY, cat: 'PERSONAL', read: true,
    thread: [{ body: 'Lunch Thursday at noon?', ago: 2 * DAY }],
  },
  { name: 'Cardco', email: 'hello@cardco.example', subject: 'ACTION NEEDED: Make a transaction with your new card', body: 'You have had your Cardco card for two weeks. Make your first purchase to unlock rewards.', ago: 1 * DAY, cat: 'UPDATES', list: true },
  { name: 'Voice', email: 'voice-noreply@voice.example', subject: 'New voicemail from (555) 014-2291', body: 'You have a new voicemail. Transcript: "Hi, calling about the quote, call me back when you can."', ago: 2 * DAY, cat: 'UPDATES' },
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((d) => ({ name: 'The Daily Pitch', email: 'newsletter@dailypitch.example', subject: ['Five things to know today', 'The morning brief', 'What everyone is talking about'][d % 3], body: 'Good morning. Here are the stories shaping the day.', html: PITCH_HTML, ago: d * DAY + 6 * HOUR, cat: 'UPDATES' as const, list: true })),
  ...[0, 2, 3, 5, 6, 8, 9, 12].map((d) => ({ name: 'FitCert Academy', email: 'news@fitcert.example', subject: ['Start your new career for $1', 'Still deciding? Here is everything you get', 'Your future clients are waiting'][d % 3], body: 'Become a certified trainer at your own pace.', ago: d * DAY + 9 * HOUR, cat: 'UPDATES' as const, list: true })),
  ...[0, 1, 3, 4, 7].map((d) => ({ name: 'Stylo', email: 'deals@stylo.example', subject: ['70% off ends tonight', 'New arrivals just dropped', 'Free shipping this weekend'][d % 3], body: 'Shop the sale before it is gone.', ago: d * DAY + 3 * HOUR, cat: 'PROMOTIONS' as const, list: true })),
  ...[1, 2, 4, 6].map((d) => ({ name: 'Photogram', email: 'hello@photogram.example', subject: 'See what you missed', body: 'You have new notifications.', ago: d * DAY, cat: 'SOCIAL' as const, list: true })),
  { name: 'Corner Market', email: 'receipts@cornermarket.example', subject: 'Your receipt from Corner Market', body: 'Thanks for your order. Total: $23.40.', ago: 2 * DAY, cat: 'UPDATES', read: true },
  { name: 'Parcel Co', email: 'tracking@parcelco.example', subject: 'Delivered: your package', body: 'Your package was delivered at 2:14 PM.', ago: 3 * DAY, cat: 'UPDATES', read: true },
  { name: 'Cloudhost', email: 'legal@cloudhost.example', subject: 'Updates to our Terms and Privacy Policy', body: 'We are updating our terms. The changes take effect next month.', ago: 6 * DAY, cat: 'UPDATES', list: true, read: true },
];

export class DemoSource implements MailSource {
  account = ME;
  name = 'Demo';
  private threads: Thread[] = [];
  private bodies = new Map<string, Msg[]>();
  private archived = new Set<string>();

  constructor() {
    const now = Date.now();
    SEEDS.forEach((s, i) => {
      const id = `demo${i}`;
      const earlier: Msg[] = (s.thread || []).map((m, k) => ({
        id: `${id}-e${k}`,
        from: m.me ? { name: 'You', email: ME } : { name: s.name, email: s.email },
        to: m.me ? s.email : ME,
        date: now - m.ago,
        snippet: m.body,
        unread: false,
        sent: !!m.me,
        bodyText: m.body,
      }));
      // Marcus and Elena: I wrote last, so the "latest" message shown is mine.
      const mineLast = s.name === 'Marcus Lee' || s.name === 'Elena Ruiz';
      const latest: Msg = {
        id: `${id}-m`,
        from: mineLast ? { name: 'You', email: ME } : { name: s.name, email: s.email },
        to: mineLast ? s.email : ME,
        date: now - s.ago,
        snippet: s.body,
        unread: !s.read && !mineLast,
        sent: mineLast,
        messageId: `<${id}@inlet.demo>`,
        bodyText: s.body,
        bodyHtml: s.html,
      };
      const msgs = [...earlier, latest];
      this.bodies.set(id, msgs);
      this.threads.push({
        id,
        account: ME,
        subject: s.subject,
        snippet: s.body,
        date: latest.date,
        from: { name: s.name, email: s.email },
        unread: latest.unread,
        labels: ['INBOX', ...(s.cat ? [`CATEGORY_${s.cat}`] : [])],
        count: msgs.length,
        lastFromMe: mineLast,
        hasMine: msgs.some((m) => m.sent),
        listUnsubscribe: s.list ? `<https://${s.email.split('@')[1]}/unsubscribe>` : undefined,
        bulkHeader: false,
        messageIds: msgs.map((m) => m.id),
        replyMessageId: latest.messageId,
      });
    });
  }

  async load(): Promise<Thread[]> {
    return this.threads.filter((t) => !this.archived.has(t.id)).map((t) => ({ ...t }));
  }
  async thread(id: string): Promise<Msg[]> {
    return (this.bodies.get(id) || []).map((m) => ({ ...m }));
  }
  async archive(threads: Thread[]): Promise<void> {
    threads.forEach((t) => this.archived.add(t.id));
  }
  async unarchive(threads: Thread[]): Promise<void> {
    threads.forEach((t) => this.archived.delete(t.id));
  }
  async markRead(t: Thread): Promise<void> {
    const mine = this.threads.find((x) => x.id === t.id);
    if (mine) mine.unread = false;
  }
  async send(p: SendParams): Promise<void> {
    const now = Date.now();
    const msg: Msg = { id: `sent${now}`, from: { name: 'You', email: ME }, to: p.to, date: now, snippet: p.body, unread: false, sent: true, bodyText: p.body };
    const t = p.reply && this.threads.find((x) => x.id === p.reply!.threadId);
    if (t) {
      this.bodies.get(t.id)!.push(msg);
      Object.assign(t, { lastFromMe: true, hasMine: true, date: now, count: t.count + 1, unread: false });
      return;
    }
    const id = `demo-new${now}`;
    this.bodies.set(id, [msg]);
    this.threads.push({ id, account: ME, subject: p.subject || '(no subject)', snippet: p.body, date: now, from: { name: '', email: p.to }, unread: false, labels: ['SENT'], count: 1, lastFromMe: true, hasMine: true, bulkHeader: false, messageIds: [msg.id] });
  }
  async search(q: string): Promise<Thread[]> {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    return this.threads.filter((t) => `${t.subject} ${t.snippet} ${t.from.name} ${t.from.email}`.toLowerCase().includes(needle)).map((t) => ({ ...t }));
  }
}
