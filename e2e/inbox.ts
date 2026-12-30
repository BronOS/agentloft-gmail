// The real Inbox in a test daemon, a copy of ../agentloft-inbox (testkit/inbox.mjs), its panel as the specs find it, and the made-up tracker.

import { cpSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PLUGIN } from '../testkit/agentloft.mjs'
import { INBOX_REPO } from '../testkit/inbox.mjs'
import { expect, inStrip, linkAndApprove, type BrowserContext, type Client, type Page, type PluginId, type ProjectId } from './agentloft.ts'
import { CLIENT, GMAIL, type GoogleDaemon } from './google.ts'

export const INBOX = 'bronos.inbox' as PluginId
export const TRACKER = 'test.jira' as PluginId

export const view = (page: Page, from: string) => page.locator(`.vframe:not([hidden]) iframe[title$="a view from ${from}"]`).contentFrame()
export const inbox = (page: Page) => view(page, 'Inbox')
export const row = (page: Page, title: string) => inbox(page).getByRole('listitem').filter({ hasText: title })

/** Inbox moves no row while the mouse is over the list. */
export async function leave(page: Page) {
  await inbox(page).getByRole('searchbox').hover()
  await page.mouse.click(300, 500)
}

export async function linkInbox(g: GoogleDaemon, client: Client, project: ProjectId, page: Page) {
  const dir = join(g.daemon.home, 'plugins', INBOX)
  for (const part of ['plugin.json', 'backend', 'views']) cpSync(join(INBOX_REPO, part), join(dir, part), { recursive: true })
  // Not `linkAndApprove`: it closes the panels that come with a plugin.
  const { stage } = await client.call('plugin.link', { path: dir })
  await client.call('plugin.approve', { stage, enableIn: project })
  await inStrip(page, 'right', /Inbox/).click()
}

export type Issue = { id: string; rev: string; key: string; title: string; time: string; read: boolean }
type Says = { items: Issue[]; tracks: string[]; refuses?: { reason: string; text: string } }
const trackerDir = (g: GoogleDaemon) => join(g.daemon.home, 'plugins', TRACKER)
/** What the made-up tracker has, and how it takes a mark, from now on (testkit/tracker). */
export const trackerSays = (g: GoogleDaemon, says: Says) => writeFileSync(join(trackerDir(g), 'backend', 'issues.json'), JSON.stringify(says))
export function linkTracker(g: GoogleDaemon, project: ProjectId, says: Says) {
  cpSync(join(PLUGIN, 'testkit', 'tracker'), trackerDir(g), { recursive: true })
  trackerSays(g, says)
  return linkAndApprove(g.daemon, trackerDir(g), [project])
}

/** Gmail's client is saved, and the person has signed in at the stand-in, in a page of their own. */
export async function signInToGmail(g: GoogleDaemon, client: Client, context: BrowserContext) {
  await client.call('plugin.settings.set', { plugin: GMAIL, key: 'clientId', value: CLIENT.id })
  await client.call('plugin.settings.set', { plugin: GMAIL, key: 'clientSecret', value: CLIENT.secret })
  await client.call('plugin.settings.set', { plugin: GMAIL, key: 'minutes', value: 1 })
  const settings = await context.newPage()
  // So high that the card is in sight.
  await settings.setViewportSize({ width: 1100, height: 1500 })
  await settings.goto(`${g.daemon.url}/settings/plugin/${GMAIL}`)
  const frame = settings.locator('iframe[title$="a view from Gmail"]').contentFrame()
  const opened = context.waitForEvent('page')
  await frame.getByRole('button', { name: 'Sign in', exact: true }).first().click()
  const popup = await opened
  await popup.getByRole('link', { name: 'Continue' }).click()
  await popup.waitForURL(/127\.0\.0\.1/)
  await popup.close()
  await expect(frame.locator('#who')).toHaveText('sam@harbor.example')
  await settings.close()
}
