# Gmail, a plugin for agentloft

A source for Inbox (`bronos.gmail`): it signs in at Google with the person's own Google app, gives their unread mail as a feed, and draws
one conversation, with agentloft's notes on it. It does not sort, hide or rank, and writes nothing at Google but the read mark. It is
installed like anyone's plugin and has only what the public API gives.

In the agentloft checkout (`../agentloft`): `docs/plugins/guide.md` is the plugin API, `docs/plugins/inbox-feed.md` the contract of a source,
`docs/design/022-inbox/design.md` the design of the family.

## Layout

- `plugin.json`: the manifest. `backend/main.ts` puts the parts together.
- `backend/google.js`: Google's addresses and the one `fetch`; tests put another file in its place. `http.js` is the only way to the Gmail
  API, `account.js` the sign-in.
- `source.js` looks and answers, `poll.js`, `doubt.js` and `limit.js` say when it looks, `feed.js` numbers the list and tells what changed (it knows
  nothing of Gmail), `keep.js` keeps the list.
- `mails.js` has what is open. `sanitize.js` makes a mail's HTML a tree of allowed elements, `views/mail/draw.js` builds them one by one.
  `saying.js` makes the text an agent gets.
- `about.js`: which issue the mail of a view is about, for one that was opened from a tracker ("Mails about an item" in the contract). `main.ts`
  has the press on the switch, and the mark that is the issue's too.
- `views/settings/` is the Account card in Settings, `views/mail/` one conversation: `places` in `mails.js` says which of
  its messages is new, open or folded, as it was when the person opened it (`placesOf`, `document.js`).
- `testkit/agentloft.mjs`: the one place that finds the agentloft checkout. `testkit/google/`: Google for the tests: the sign-in and token
  server, the file that takes the place of `backend/google.js`, `mailbox.js`, which answers as Gmail's reference says, and `pictures.ts`, the
  servers a mail's pictures are on.
- `testkit/tracker/`: a made-up tracker, with the real Inbox in `e2e/mail-issue.spec.ts`; `testkit/inbox.mjs` finds that plugin
  (`../agentloft-inbox`, or `AGENTLOFT_INBOX`).
- `e2e/agentloft.ts`: what the specs take from the checkout. `e2e/google.ts` links a copy of the plugin, with Google's stand-in in it, in a
  test daemon. `gmail-look.spec.ts` and `gmail-seen.spec.ts` need no daemon: the plugin's page alone, with a stand-in for `view.js`.

## Commands

- `node scripts/test.mjs` runs `node`, `deno`, `lint` and `types`; name one to run it alone. Deno is the checkout's pinned one, never one from PATH.
- `node scripts/test.mjs e2e [--project=chromium] [e2e/gmail.spec.ts] …`: the specs, against the daemon built in the checkout (`README.md` says
  how). From an agentloft tab: `env -u AGENTLOFT_TOKEN`. On a Mac no `--trace on` with WebKit: its pictures crash the login session.
- `e2e/install.spec.ts` installs the last commit, so commit before it says anything of a change.
- `node scripts/test.mjs picture`, after the look changed: draws `screenshot.png` again.
- `types` reads agentloft's types at `../agentloft`, whatever `AGENTLOFT` says.

## Rules

- No mail's HTML is ever in a page. A mail reaches its page only as a tree with listed elements, attributes and values, whatever a sender
  writes (`soup of hostile pieces is always clean`, `test/sanitize.test.mjs`).
- Nothing is asked of the web before the person presses "Show pictures", nor of a private address after it; the pictures then come through the
  daemon (`e2e/gmail-mail.spec.ts`).
- An agent gets nothing of a mail that the person had no way to see, unmarked: each word it gets has, on the page, a readable size, a colour
  apart from what is really painted behind it, and a place that can be scrolled to and is told about (random hostile mails,
  `e2e/gmail-seen.spec.ts`; `SEED=1 SEEDS=5000` for many more by hand).
- What another plugin says a mail is about is checked as strictly as a mail (`test/about.test.mjs`), counts only from the plugin that has the
  issue, and only names it: it goes to that plugin alone, and to no guest. The switch is outside `#mail`, so it is in no note and nothing an agent gets.
- The press on Issue is handed on before anything is waited for: agentloft hands a click on for 2 s only. To name another plugin in a call the
  manifest has to say `collects`; with `uses` alone only the project's pick can be asked.
- Nothing is marked read that the person has not seen: a mark in an opened mail, and one another plugin asks for with `until`, goes up to a
  time, and Gmail is asked right before it (`a mark up to a time asks Gmail right before it`, `test/source.test.mjs`).
- No loop over a mail grows faster than the mail (`four times the mail is about four times the work`).
- `http.js` calls only the addresses it lists: GET, and one POST, `threads/{id}/modify`, with only `UNREAD` (`test/http.test.mjs`).
- No token, secret, address or mail is in a log, an error or a file but the plugin's own storage, which has the list and no whole mail
  (`e2e/gmail.spec.ts`, `e2e/gmail-mail.spec.ts`).
- No test reaches Google or uses a real account, and every mail in them is made up. No private data in this repository.
- No link out of this folder may be in it (`node_modules` included): agentloft then refuses to link it.
