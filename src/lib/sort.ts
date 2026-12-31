/**
 * The sorting engine: decides what needs the person and what can be bundled.
 * Pure functions, no network and no AI, so it runs on the device and can be tested.
 */
import type { Bundle, Group, Item, Kind, Overrides, Thread } from './types';

const MIN = 60_000;
const DAY = 86_400_000;

const RX = {
  code: /\b(verification|security|sign[- ]?in|log[- ]?in|login|one[- ]?time|confirmation|access)\s+(code|link|passcode|pin)\b|\b(code|otp|passcode)\s*(is|:)\s*\d|\b\d{4,8} is your\b|\bverify your (email|account|identity)\b|\bconfirm your email\b|\bmagic link\b|\bid verification\b|\blet'?s verify\b/i,
  security: /\bsecurity alert\b|\bnew (sign[- ]?in|log[- ]?in|login|device|passkey)\b|\bpassword (was |has been )?(changed|reset)\b|\bunusual (activity|sign[- ]?in)\b|\bsuspicious (activity|sign[- ]?in|login)\b/i,
  payment: /\b(payment|invoice|charge|bill|payout|card|transaction)\b(?:[^.!?]|\.\d){0,40}\b(fail(ed|ure)?|unsuccessful|declined|past due|overdue|could ?n[o']t be processed)\b|\b(fail(ed)?|declined|unsuccessful)\b(?:[^.!?]|\.\d){0,20}\bpayment\b|\bscheduled for cancellation\b/i,
  bill: /\b(bill|payment|rent|invoice|balance|tax(es)?)\b(?:[^.!?]|\.\d){0,40}\bdue\b|\bdue\b(?:[^.!?]|\.\d){0,20}\b(payment|balance)\b|\brequested \$\d/i,
  renewal: /\b(renews?|renewal|auto-?renew(s|al)?)\b|\btrial (ends|is ending|expires)\b|\bexpires? (in \d+ days?|tomorrow|today)\b|\bsubscription\b(?:[^.!?]|\.\d){0,30}\b(ends|ending|expir)/i,
  deadline: /\bdue (today|tomorrow|tonight|back|in \d+ (days?|hours?))\b|\b(respond|reply|register|rsvp|submit|sign|complete|answer)\b(?:[^.!?]|\.\d){0,30}\bby\b|\bwithin \d+ (days?|hours?)\b|\b(closes|ends) (today|tomorrow|(on )?(mon|tues|wednes|thurs|fri|satur|sun)day)\b|\baction (required|needed)\b|\bconfirm your (appointment|attendance|reservation)\b|\bcheck in now\b|\brejected\b|\bby (eod|end of day|(mon|tues|wednes|thurs|fri|satur|sun)day|the \d+(st|nd|rd|th)?)\b|\b(tickets?|boarding pass(es)?)\b(?:[^.!?]|\.\d){0,30}\b(are|is) ready\b|\bnew schedule\b|^invitation:|\bcopyright claim\b/i,
  promo: /\d+% off|\$\d+ off|\bsale\b|\bdeals?\b|\bsave (up to|big|\$)|\boffers?\b|\bcoupons?\b|\bgift(s|ing)?\b|\bfree shipping\b|\blast (chance|call)\b|\bfinal hours\b|\bearly[- ]bird\b|\bcash ?back\b|\bjust hours left\b|\bdon[’']t miss\b|\bends tonight\b|\bgiveaway\b/i,
  receipt: /\breceipt\b|\border (confirm|#|number|is on its way|has shipped)|\byour order\b|\b(shipped|delivered|out for delivery)\b|\bpayment (received|confirmation)\b|\bpay ?stub\b|\bstatement is ready\b|\bapplication was received\b/i,
  form: /\bnew (form )?(submission|inquiry|enquiry|lead)\b|\bcontact form\b|\bmessage from your (site|website)\b/i,
  role: /^(no[-_.]?reply|do[-_.]?not[-_.]?reply|donotreply|notifications?|notify|alerts?|mailer(-daemon)?|news(letters?)?|info|hello|hi|team|support|help|updates?|marketing|promo(tions)?|billing|accounts?|service|security|system|admin|bounces?|automated|orders?|receipts?|shipping|sales|careers|jobs|events|members?|rewards|feedback|surveys?|welcome|mail|email|digest|community)([-_.+].*)?@|^[^@]*(no[-_.]?reply|donotreply|notification)[^@]*@/i,
};

const has = (t: Thread, label: string) => t.labels.includes(label);

/** "mail.shop.example.com" -> "example.com", so repeat notices from one company group together. */
export function org(email: string): string {
  const host = (email.split('@')[1] || email).toLowerCase();
  const parts = host.split('.');
  return parts.slice(-2).join('.');
}

function findCode(text: string): string | undefined {
  const spaced = text.match(/\b(\d{3})[ -](\d{3})\b/);
  if (spaced) return `${spaced[1]} ${spaced[2]}`;
  const near = text.match(/(?:code|passcode|otp|pin)\D{0,20}(\d{4,8})\b/i) || text.match(/\b(\d{4,8})\b(?= is your)/i);
  const raw = near ? near[1] : undefined;
  if (!raw) return undefined;
  return raw.length === 6 ? `${raw.slice(0, 3)} ${raw.slice(3)}` : raw;
}

function codeLife(text: string): number {
  const m = text.match(/\b(?:valid|expires?|good)\b[^.]{0,20}?(\d+)\s*(minutes?|mins?|hours?|hrs?)/i);
  if (m) return Number(m[1]) * (/^h/i.test(m[2]) ? 60 * MIN : MIN);
  return /\blink\b|\bverify your\b|\bconfirm your email\b/i.test(text) ? DAY : 15 * MIN;
}

function bundleOf(t: Thread, text: string): Bundle {
  if (has(t, 'CATEGORY_PROMOTIONS') || RX.promo.test(text)) return 'promotions';
  if (has(t, 'CATEGORY_SOCIAL')) return 'social';
  if (RX.receipt.test(text)) return 'receipts';
  if (t.listUnsubscribe) return 'newsletters';
  return 'updates';
}

/** How long a kind stays on "Needs you" before Inlet assumes it is stale. */
const SHELF: Partial<Record<Kind, number>> = {
  security: 14 * DAY,
  bill: 14 * DAY,
  renewal: 10 * DAY,
  deadline: 10 * DAY,
};

export function classify(t: Thread, now: number, overrides: Overrides = {}): Item {
  const text = `${t.subject} ${t.snippet}`;
  const bulk = (why: string): Item => ({ t, kind: 'bulk', bundle: bundleOf(t, text), why });
  const forced = overrides[t.from.email.toLowerCase()];
  if (forced === 'bulk') return bulk('You chose to always bundle this sender.');

  if (RX.code.test(text)) {
    const expiresAt = t.date + codeLife(text);
    if (expiresAt < now) return { t, kind: 'bulk', bundle: 'updates', why: 'A sign-in code or link that has expired.' };
    return { t, kind: 'code', why: 'Looks like a sign-in code or link.', code: findCode(text), expiresAt };
  }
  const fresh = (kind: Kind) => now - t.date <= (SHELF[kind] ?? Infinity);
  if (RX.security.test(text)) {
    return fresh('security') ? { t, kind: 'security', why: 'A security alert about one of your accounts.' } : bulk('An older security alert.');
  }
  if (RX.payment.test(text)) return { t, kind: 'payment', why: 'A payment did not go through.' };
  if (forced === 'needs') return { t, kind: t.hasMine ? 'person' : 'deadline', why: 'You chose to always show this sender.' };

  const listMail = !!t.listUnsubscribe || t.bulkHeader;
  const machine = listMail || RX.role.test(t.from.email) || has(t, 'CATEGORY_PROMOTIONS') || has(t, 'CATEGORY_SOCIAL') || has(t, 'CATEGORY_FORUMS');

  if (RX.form.test(t.subject)) return { t, kind: 'person', why: 'Someone used a contact form.' };
  if (t.hasMine && !listMail) return { t, kind: 'person', why: 'A conversation you have replied in.' };

  if (RX.promo.test(text) && machine) return bulk('Looks like a promotion.');

  const uncategorised = !t.labels.some((l) => l.startsWith('CATEGORY_')) || has(t, 'CATEGORY_PERSONAL');
  if (!machine && uncategorised) return { t, kind: 'person', why: 'Looks like it was written by a person.' };

  const soft: Kind | null = RX.bill.test(text) ? 'bill' : RX.renewal.test(text) ? 'renewal' : RX.deadline.test(text) ? 'deadline' : null;
  if (soft) {
    if (!fresh(soft)) return bulk('A time-limited notice that has passed.');
    // Marketing mail carries an unsubscribe header; real bills and deadlines mostly do not.
    if (listMail) return { t, kind: 'unsure', why: 'Mentions a deadline, but it came from a mailing list.' };
    const why = soft === 'bill' ? 'Money is due.' : soft === 'renewal' ? 'A trial or subscription is about to charge.' : 'It has a time limit.';
    return { t, kind: soft, why };
  }

  if (/\bvoicemail\b|\bmissed call\b/i.test(text)) return { t, kind: 'unsure', why: 'A voicemail or missed call.' };
  return bulk('Automated mail with nothing to act on.');
}

const PRIORITY: Record<Kind, number> = { code: 0, security: 1, payment: 1, person: 1, deadline: 2, bill: 2, renewal: 2, unsure: 3, bulk: 4 };

export interface Sorted {
  /** Cards for the home screen, most pressing first. */
  needs: Group[];
  unsure: Item[];
  bulk: Item[];
  /** Real conversations, for the People tab. */
  waitingOnYou: Item[];
  waitingOnThem: Item[];
  recentPeople: Item[];
}

export function sortInbox(threads: Thread[], now: number, overrides: Overrides = {}): Sorted {
  const items = threads.map((t) => classify(t, now, overrides));
  const groups = new Map<string, Group>();
  const unsure: Item[] = [];
  const bulk: Item[] = [];
  const people: Item[] = [];

  for (const it of items) {
    if (it.kind === 'bulk') { bulk.push(it); continue; }
    if (it.kind === 'unsure') { unsure.push(it); continue; }
    if (it.kind === 'person') {
      people.push(it);
      if (it.t.lastFromMe) continue; // I answered last: nothing needed from me
    }
    const key = it.kind === 'person' ? `${it.t.account}|person|${it.t.id}` : `${it.t.account}|${it.kind}|${org(it.t.from.email)}`;
    const g = groups.get(key);
    if (!g) groups.set(key, { key, kind: it.kind, items: [it], latest: it, since: it.t.date });
    else {
      g.items.push(it);
      if (it.t.date > g.latest.t.date) g.latest = it;
      if (it.t.date < g.since) g.since = it.t.date;
    }
  }

  const needs = [...groups.values()].sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || b.latest.t.date - a.latest.t.date);
  const byDate = (a: Item, b: Item) => b.t.date - a.t.date;
  return {
    needs,
    unsure: unsure.sort(byDate),
    bulk: bulk.sort(byDate),
    waitingOnYou: people.filter((p) => !p.t.lastFromMe).sort(byDate),
    waitingOnThem: people.filter((p) => p.t.lastFromMe && now - p.t.date > 3 * DAY).sort(byDate),
    recentPeople: people.filter((p) => p.t.lastFromMe && now - p.t.date <= 3 * DAY).sort(byDate),
  };
}

export interface Sender {
  email: string;
  name: string;
  count: number;
  opened: number;
  unsubscribe?: string;
  items: Item[];
}

/** Who fills the inbox most, so one unsubscribe removes the most mail. */
export function loudest(bulk: Item[], min = 3): Sender[] {
  const by = new Map<string, Sender>();
  for (const it of bulk) {
    const k = it.t.from.email.toLowerCase();
    const s = by.get(k) ?? { email: k, name: it.t.from.name || k, count: 0, opened: 0, items: [] };
    s.count += 1;
    if (!it.t.unread) s.opened += 1;
    if (it.t.listUnsubscribe && !s.unsubscribe) s.unsubscribe = it.t.listUnsubscribe;
    s.items.push(it);
    by.set(k, s);
  }
  return [...by.values()].filter((s) => s.count >= min).sort((a, b) => b.count - a.count);
}

export const BUNDLE_NAMES: Record<Bundle, string> = {
  newsletters: 'Newsletters',
  promotions: 'Promotions',
  social: 'Social',
  receipts: 'Receipts',
  updates: 'Notices and updates',
};

export function byBundle(bulk: Item[]): { bundle: Bundle; items: Item[] }[] {
  const order: Bundle[] = ['newsletters', 'promotions', 'social', 'receipts', 'updates'];
  return order.map((bundle) => ({ bundle, items: bulk.filter((i) => i.bundle === bundle) })).filter((b) => b.items.length > 0);
}

/** Pulls a usable link or address out of a List-Unsubscribe header. */
export function unsubscribeTarget(header?: string): { url?: string; mailto?: string } {
  if (!header) return {};
  const parts = [...header.matchAll(/<([^>]+)>/g)].map((m) => m[1].trim());
  const url = parts.find((p) => /^https:\/\//i.test(p));
  const mailto = parts.find((p) => /^mailto:/i.test(p));
  return { url, mailto: mailto ? mailto.slice(7) : undefined };
}
