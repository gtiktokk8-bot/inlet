import type { ReactNode } from 'react';
import type { Kind } from './lib/types';

const PATHS: Record<string, ReactNode> = {
  code: (<><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>),
  security: <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" />,
  payment: (<><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M3 10h18" /></>),
  bill: (<><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M3 10h18" /></>),
  renewal: (<><path d="M4 12a8 8 0 0 1 14-5.3L20 9" /><path d="M20 4v5h-5" /><path d="M20 12a8 8 0 0 1-14 5.3L4 15" /><path d="M4 20v-5h5" /></>),
  deadline: (<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  search: (<><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></>),
  compose: (<><path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></>),
  check: (<><circle cx="12" cy="12" r="9" /><path d="M8.5 12.5l2.5 2.5 4.5-5" /></>),
  stack: <path d="M4 7h16M4 12h16M4 17h16" />,
  people: (<><circle cx="12" cy="9" r="3.5" /><path d="M5 20c1-3.5 4-5 7-5s6 1.5 7 5" /></>),
  chevron: <path d="M9 6l6 6-6 6" />,
  back: <path d="M15 6l-6 6 6 6" />,
  refresh: (<><path d="M20 11a8 8 0 1 0-2.3 6" /><path d="M20 5v6h-6" /></>),
  form: (<><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 9h8M8 13h8M8 17h5" /></>),
};

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name] ?? PATHS.check}
    </svg>
  );
}

export const kindTone: Record<Kind, string> = {
  code: 'blue', security: 'red', payment: 'amber', bill: 'amber', renewal: 'amber', deadline: 'amber', person: 'green', unsure: 'grey', bulk: 'grey',
};

export function initials(name: string, email: string): string {
  const words = (name || email.split('@')[0]).replace(/[^\p{L}\p{N} .]/gu, ' ').split(/[ .]+/).filter(Boolean);
  return ((words[0]?.[0] ?? '?') + (words[1]?.[0] ?? '')).toUpperCase();
}

const TONES = ['green', 'blue', 'purple', 'amber', 'red', 'grey'];
export function Avatar({ name, email, size = 44 }: { name: string; email: string; size?: number }) {
  let h = 0;
  for (const c of email) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <div aria-hidden="true" className={`avatar tone-${TONES[h % TONES.length]}`} style={{ width: size, height: size, fontSize: size * 0.34 }}>
      {initials(name, email)}
    </div>
  );
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** "5 min", "3 hours", "2 days": how long ago, in words. */
export function ago(date: number, now: number): string {
  const d = Math.max(0, now - date);
  if (d < HOUR) return `${Math.max(1, Math.round(d / MIN))} min`;
  if (d < DAY) {
    const h = Math.round(d / HOUR);
    return `${h} hour${h === 1 ? '' : 's'}`;
  }
  const days = Math.round(d / DAY);
  return `${days} day${days === 1 ? '' : 's'}`;
}

export function shortDate(date: number, now: number): string {
  const d = new Date(date);
  if (now - date < DAY && d.getDate() === new Date(now).getDate()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (now - date < 6 * DAY) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function displayName(name: string, email: string): string {
  return name || email.split('@')[0] || email;
}

export function Sheet({ title, onClose, children, action }: { title: string; onClose: () => void; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
      <header className="sheet-bar">
        <button type="button" className="icon-btn" aria-label="Back" onClick={onClose}>
          <Icon name="back" />
        </button>
        <h2>{title}</h2>
        <div className="sheet-action">{action}</div>
      </header>
      <div className="sheet-body">{children}</div>
    </div>
  );
}
