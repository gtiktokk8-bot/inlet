import { describe, expect, it } from 'vitest';
import { classify, loudest, sortInbox, unsubscribeTarget } from './sort';
import type { Thread } from './types';

const NOW = Date.parse('2026-12-31T12:00:00Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type Opt = Partial<Thread> & { ago?: number; list?: boolean; cat?: string; email?: string };
let n = 0;
function mk(name: string, subject: string, o: Opt = {}): Thread {
  n += 1;
  const email = o.email ?? `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`;
  return {
    id: `t${n}`,
    account: 'me@example.com',
    subject,
    snippet: o.snippet ?? '',
    date: NOW - (o.ago ?? HOUR),
    from: { name, email },
    unread: o.unread ?? true,
    labels: ['INBOX', ...(o.cat ? [`CATEGORY_${o.cat}`] : [])],
    count: o.count ?? 1,
    lastFromMe: o.lastFromMe ?? false,
    hasMine: o.hasMine ?? false,
    listUnsubscribe: o.list ? '<https://example.com/unsub>' : undefined,
    bulkHeader: o.bulkHeader ?? false,
    messageIds: [`m${n}`],
  };
}
const auto = (name: string, subject: string, o: Opt = {}) => mk(name, subject, { email: `notifications@${name.toLowerCase().replace(/[^a-z]+/g, '')}.example`, cat: 'UPDATES', ...o });
const promo = (name: string, subject: string, o: Opt = {}) => mk(name, subject, { email: `news@${name.toLowerCase().replace(/[^a-z]+/g, '')}.example`, cat: 'PROMOTIONS', list: true, ...o });
const news = (name: string, subject: string, o: Opt = {}) => mk(name, subject, { email: `newsletter@${name.toLowerCase().replace(/[^a-z]+/g, '')}.example`, cat: 'UPDATES', list: true, ...o });
const human = (name: string, subject: string, o: Opt = {}) => mk(name, subject, { cat: 'PERSONAL', ...o });

/** Six made-up inboxes for people aged 18 to 32. true = belongs on "Needs you". */
const INBOXES: Record<string, [Thread, boolean][]> = {
  'college freshman': [
    [auto('Canvas', 'Assignment due tomorrow: BIO 101 Lab Report 3'), true],
    [auto('Financial Aid', 'Action required: missing document for your aid verification'), true],
    [human('Prof. Alvarez', 'Re: extension on lab report?', { hasMine: true }), true],
    [news('Student Union', 'This week: free pizza Friday'), false],
    [auto('Campus Account', 'Your verification code is 771204', { ago: 2 * 60_000 }), true],
    [auto('Tunely', 'Your Student plan renews Jan 4 for $5.99'), true],
    [auto('DashEats', 'Your order is on its way'), false],
    [mk('Photogram', 'mia, see what you missed', { cat: 'SOCIAL', list: true, email: 'hello@photogram.example' }), false],
    [promo('Stylo', '70% off ends tonight'), false],
    [human('Mom', 'flight info for winter break'), true],
  ],
  'senior job-hunting': [
    [human('Maya Chen', 'Interview availability next week?', { email: 'maya.chen@brightline.example' }), true],
    [auto('Northwind Careers', 'Your application was received'), false],
    [auto('Northwind Careers', 'Complete your assessment within 3 days'), true],
    [news('LinkUp', '5 new jobs for you'), false],
    [auto('CampusHire', 'Career fair tomorrow, register by 5 PM'), true],
    [human('R. Patel', 'Lease renewal, need your answer by the 15th'), true],
    [auto('Harbor Bank', 'Your statement is ready'), false],
    [auto('Harbor Bank', 'Security alert: new sign-in from Chrome on Windows'), true],
    [auto('PayPath', 'Sam requested $34.50 for utilities'), true],
    [news('The Daily Pitch', 'Five things to know today'), false],
    [auto('Loan Servicer', 'Your first payment is due Feb 1'), true],
    [auto('Google', '482913 is your verification code', { ago: 60_000 }), true],
  ],
  'grad student': [
    [human('Dr. Okafor', 'Draft comments attached, can we meet Thursday?'), true],
    [human('Sam Lee', 'Question about grading on problem set 4'), true],
    [news('Dept List', 'Seminar Friday 3pm'), false],
    [auto('Journal Office', 'Decision on your manuscript: revise within 30 days'), true],
    [promo('Conference', 'Early-bird registration ends Jan 5'), false],
    [auto('Review Board', 'Protocol renewal due in 14 days'), true],
    [auto('Library', 'Item due back tomorrow'), true],
    [auto('Video Calls', 'Cloud recording available'), false],
    [auto('Store', 'Delivered: your package'), false],
    [auto('Payroll', 'Your pay stub is available'), false],
  ],
  'shift lead': [
    [auto('ShiftBoard', 'New schedule posted: you work Saturday 7 AM'), true],
    [auto('ShiftBoard', 'Marcus wants to swap shifts, respond by 6 PM'), true],
    [auto('Northline Mobile', 'Your bill of $65.00 is due Jan 3'), true],
    [auto('Northline Mobile', 'Payment unsuccessful'), true],
    [auto('Apartment Portal', 'Rent is due in 3 days'), true],
    [auto('TixNow', 'Your tickets for Saturday are ready'), true],
    [auto('Cash App', 'Your sign-in code is 204518', { ago: 5 * 60_000 }), true],
    [auto('Gym', 'Membership renews tomorrow: $39.99'), true],
    [promo('Kicks Drop', 'Launch day: new colorway'), false],
    [auto('ClipTok', 'New login to your account'), true],
    [auto('Rides', 'Your Tuesday trip receipt'), false],
    [promo('DashEats', '$5 off your next order'), false],
  ],
  'office worker': [
    [human('Dana Reyes', 'Need the Q4 numbers by EOD Thursday'), true],
    [auto('Tracker', '[PROJ-241] was assigned to you'), false],
    [auto('Calendar', 'Invitation: Budget review, Thu 2 PM'), true],
    [auto('HR', 'Open enrollment closes Friday'), true],
    [auto('Expenses', 'Expense report rejected: receipt missing'), true],
    [human('Client', 'Re: contract redlines', { hasMine: true }), true],
    [news('Vendor', 'Product update: December'), false],
    [news('Comms', 'All-hands recap'), false],
    [auto('Airline', 'Check in now for your flight tomorrow'), true],
    [auto('Dental Office', 'Please confirm your appointment Tuesday 9 AM'), true],
    [auto('StreamBox', 'Your free trial ends in 2 days'), true],
    [auto('Card Issuer', 'Payment due in 5 days'), true],
  ],
  'freelance creator': [
    [human('Client', 'Question about invoice 114'), true],
    [auto('Form Tool', 'New submission: Contact form'), true],
    [human('Jo Park', 'Paid partnership inquiry'), true],
    [auto('Payments', 'Payout failed: update your bank details'), true],
    [auto('Tax Software', 'Estimated taxes due Jan 15'), true],
    [auto('Domains', 'yourname.example expires in 7 days'), true],
    [auto('Video Platform', 'Copyright claim on your video'), true],
    [auto('Video Platform', 'Security alert: new sign-in'), true],
    [auto('Design Suite', 'Your subscription renews in 3 days for $59.99'), true],
    [news('Creator Weekly', "This week's trends"), false],
    [promo('Gear Shop', 'FINAL HOURS: 30% off ends tonight'), false],
    [mk('Photogram', 'You have 14 new notifications', { cat: 'SOCIAL', list: true, email: 'hello@photogram.example' }), false],
  ],
};

describe('sorting made-up 18-32 inboxes', () => {
  const all = Object.values(INBOXES).flat();
  const surfaced = (t: Thread) => classify(t, NOW).kind !== 'bulk';

  it('puts at least 9 in 10 things that need the person on the home screen', () => {
    const need = all.filter(([, should]) => should);
    const missed = need.filter(([t]) => !surfaced(t)).map(([t]) => `${t.from.name}: ${t.subject}`);
    expect(missed.length / need.length, `missed: ${missed.join(' | ')}`).toBeLessThanOrEqual(0.1);
  });

  it('keeps newsletters, promotions and receipts off the home screen', () => {
    const noise = all.filter(([, should]) => !should);
    const leaked = noise.filter(([t]) => surfaced(t)).map(([t]) => `${t.from.name}: ${t.subject}`);
    expect(leaked, leaked.join(' | ')).toHaveLength(0);
  });
});

describe('classify', () => {
  it('reads the code out of a sign-in email and expires it', () => {
    const t = auto('Harbor Bank', 'Your sign-in code', { snippet: 'Your code is 482913. It is valid for 10 minutes.', ago: 3 * 60_000 });
    const live = classify(t, NOW);
    expect(live.kind).toBe('code');
    expect(live.code).toBe('482 913');
    expect(classify(t, NOW + 20 * 60_000).kind).toBe('bulk');
  });

  it('does not fall for urgent-sounding marketing', () => {
    expect(classify(promo('Gear Shop', 'FINAL HOURS | 30% Off Ends Tonight!'), NOW).kind).toBe('bulk');
    expect(classify(promo('Printly', 'Need a gift ASAP? Expires Dec 16'), NOW).kind).toBe('bulk');
    // A mailing-list sender shouting "action needed" goes to "Not sure", not the home screen.
    expect(classify(news('Cardco', 'ACTION NEEDED: Make a transaction with your card'), NOW).kind).toBe('unsure');
  });

  it('treats a failed payment as needing the person however old it is', () => {
    expect(classify(auto('Shoplane', 'A bill payment failed for your store', { ago: 40 * DAY }), NOW).kind).toBe('payment');
  });

  it('lets old deadlines and alerts drop away', () => {
    expect(classify(auto('Library', 'Item due back tomorrow', { ago: 20 * DAY }), NOW).kind).toBe('bulk');
    expect(classify(auto('Bank', 'Security alert: new sign-in', { ago: 30 * DAY }), NOW).kind).toBe('bulk');
  });

  it('follows the person’s own corrections', () => {
    const t = news('The Daily Pitch', 'Five things to know today');
    expect(classify(t, NOW, { [t.from.email]: 'needs' }).kind).not.toBe('bulk');
    const p = human('Chatty Carl', 'hey');
    expect(classify(p, NOW, { [p.from.email]: 'bulk' }).kind).toBe('bulk');
  });
});

describe('sortInbox', () => {
  it('shows six repeat notices as one card', () => {
    const notices = [1, 3, 5, 7, 9, 11].map((d) => auto('Shoplane', 'A bill payment failed for your store', { ago: d * DAY }));
    const s = sortInbox(notices, NOW);
    expect(s.needs).toHaveLength(1);
    expect(s.needs[0].items).toHaveLength(6);
    expect(s.needs[0].since).toBe(NOW - 11 * DAY);
  });

  it('puts live codes first and splits people into who is waiting on whom', () => {
    const s = sortInbox(
      [
        human('Dana Reyes', 'Signed form by Friday?', { ago: 2 * DAY }),
        human('Marcus Lee', 'Tuesday at 10?', { hasMine: true, lastFromMe: true, ago: 4 * DAY }),
        human('Elena Ruiz', 'Sounds good', { hasMine: true, lastFromMe: true, ago: DAY }),
        auto('Harbor Bank', 'Your verification code is 482913', { ago: 60_000 }),
        news('The Daily Pitch', 'Five things'),
      ],
      NOW,
    );
    expect(s.needs.map((g) => g.kind)).toEqual(['code', 'person']);
    expect(s.waitingOnYou.map((i) => i.t.from.name)).toEqual(['Dana Reyes']);
    expect(s.waitingOnThem.map((i) => i.t.from.name)).toEqual(['Marcus Lee']);
    expect(s.recentPeople.map((i) => i.t.from.name)).toEqual(['Elena Ruiz']);
    expect(s.bulk).toHaveLength(1);
  });
});

describe('loudest senders and unsubscribe', () => {
  it('ranks senders by how much they send', () => {
    const bulk = sortInbox(
      [...Array(5)].map(() => news('The Daily Pitch', 'Five things')).concat([...Array(3)].map(() => promo('Stylo', '20% off'))).concat([news('Rare', 'Monthly note')]),
      NOW,
    ).bulk;
    const top = loudest(bulk);
    expect(top.map((s) => [s.name, s.count])).toEqual([
      ['The Daily Pitch', 5],
      ['Stylo', 3],
    ]);
    expect(top[0].unsubscribe).toContain('https://');
  });

  it('reads both kinds of unsubscribe target', () => {
    expect(unsubscribeTarget('<mailto:leave@example.com?subject=unsubscribe>, <https://example.com/u/1>')).toEqual({
      url: 'https://example.com/u/1',
      mailto: 'leave@example.com?subject=unsubscribe',
    });
    expect(unsubscribeTarget(undefined)).toEqual({});
  });
});
