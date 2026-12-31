/**
 * Google sign-in. Mail never touches Inlet's server: the server only swaps a sign-in code for
 * tokens and keeps the refresh token in an encrypted, httpOnly cookie on this device.
 */
export interface Account {
  email: string;
  name: string;
  token?: string;
  exp?: number;
  /** The server holds a refresh token for this account, so it can renew without asking. */
  srv?: boolean;
}

export class AuthError extends Error {
  constructor(public code: 'cancelled' | 'not_granted' | 'need_consent' | 'needs_reauth' | 'offline' | 'failed', message: string, public account?: string) {
    super(message);
  }
}

const CLIENT_ID = '563715878928-ll5nno80bdd0rkaa1l2fmuq28idtht2t.apps.googleusercontent.com'; // public OAuth client ID
const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.modify';
const SCOPES = ['openid', 'email', 'profile', GMAIL_SCOPE].join(' ');
const LS = 'inlet.accounts';

export function loadAccounts(): Account[] {
  try {
    const v = JSON.parse(localStorage.getItem(LS) || '[]');
    return Array.isArray(v) ? v.filter((a) => a && typeof a.email === 'string') : [];
  } catch {
    return [];
  }
}
export function saveAccounts(list: Account[]): void {
  try {
    localStorage.setItem(LS, JSON.stringify(list));
  } catch {
    /* private mode: stay signed in for this visit only */
  }
}

export interface ServerStatus {
  enabled: boolean;
  ai: boolean;
  accounts: { email: string; name: string }[];
}
let server: ServerStatus = { enabled: false, ai: false, accounts: [] };

export async function serverStatus(): Promise<ServerStatus> {
  try {
    const r = await fetch('/api/auth/status', { credentials: 'same-origin', cache: 'no-store' });
    if (r.ok) {
      const j = await r.json();
      if (j && typeof j === 'object' && Array.isArray(j.accounts)) server = j;
    }
  } catch {
    /* offline or no server: fall back to hour-long sign-ins */
  }
  return server;
}

async function post(path: string, data: unknown): Promise<{ ok: boolean; status: number; j: any }> {
  const r = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data ?? {}) });
  let j: any = {};
  try {
    j = await r.json();
  } catch {
    /* empty body */
  }
  return { ok: r.ok, status: r.status, j };
}

const live = (a: Account) => !!a.token && Date.now() < (a.exp ?? 0);
const expiry = (seconds: unknown) => Date.now() + (Number(seconds || 3600) - 90) * 1000;

const inflight = new Map<string, Promise<boolean>>();
function refresh(acc: Account): Promise<boolean> {
  if (!(server.enabled && acc.srv)) return Promise.resolve(false);
  const running = inflight.get(acc.email);
  if (running) return running;
  const p = post('/api/auth/token', { email: acc.email })
    .then((x) => {
      if (x.ok && x.j.access_token) {
        acc.token = x.j.access_token;
        acc.exp = expiry(x.j.expires_in);
        return true;
      }
      if (x.status === 401) {
        acc.srv = false;
        acc.exp = 0;
      }
      return false;
    })
    .catch(() => false)
    .finally(() => inflight.delete(acc.email));
  inflight.set(acc.email, p);
  return p;
}

/** A valid access token for this account, renewed quietly when possible. */
export async function tokenFor(acc: Account, force = false): Promise<string> {
  if (force) acc.exp = 0;
  if (!live(acc)) await refresh(acc);
  if (!live(acc)) throw new AuthError('needs_reauth', `${acc.email} needs to sign in again`, acc.email);
  return acc.token as string;
}

declare const google: any;
function gis(): Promise<void> {
  return new Promise((res, rej) => {
    const t0 = Date.now();
    const check = () => {
      if (typeof google !== 'undefined' && google.accounts?.oauth2) res();
      else if (Date.now() - t0 > 15000) rej(new AuthError('offline', 'Google sign-in did not load. Check your connection.'));
      else setTimeout(check, 60);
    };
    check();
  });
}
const popupError = (e: any) => new AuthError('cancelled', e?.type === 'popup_closed' ? 'Sign-in window closed.' : 'Sign-in was blocked. Allow pop-ups for this site.');

export async function signIn(hint?: string): Promise<Account> {
  await gis();
  if (server.enabled) {
    return new Promise<Account>((res, rej) => {
      const client = google.accounts.oauth2.initCodeClient({
        client_id: CLIENT_ID,
        scope: SCOPES,
        ux_mode: 'popup',
        include_granted_scopes: true,
        select_account: !hint,
        ...(hint ? { login_hint: hint } : {}),
        callback: async (r: any) => {
          if (!r || r.error) return rej(new AuthError('not_granted', r?.error_description || 'Sign-in was cancelled.'));
          try {
            const x = await post('/api/auth/exchange', { code: r.code });
            if (x.status === 409) return rej(new AuthError('need_consent', 'Almost done. Tap sign in once more and approve Inlet so it can keep you signed in.', x.j.email));
            if (x.status === 403) return rej(new AuthError('not_granted', 'Gmail access was not allowed. Sign in again and tick the Gmail box.'));
            if (!x.ok || !x.j.access_token) return rej(new AuthError('failed', "Sign-in didn't finish. Try again."));
            res({ email: x.j.email, name: x.j.name || '', token: x.j.access_token, exp: expiry(x.j.expires_in), srv: true });
          } catch {
            rej(new AuthError('offline', 'No connection.'));
          }
        },
        error_callback: (e: any) => rej(popupError(e)),
      });
      client.requestCode();
    });
  }
  // No server secret configured: sign in for an hour at a time, entirely in the browser.
  return new Promise<Account>((res, rej) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPES,
      callback: async (t: any) => {
        if (t.error) return rej(new AuthError('not_granted', t.error_description || t.error));
        if (!google.accounts.oauth2.hasGrantedAllScopes(t, GMAIL_SCOPE)) return rej(new AuthError('not_granted', 'Gmail access was not allowed. Sign in again and tick the Gmail box.'));
        try {
          const u = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${t.access_token}` } }).then((r) => r.json());
          const email = String(u.email || '').toLowerCase();
          if (!email) throw new Error('no email');
          res({ email, name: u.name || '', token: t.access_token, exp: expiry(t.expires_in) });
        } catch {
          rej(new AuthError('failed', 'Could not read your Google profile.'));
        }
      },
      error_callback: (e: any) => rej(popupError(e)),
    });
    client.requestAccessToken(hint ? { prompt: '', login_hint: hint } : { prompt: 'select_account consent' });
  });
}

export async function signOut(acc: Account): Promise<void> {
  if (server.enabled) await post('/api/auth/remove', { email: acc.email }).catch(() => undefined);
  else if (acc.token && typeof google !== 'undefined') {
    try {
      google.accounts.oauth2.revoke(acc.token, () => undefined);
    } catch {
      /* already gone */
    }
  }
}
