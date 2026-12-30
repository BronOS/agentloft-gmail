# Gmail for agentloft

A plugin for [agentloft](https://github.com/BronOS/agentloft): it gives the unread mail of one Gmail account to Inbox, and shows a mail
when you open it there. It marks mail read or unread, and does nothing else to it.

Mail is fetched from Google by the plugin on your computer and goes nowhere else, unless you send it to an agent yourself. The sign-in is
kept sealed by agentloft. Pictures on the web are not loaded until you press Show pictures.

A mail that [Jira](https://github.com/BronOS/agentloft-jira) sent about an issue has a switch to that issue above it, when that plugin and Inbox 1.2 are on too.
From 1.0 to 1.1 agentloft asks once for your approval, because Gmail may now ask such a plugin.

It needs agentloft 0.6.0 or newer, and Inbox to list the mail. It is installed as any plugin: Settings › Plugins, from a git tag, or from a folder for working on it.

## Setting it up

Google lets a program into your mail only through an app that is registered there, so you make one of your own, once. It takes about ten
minutes. Settings › Plugins › Gmail has the same steps, with a link to each of Google's pages:

1. Make a project in the Google Cloud console. Any name will do.
2. Turn on the Gmail API in that project.
3. Register the app: a name without "Google" or "Gmail" in it, your email address, and External as the audience.
4. Set it to "In production". While it says "Testing", Google ends every sign-in after 7 days. An app that only you use needs no verification.
5. Make a client of the type Desktop app. Copy its client ID and its client secret into Settings › Plugins › Gmail and save each. Google shows
   the secret only once.
6. Press Sign in there. Google warns that it has not verified the app. It is your own, so choose Advanced, then "Go to" and its name, and
   allow it to use Gmail.

If you made a Desktop app client for Gmail before, for another program, you can use it again: save its ID and secret, and start at step 6.

To take the access back, press Sign out in the same place, or remove the app in your Google account.

## Tests

They need a checkout of agentloft with its tools (`pnpm install`, `scripts/fetch-deno`). It is looked for at `../agentloft`; `AGENTLOFT`
names another folder. `e2e/mail-issue.spec.ts` and the picture take `agentloft-inbox` from beside this one too, or from `AGENTLOFT_INBOX`; the spec needs one that knows `openFor`.

```sh
node scripts/test.mjs                 # node, deno, lint and types
node scripts/test.mjs e2e             # in Chromium and WebKit, against a test daemon of that checkout
```

For the last one build the daemon there first: `pnpm -C client build`, then
`cargo build -p agentloft-daemon -p aloft -p stand-in-agent`. No test reaches Google or uses a real account.

## Licence

MIT, see [LICENSE](LICENSE).
