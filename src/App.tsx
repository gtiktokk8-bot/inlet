import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Compose, Reader } from './Reader';
import { AuthError, loadAccounts, saveAccounts, serverStatus, signIn, signOut, type Account } from './lib/auth';
import { DemoSource } from './lib/demo';
import { GmailSource } from './lib/gmail';
import { classify, sortInbox, unsubscribeTarget, type Sender } from './lib/sort';
import type { Item, MailSource, Overrides, Thread } from './lib/types';
import { Everything, MailList, NeedsYou, People, type Actions } from './screens';
import { Icon, Sheet } from './ui';

type Tab = 'needs' | 'rest' | 'people';
interface Toast {
  id: number;
  text: string;
  undo?: () => void;
}
type Panel =
  | null
  | { type: 'read'; item: Item; reply: boolean }
  | { type: 'compose' }
  | { type: 'list'; title: string; items: Item[] }
  | { type: 'search' }
  | { type: 'accounts' };

const RULES = 'inlet.rules';
function loadOverrides(): Overrides {
  try {
    const v = JSON.parse(localStorage.getItem(RULES) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

const key = (t: Thread) => `${t.account}|${t.id}`;

export default function App() {
  const [accounts, setAccounts] = useState<Account[]>(loadAccounts);
  const [demo, setDemo] = useState(() => new URLSearchParams(window.location.search).has('demo'));
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState('');
  const [reauth, setReauth] = useState<string[]>([]);
  const [overrides, setOverrides] = useState<Overrides>(loadOverrides);
  const [tab, setTab] = useState<Tab>('needs');
  const [panel, setPanel] = useState<Panel>(null);
  const [behind, setBehind] = useState<Panel>(null); // the list a reader was opened from
  const [toast, setToast] = useState<Toast | null>(null);
  const [now, setNow] = useState(Date.now());
  const [signingIn, setSigningIn] = useState(false);
  const [signInError, setSignInError] = useState('');
  const [ready, setReady] = useState(false);
  const demoSource = useRef<DemoSource | null>(null);
  const lastLoad = useRef(0);

  const persist = useCallback(() => {
    setAccounts((list) => {
      saveAccounts(list);
      return list;
    });
  }, []);

  const sources = useMemo<MailSource[]>(() => {
    if (demo) {
      demoSource.current ??= new DemoSource();
      return [demoSource.current];
    }
    return accounts.map((a) => new GmailSource(a, persist));
  }, [demo, accounts, persist]);

  const notify = useCallback((text: string, undo?: () => void) => setToast({ id: Date.now(), text, undo }), []);

  const load = useCallback(async () => {
    if (!sources.length) return;
    setLoading(true);
    setProblem('');
    lastLoad.current = Date.now();
    const results = await Promise.allSettled(sources.map((s) => s.load()));
    const got: Thread[] = [];
    const expired: string[] = [];
    let failed = '';
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') got.push(...r.value);
      else if (r.reason instanceof AuthError) expired.push(sources[i].account);
      else failed = r.reason?.message || 'Could not load mail.';
    });
    // Keep what is on screen for any account that failed this time.
    setThreads((old) => [...got, ...old.filter((t) => results[sources.findIndex((s) => s.account === t.account)]?.status === 'rejected')]);
    setReauth(expired);
    setProblem(failed);
    setNow(Date.now());
    setLoading(false);
  }, [sources]);

  useEffect(() => {
    serverStatus().finally(() => setReady(true));
  }, []);
  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);
  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    const wake = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastLoad.current > 120_000) void load();
    };
    document.addEventListener('visibilitychange', wake);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [load]);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast((cur) => (cur?.id === toast.id ? null : cur)), toast.undo ? 7000 : 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const sorted = useMemo(() => sortInbox(threads, now, overrides), [threads, now, overrides]);
  const sourceFor = (account: string) => sources.find((s) => s.account === account);

  async function addAccount(hint?: string) {
    setSigningIn(true);
    setSignInError('');
    try {
      const acc = await signIn(hint);
      setDemo(false);
      setAccounts((list) => {
        const next = [...list.filter((a) => a.email !== acc.email), acc];
        saveAccounts(next);
        return next;
      });
      setReauth((r) => r.filter((e) => e !== acc.email));
    } catch (e: any) {
      if (!(e instanceof AuthError && e.code === 'cancelled')) setSignInError(e?.message || 'Sign-in failed.');
    } finally {
      setSigningIn(false);
    }
  }

  async function removeAccount(acc: Account) {
    await signOut(acc);
    setAccounts((list) => {
      const next = list.filter((a) => a.email !== acc.email);
      saveAccounts(next);
      return next;
    });
    setThreads((list) => list.filter((t) => t.account !== acc.email));
  }

  function archive(items: Item[], label: string) {
    if (!items.length) return;
    const gone = new Set(items.map((i) => key(i.t)));
    const removed = threads.filter((t) => gone.has(key(t)));
    const perAccount = new Map<string, Thread[]>();
    removed.forEach((t) => perAccount.set(t.account, [...(perAccount.get(t.account) || []), t]));
    setThreads((list) => list.filter((t) => !gone.has(key(t))));
    const run = (undo: boolean) => Promise.all([...perAccount].map(([account, ts]) => (undo ? sourceFor(account)?.unarchive(ts) : sourceFor(account)?.archive(ts))));
    const restore = () => setThreads((list) => [...list, ...removed.filter((t) => !list.some((x) => key(x) === key(t)))]);
    run(false)
      .then(() =>
        notify(`Archived ${label}`, () => {
          restore();
          run(true).catch(() => notify('Could not undo. Check your connection.'));
        }),
      )
      .catch((e) => {
        restore();
        notify(e?.message || 'Could not archive. Nothing was changed.');
      });
  }

  function open(item: Item, reply = false) {
    setBehind(panel && panel.type !== 'read' ? panel : null);
    setPanel({ type: 'read', item, reply });
    if (item.t.unread) {
      setThreads((list) => list.map((t) => (key(t) === key(item.t) ? { ...t, unread: false } : t)));
      sourceFor(item.t.account)?.markRead(item.t).catch(() => undefined);
    }
  }

  function override(email: string, value: 'needs' | 'bulk' | null) {
    setOverrides((cur) => {
      const next = { ...cur };
      if (value) next[email] = value;
      else delete next[email];
      try {
        localStorage.setItem(RULES, JSON.stringify(next));
      } catch {
        /* keeps for this visit only */
      }
      return next;
    });
    notify(value === 'bulk' ? 'This sender will always be bundled.' : value === 'needs' ? 'This sender will always show on Needs you.' : 'Rule removed.');
    setPanel(behind);
  }

  async function unsubscribe(s: Sender) {
    const target = unsubscribeTarget(s.unsubscribe);
    const source = sourceFor(s.items[0].t.account);
    if (target.url) window.open(target.url, '_blank', 'noopener,noreferrer');
    else if (target.mailto && source) {
      const [to, query = ''] = target.mailto.split('?');
      const subject = new URLSearchParams(query).get('subject') || 'unsubscribe';
      try {
        await source.send({ to, subject, body: 'unsubscribe' });
      } catch {
        notify('Could not send the unsubscribe request.');
        return;
      }
    } else return;
    archive(s.items, `${s.count} from ${s.name}`);
  }

  const act: Actions = {
    open,
    archive,
    unsubscribe,
    copy: (code) => {
      const digits = code.replace(/\s/g, '');
      navigator.clipboard?.writeText(digits).then(
        () => notify(`Copied ${code}`),
        () => notify(`Your code is ${code}`),
      );
    },
    showList: (title, items) => setPanel({ type: 'list', title, items }),
    compose: () => setPanel({ type: 'compose' }),
    search: () => setPanel({ type: 'search' }),
    accounts: () => setPanel({ type: 'accounts' }),
    refresh: () => void load(),
    goTo: setTab,
    me: demo ? 'D' : (accounts[0]?.name || accounts[0]?.email || '?')[0].toUpperCase(),
  };

  if (!ready) return <div className="app" />;
  if (!demo && accounts.length === 0) {
    return (
      <div className="app">
        <SignIn busy={signingIn} error={signInError} onSignIn={() => addAccount()} onDemo={() => setDemo(true)} />
      </div>
    );
  }

  const screen = { sorted, now, multi: sources.length > 1, loading, act };
  const liveItems = (items: Item[]) => items.filter((i) => threads.some((t) => key(t) === key(i.t)));

  return (
    <div className="app">
      {(demo || reauth.length > 0 || problem) && (
        <div className="banner" role="status">
          {demo ? (
            <>
              <span className="grow">Demo inbox. None of this is real mail.</span>
              <button type="button" className="btn small" disabled={signingIn} onClick={() => addAccount()}>Sign in</button>
            </>
          ) : reauth.length > 0 ? (
            <>
              <span className="grow">{reauth[0]} needs to sign in again.</span>
              <button type="button" className="btn small" disabled={signingIn} onClick={() => addAccount(reauth[0])}>Sign in</button>
            </>
          ) : (
            <>
              <span className="grow">{problem}</span>
              <button type="button" className="btn small" onClick={() => void load()}>Retry</button>
            </>
          )}
        </div>
      )}
      {signInError && <div className="banner error" role="alert">{signInError}</div>}

      {tab === 'needs' && <NeedsYou {...screen} />}
      {tab === 'rest' && <Everything {...screen} />}
      {tab === 'people' && <People {...screen} />}

      <nav className="tabs" aria-label="Sections">
        <button type="button" aria-current={tab === 'needs' ? 'page' : undefined} onClick={() => setTab('needs')}>
          <Icon name="check" size={24} />
          Needs you
        </button>
        <button type="button" aria-current={tab === 'rest' ? 'page' : undefined} onClick={() => setTab('rest')}>
          <Icon name="stack" size={24} />
          Everything else
        </button>
        <button type="button" aria-current={tab === 'people' ? 'page' : undefined} onClick={() => setTab('people')}>
          <Icon name="people" size={24} />
          People
        </button>
      </nav>

      {panel?.type === 'list' && (
        <Sheet
          title={panel.title}
          onClose={() => setPanel(null)}
          action={
            liveItems(panel.items).length > 0 && (
              <button type="button" className="btn small" onClick={() => { archive(liveItems(panel.items), `${liveItems(panel.items).length} emails`); setPanel(null); }}>
                Archive all
              </button>
            )
          }
        >
          <MailList items={liveItems(panel.items)} now={now} onOpen={(it) => open(it)} />
        </Sheet>
      )}
      {panel?.type === 'search' && <Search sources={sources} now={now} overrides={overrides} onOpen={(it) => open(it)} onClose={() => setPanel(null)} />}
      {panel?.type === 'compose' && <Compose sources={sources} onClose={() => setPanel(null)} onSent={() => void load()} notify={notify} />}
      {panel?.type === 'read' && sourceFor(panel.item.t.account) && (
        <Reader
          item={panel.item}
          source={sourceFor(panel.item.t.account) as MailSource}
          now={now}
          focusReply={panel.reply}
          overrides={overrides}
          onOverride={override}
          onArchive={(it) => { archive([it], '1 email'); setPanel(behind); }}
          onSent={() => void load()}
          onClose={() => setPanel(behind)}
          notify={notify}
        />
      )}
      {panel?.type === 'accounts' && (
        <Sheet title="Accounts" onClose={() => setPanel(null)}>
          <div className="pad">
            {demo && <p className="sub">You are looking at the demo inbox. Sign in to see your own mail.</p>}
            <div className="group">
              {accounts.map((a) => (
                <div className="row" key={a.email}>
                  <span className="col grow">
                    <span className="title sm">{a.name || a.email}</span>
                    <span className="detail clip">{a.email}</span>
                  </span>
                  <button type="button" className="btn" onClick={() => void removeAccount(a)}>Sign out</button>
                </div>
              ))}
              <button type="button" className="row tap" disabled={signingIn} onClick={() => addAccount()}>
                <span className="grow title sm">{signingIn ? 'Waiting for Google…' : 'Add a Gmail account'}</span>
                <Icon name="chevron" size={16} />
              </button>
            </div>
            <p className="hint left">Your mail goes straight from this device to Gmail. Inlet's server never sees it, and nothing is sent to an AI.</p>
            <p className="hint left">Inlet {__BUILD__}</p>
          </div>
        </Sheet>
      )}

      {toast && (
        <div className="toast" role="status">
          <span className="grow">{toast.text}</span>
          {toast.undo && (
            <button type="button" onClick={() => { toast.undo?.(); setToast(null); }}>
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function SignIn({ busy, error, onSignIn, onDemo }: { busy: boolean; error: string; onSignIn(): void; onDemo(): void }) {
  return (
    <main className="signin">
      <img src="/icon-180.png" alt="" width="84" height="84" />
      <h1>Inlet</h1>
      <p className="sub">See what needs you. Clear the rest in one tap.</p>
      <button type="button" className="btn primary wide" disabled={busy} onClick={onSignIn}>
        {busy ? 'Waiting for Google…' : 'Sign in with Google'}
      </button>
      <button type="button" className="btn wide" onClick={onDemo}>
        Try the demo inbox
      </button>
      {error && <p className="error" role="alert">{error}</p>}
      <p className="hint">Your mail goes straight from this device to Gmail. Inlet's server never sees it.</p>
    </main>
  );
}

function Search({ sources, now, overrides, onOpen, onClose }: { sources: MailSource[]; now: number; overrides: Overrides; onOpen(it: Item): void; onClose(): void }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Item[] | null>(null);
  const [error, setError] = useState('');
  async function run(e: FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    setBusy(true);
    setError('');
    try {
      const found = (await Promise.all(sources.map((s) => s.search(q.trim())))).flat();
      setResults(found.sort((a, b) => b.date - a.date).map((t) => classify(t, now, overrides)));
    } catch (err: any) {
      setError(err?.message || 'Search failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title="Search" onClose={onClose}>
      <form className="search-form" onSubmit={run}>
        <label className="sr" htmlFor="search-q">Search all mail</label>
        <input id="search-q" type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search all mail, archived too" />
        <button type="submit" className="btn primary" disabled={busy}>{busy ? '…' : 'Search'}</button>
      </form>
      {error && <p className="error pad">{error}</p>}
      {results && <MailList items={results} now={now} onOpen={onOpen} />}
    </Sheet>
  );
}
