# Inlet

Email that shows what needs you and clears the rest.

Inlet sorts an inbox into three places:

- **Needs you**: sign-in codes, security alerts, failed payments, bills, renewals, deadlines, and real people who are waiting on a reply. Repeat notices about one problem show as one card. Codes disappear when they expire.
- **Everything else**: newsletters, promotions, social and receipts, bundled. Archive it all in one tap (with Undo), or unsubscribe from the loudest senders.
- **People**: real conversations only, split into "waiting on you" and "waiting on them".

There is also a **Not sure** pile for mail Inlet cannot classify, and every email has a "Why is this here?" with a one-tap rule to always show or always bundle that sender.

## Privacy model

- Mail goes straight from the browser to the Gmail API. Inlet's server never sees it.
- The server (`api/`) only swaps a Google sign-in code for tokens and keeps the refresh token in an encrypted, httpOnly cookie on the device.
- Sorting is plain rules that run on the device (`src/lib/sort.ts`). No AI is involved, and nothing is sent to one.
- Email HTML is sanitised and shown in a sandboxed frame that cannot run scripts. Remote images stay blocked until you tap "Show images".

## Run it

```sh
npm install
npm run dev      # local app; add ?demo to the address for the made-up inbox
npm test         # sorting, Gmail mapping and sanitising tests
npm run build    # type-check and build to dist/
```

`?demo` (or "Try the demo inbox" on the sign-in screen) loads a made-up inbox, so the app can be tried without a Google account.

## Layout

| Path | What it is |
| --- | --- |
| `src/lib/sort.ts` | The sorting engine: `classify`, `sortInbox`, loudest senders, bundles |
| `src/lib/gmail.ts` | Gmail API client and the mapping from Gmail's JSON |
| `src/lib/auth.ts` | Google sign-in and token renewal |
| `src/lib/sanitize.ts` | Makes email HTML safe to display |
| `src/lib/demo.ts` | The made-up demo inbox |
| `src/screens.tsx` | The three tabs and the plain mail list |
| `src/Reader.tsx` | Reading a thread, replying, composing |
| `src/App.tsx` | App state: accounts, loading, archive and undo, panels |
| `api/` | Vercel functions for sign-in (unchanged from version 1) |

## Deploying

Vercel builds this with `npm run build` and serves `dist/` (see `vercel.json`). Google sign-in only works on addresses listed as authorised JavaScript origins on the Google OAuth client, and `GOOGLE_CLIENT_SECRET` must be set for sign-ins that last longer than an hour.

## Not done yet

- Only Gmail. Outlook and iCloud accounts are not supported.
- The sorting rules are tested on made-up inboxes. They need trying on more real ones.
- No "start fresh" for an inbox with thousands of old unread emails.
- No push notifications.
- The Google project is still in testing mode, which limits who can sign in.
