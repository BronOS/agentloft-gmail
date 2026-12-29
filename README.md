# Gmail for agentloft

A plugin for [agentloft](https://github.com/BronOS/agentloft): it gives the unread mail of one Gmail account to Inbox, and shows a mail
when you open it there. It marks mail read or unread, and does nothing else to it.

It signs in with a Google app of your own. After you install it, Settings › Plugins › Gmail has the steps for making one. The sign-in is
kept sealed by agentloft; mail is fetched from Google by the plugin on your computer and goes nowhere else, unless you send it to an agent
yourself. Pictures on the web are not loaded until you press Show pictures.

It is installed as any plugin: Settings › Plugins, from a git tag, or from a folder for working on it.

## Tests

They need a checkout of agentloft with its tools (`pnpm install`, `scripts/fetch-deno`). It is looked for at `../agentloft`; `AGENTLOFT`
names another folder.

```sh
node scripts/test.mjs                 # node, deno, lint and types
node scripts/test.mjs e2e             # in Chromium and WebKit, against a test daemon of that checkout
```

For the last one build the daemon there first: `pnpm -C client build`, then
`cargo build -p agentloft-daemon -p aloft -p stand-in-agent`. No test reaches Google or uses a real account.
