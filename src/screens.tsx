import { useState } from 'react';
import { BUNDLE_NAMES, byBundle, loudest, type Sender, type Sorted } from './lib/sort';
import type { Group, Item } from './lib/types';
import { Avatar, Icon, ago, displayName, kindTone, ordinal, shortDate } from './ui';

export interface Actions {
  open(item: Item, reply?: boolean): void;
  archive(items: Item[], label: string): void;
  copy(code: string): void;
  unsubscribe(sender: Sender): void;
  showList(title: string, items: Item[]): void;
  compose(): void;
  search(): void;
  accounts(): void;
  refresh(): void;
  goTo(tab: 'needs' | 'rest' | 'people'): void;
  /** Letter shown on the accounts button. */
  me: string;
}

function AccountButton({ act }: { act: Actions }) {
  return (
    <button type="button" className="icon-btn me" aria-label="Accounts" onClick={act.accounts}>
      {act.me}
    </button>
  );
}

interface ScreenProps {
  sorted: Sorted;
  now: number;
  multi: boolean;
  loading: boolean;
  act: Actions;
}

const HOME_LIMIT = 6;

function accountTag(account: string, multi: boolean): string {
  return multi ? ` · ${account.split('@')[0]}` : '';
}

function Card({ g, now, multi, act }: { g: Group; now: number; multi: boolean; act: Actions }) {
  const it = g.latest;
  const t = it.t;
  const who = displayName(t.from.name, t.from.email);
  const repeats = g.items.length;
  let title = t.subject;
  let detail = `${ago(t.date, now)} ago`;
  let warn = false;
  let button = 'Open';
  let primary = () => act.open(it);

  if (g.kind === 'code') {
    title = it.code ?? 'Sign-in link';
    const left = Math.max(1, Math.round(((it.expiresAt ?? now) - now) / 60_000));
    detail = left > 90 ? `Good for about ${Math.round(left / 60)} more hours` : `Disappears in ${left} min`;
    if (it.code) {
      button = 'Copy';
      primary = () => act.copy(it.code as string);
    }
  } else if (g.kind === 'security') {
    button = 'Review';
  } else if (g.kind === 'payment') {
    button = 'Fix';
    if (repeats > 1) {
      detail = `${ordinal(repeats)} notice since ${new Date(g.since).toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
      warn = true;
    }
  } else if (g.kind === 'person') {
    detail = t.snippet;
    button = 'Reply';
    primary = () => act.open(it, true);
  }
  const viaForm = it.why.includes('contact form');
  if (viaForm) title = 'New inquiry from your website';
  const sender = g.kind === 'person' ? `${viaForm ? `via ${who}` : who} · waiting ${ago(t.date, now)}` : who;

  return (
    <div className="card">
      <button type="button" className="card-main" onClick={() => act.open(it)}>
        {g.kind === 'person' && !viaForm ? (
          <Avatar name={t.from.name} email={t.from.email} size={36} />
        ) : (
          <div className={`tile tone-${kindTone[g.kind]}`}>
            <Icon name={viaForm ? 'form' : g.kind} />
          </div>
        )}
        <div className="card-text">
          <div className="meta">{sender + accountTag(t.account, multi)}</div>
          <div className={g.kind === 'code' && it.code ? 'code' : 'title'}>{title}</div>
          <div className={warn ? 'detail warn' : 'detail'}>{detail}</div>
        </div>
      </button>
      <button type="button" className={g.kind === 'code' || g.kind === 'payment' ? 'btn primary' : 'btn'} onClick={primary}>
        {button}
      </button>
    </div>
  );
}

export function NeedsYou({ sorted, now, multi, loading, act }: ScreenProps) {
  const [all, setAll] = useState(false);
  const shown = all ? sorted.needs : sorted.needs.slice(0, HOME_LIMIT);
  const more = sorted.needs.length - shown.length;
  const count = sorted.needs.length;
  const today = new Date(now).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  return (
    <main className="screen">
      <div className="top">
        <div className="eyebrow">{today}</div>
        <button type="button" className="icon-btn ring" aria-label="Refresh" onClick={act.refresh}>
          <Icon name="refresh" />
        </button>
        <button type="button" className="icon-btn ring" aria-label="Search all mail" onClick={act.search}>
          <Icon name="search" />
        </button>
        <button type="button" className="icon-btn ring" aria-label="New message" onClick={act.compose}>
          <Icon name="compose" />
        </button>
        <AccountButton act={act} />
      </div>
      <h1>Needs you</h1>
      <p className="sub">
        {loading && !count ? 'Checking your mail…' : count ? `${count} thing${count === 1 ? '' : 's'}. Everything else is bundled.` : 'Nothing needs you right now.'}
      </p>

      {count === 0 && !loading && (
        <div className="clear">
          <div className="clear-mark tone-green">
            <Icon name="check" size={30} />
          </div>
          <div className="title">All clear</div>
          <div className="detail">Codes, bills, alerts and people who are waiting will show up here.</div>
        </div>
      )}

      <div className="stack">
        {shown.map((g) => (
          <Card key={g.key} g={g} now={now} multi={multi} act={act} />
        ))}
      </div>
      {more > 0 && (
        <button type="button" className="link-row" onClick={() => setAll(true)}>
          Show {more} more
        </button>
      )}

      {sorted.unsure.length > 0 && (
        <button type="button" className="row-card" onClick={() => act.showList('Not sure', sorted.unsure)}>
          <span className="grow">
            <b>Not sure about {sorted.unsure.length}.</b> Take a look?
          </span>
          <span className="go">Check</span>
        </button>
      )}

      {sorted.bulk.length > 0 && (
        <button type="button" className="bundle-row" onClick={() => act.goTo('rest')}>
          <span className="grow">{sorted.bulk.length} other emails, bundled</span>
          <span className="go">View</span>
          <Icon name="chevron" size={18} />
        </button>
      )}
    </main>
  );
}

export function Everything({ sorted, act }: ScreenProps) {
  const total = sorted.bulk.length;
  const senders = loudest(sorted.bulk).slice(0, 4);
  return (
    <main className="screen">
      <div className="top">
        <div className="eyebrow">{total ? `${total} emails · none need a reply` : 'Nothing bundled'}</div>
        <AccountButton act={act} />
      </div>
      <h1>Everything else</h1>
      {total > 0 ? (
        <>
          <button type="button" className="btn primary wide" onClick={() => act.archive(sorted.bulk, `${total} emails`)}>
            Archive all {total}
          </button>
          <p className="hint">Nothing is deleted. Archived mail stays searchable.</p>
        </>
      ) : (
        <p className="sub">Newsletters, promotions and receipts will collect here.</p>
      )}

      {senders.length > 0 && (
        <section>
          <h3>Loudest senders</h3>
          <div className="group">
            {senders.map((s) => (
              <div className="row" key={s.email}>
                <button type="button" className="row-main" onClick={() => act.showList(s.name, s.items)}>
                  <span className="title sm">{s.name}</span>
                  <span className="detail">
                    {s.count} emails · you opened {s.opened}
                  </span>
                </button>
                {s.unsubscribe ? (
                  <button type="button" className="btn" onClick={() => act.unsubscribe(s)}>
                    Unsubscribe
                  </button>
                ) : (
                  <button type="button" className="btn" onClick={() => act.archive(s.items, `${s.count} from ${s.name}`)}>
                    Archive
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {total > 0 && (
        <section>
          <h3>By type</h3>
          <div className="group">
            {byBundle(sorted.bulk).map((b) => (
              <button type="button" className="row tap" key={b.bundle} onClick={() => act.showList(BUNDLE_NAMES[b.bundle], b.items)}>
                <span className="grow title sm plain">{BUNDLE_NAMES[b.bundle]}</span>
                <span className="detail">{b.items.length}</span>
                <Icon name="chevron" size={16} />
              </button>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

function PersonRow({ it, now, multi, act, button }: { it: Item; now: number; multi: boolean; act: Actions; button?: string }) {
  const t = it.t;
  const viaForm = it.why.includes('contact form');
  return (
    <div className="row">
      <button type="button" className="row-main with-avatar" onClick={() => act.open(it)}>
        {viaForm ? (
          <div className="tile round tone-amber">
            <Icon name="form" />
          </div>
        ) : (
          <Avatar name={t.from.name} email={t.from.email} />
        )}
        <span className="col">
          <span className="title sm">{viaForm ? 'New inquiry' : displayName(t.from.name, t.from.email)}{accountTag(t.account, multi)}</span>
          <span className="detail clip">{t.lastFromMe ? `You: ${t.snippet}` : t.snippet || t.subject}</span>
        </span>
      </button>
      {button ? (
        <button type="button" className={button === 'Reply' ? 'btn primary' : 'btn'} onClick={() => act.open(it, true)}>
          {button}
        </button>
      ) : (
        <span className="detail">{shortDate(t.date, now)}</span>
      )}
    </div>
  );
}

export function People({ sorted, now, multi, act }: ScreenProps) {
  const waiting = sorted.waitingOnYou.length;
  const none = waiting + sorted.waitingOnThem.length + sorted.recentPeople.length === 0;
  return (
    <main className="screen">
      <div className="top">
        <div className="eyebrow">{waiting ? `${waiting} waiting on you` : 'No one is waiting on you'}</div>
        <button type="button" className="icon-btn ring" aria-label="New message" onClick={act.compose}>
          <Icon name="compose" />
        </button>
        <AccountButton act={act} />
      </div>
      <h1>People</h1>
      <button type="button" className="search-box" onClick={act.search}>
        <Icon name="search" size={18} /> Search all mail
      </button>
      {none && <p className="sub">Conversations with real people will show up here. Mailing lists and automated mail never do.</p>}
      {waiting > 0 && (
        <section>
          <h3>Waiting on you</h3>
          <div className="group">
            {sorted.waitingOnYou.map((it) => (
              <PersonRow key={it.t.id} it={it} now={now} multi={multi} act={act} button="Reply" />
            ))}
          </div>
        </section>
      )}
      {sorted.waitingOnThem.length > 0 && (
        <section>
          <h3>Waiting on them</h3>
          <div className="group">
            {sorted.waitingOnThem.map((it) => (
              <PersonRow key={it.t.id} it={it} now={now} multi={multi} act={act} button="Nudge" />
            ))}
          </div>
        </section>
      )}
      {sorted.recentPeople.length > 0 && (
        <section>
          <h3>Recent</h3>
          <div className="group">
            {sorted.recentPeople.map((it) => (
              <PersonRow key={it.t.id} it={it} now={now} multi={multi} act={act} />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

/** A plain list of emails: a bundle, a sender, search results, or the "Not sure" pile. */
export function MailList({ items, now, onOpen }: { items: Item[]; now: number; onOpen: (it: Item) => void }) {
  if (!items.length) return <p className="sub pad">Nothing here.</p>;
  return (
    <div className="group flush">
      {items.map((it) => (
        <button type="button" className="row tap tall" key={`${it.t.account}|${it.t.id}`} onClick={() => onOpen(it)}>
          <span className="col grow">
            <span className={it.t.unread ? 'title sm' : 'title sm plain'}>{displayName(it.t.from.name, it.t.from.email)}</span>
            <span className="detail clip strong">{it.t.subject}</span>
            <span className="detail clip">{it.t.snippet}</span>
          </span>
          <span className="detail">{shortDate(it.t.date, now)}</span>
        </button>
      ))}
    </div>
  );
}
