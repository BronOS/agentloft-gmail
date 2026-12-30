// The one place that says where agentloft-inbox is: e2e/mail-issue.spec.ts and the picture link a copy of that plugin beside this one. It is
// `../agentloft-inbox`, or the folder AGENTLOFT_INBOX names. A spec that needs it fails with these words; the others run without it.

import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PLUGIN } from './agentloft.mjs'

const REPO = resolve(PLUGIN, process.env.AGENTLOFT_INBOX || '../agentloft-inbox')
const HOW = 'put it there, or name its folder in AGENTLOFT_INBOX'

/** Its folder. */
export function inboxRepo() {
  if (!existsSync(join(REPO, 'plugin.json'))) throw new Error(`No agentloft-inbox at ${REPO}: ${HOW}.`)
  return REPO
}

/** For a spec in which Inbox gives a mail about an issue to its tracker: an older one opens it as a mail, and the spec would wait for nothing. */
export function needsOpenFor() {
  const items = join(inboxRepo(), 'backend/items.js')
  if (!existsSync(items) || !readFileSync(items, 'utf8').includes("'openFor'")) throw new Error(`The agentloft-inbox at ${REPO} does not know \`openFor\` yet. This spec needs one that does: ${HOW}.`)
}
