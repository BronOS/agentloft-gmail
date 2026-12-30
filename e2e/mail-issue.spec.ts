// A mail about an issue, with the real Inbox and a made-up tracker (testkit/tracker): the click in Inbox goes to the tracker, from there the
// mail opens with a switch over it, and the press on that goes back; what is marked in the mail is marked in the issue. All made up.

import { AxeBuilder, expect, freshProject, inStrip, signInTrusted, test, topTab, untilHosts, type Page } from './agentloft.ts'
import { GMAIL, googleDaemon } from './google.ts'
import { leave, linkInbox, linkTracker, row, signInToGmail, TRACKER, trackerSays, view, type Issue } from './inbox.ts'
import { ISSUE_MAIL, PLAIN } from './mails.ts'
import { needsOpenFor } from '../testkit/inbox.mjs'

test.use({ trace: { mode: 'retain-on-failure', snapshots: false, screenshots: process.platform !== 'darwin' }, viewport: { width: 1280, height: 860 } })
test.describe.configure({ timeout: 180_000 })

const over = (page: Page) => page.locator('dialog.ovl[open]')
const mail = (page: Page) => view(page, 'Gmail')
const issue = (page: Page) => view(page, 'Jira')
const strip = (page: Page) => mail(page).locator('#both')
const half = (page: Page, name: string) => strip(page).getByRole('radio', { name, exact: true })
/** The label is what is pressed: the radio in it is not drawn. */
const press = (page: Page) => strip(page).getByText('Issue HARB-212').click()
const header = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function asked(page: Page) {
  await expect(issue(page).locator('#asked')).not.toBeEmpty()
  return JSON.parse((await issue(page).locator('#asked').textContent())!)
}
async function shots(page: Page, name: string) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await expect(mail(page).locator('html')).toHaveAttribute('data-scheme', colorScheme)
    await page.screenshot({ path: test.info().outputPath(`${name}-${colorScheme}.png`) })
  }
  await page.emulateMedia({ colorScheme: null })
}

test('a mail from Jira: its issue, from there the mail with the switch, back to the issue, and one mark for both', async ({ context, page }) => {
  needsOpenFor()
  const g = await googleDaemon()
  try {
    g.gmail({ threads: [ISSUE_MAIL, PLAIN], attachments: {} })
    await g.browse(context)
    const client = await g.daemon.trusted()
    const { project } = await freshProject(g.daemon, client, 'harbor', 1)
    await g.link(project)
    await signInTrusted(context, page, g.daemon)
    await signInToGmail(g, client, context)
    await page.goto(`${g.daemon.url}/p/${project}`)
    await linkInbox(g, client, project, page)
    const first: Issue = { id: '10212', rev: '1', key: 'HARB-212', title: 'Payments: one retry too many', time: '2026-12-28T11:46:00.000Z', read: false }
    const jira = { items: [first], tracks: ['jira@harbor.example'] }
    await linkTracker(g, project, jira)
    const about = row(page, 'Marek Novak commented')
    await expect(row(page, first.title)).toBeVisible({ timeout: 30_000 })
    await expect(about).toBeVisible({ timeout: 30_000 })

    // Inbox gives the click to the tracker, and the tracker to the mail.
    await about.locator('.open').click()
    const given = { source: GMAIL, id: '1a10', time: '2026-12-28T11:48:00.000Z', read: false }
    expect(await asked(page)).toEqual({ key: 'HARB-212', mail: given, where: 'overlay', agent: 'claude' })
    await issue(page).getByRole('button', { name: 'Mail' }).click()
    await expect(strip(page)).toBeVisible()
    await expect(issue(page).locator('#asked')).toHaveCount(0)
    await expect(half(page, 'Mail')).toBeChecked()
    await expect(half(page, 'Issue HARB-212')).not.toBeChecked()
    await expect(mail(page).getByText('added a comment')).toBeVisible()
    await expect(strip(page).getByText('Issue HARB-212')).toHaveCSS('cursor', 'pointer')
    await expect(strip(page).getByText('Mail', { exact: true })).toHaveCSS('cursor', 'default')
    await page.mouse.move(0, 0)
    await shots(page, '1-overlay')
    const { violations } = await new AxeBuilder({ page }).include('.ovl').analyze()
    expect(violations).toEqual([])

    // Back, by the keys: the first press is the person's as much as a click is.
    await strip(page).getByText('Mail', { exact: true }).click()
    await half(page, 'Mail').focus()
    await page.keyboard.press('ArrowLeft')
    expect(await asked(page)).toEqual({ key: 'HARB-212', mail: given, where: 'overlay', agent: 'claude' })
    await expect(strip(page)).toHaveCount(0)
    await expect(over(page)).toHaveCount(1)

    // The mail in a tab, without room, after a stop of the backend and loaded anew.
    await issue(page).getByRole('button', { name: 'Mail' }).click()
    await expect(strip(page)).toBeVisible()
    await over(page).getByRole('button', { name: 'Move to a tab' }).click()
    await expect(over(page)).toHaveCount(0)
    await expect(strip(page)).toBeVisible()
    const [host] = await untilHosts(client, GMAIL, (hosts) => hosts.length > 0, 'Gmail’s backend is there')
    await client.call('plugin.restart', { plugin: GMAIL })
    await untilHosts(client, GMAIL, (hosts) => hosts.some((h) => h.state === 'ready' && h.pid !== host!.pid), 'Gmail’s backend is another')
    await page.reload()
    await expect(strip(page)).toBeVisible()
    await expect(mail(page).getByText('added a comment')).toBeVisible()
    await inStrip(page, 'right', /Inbox/).click()
    await page.setViewportSize({ width: 420, height: 700 })
    await shots(page, '2-narrow')
    // It stays while the page scrolls.
    await mail(page).locator('html').evaluate((h) => h.scrollTo(0, 200))
    await expect.poll(() => strip(page).evaluate((s) => [scrollY > 0, s.getBoundingClientRect().top])).toEqual([true, 0])
    await page.setViewportSize({ width: 1280, height: 860 })
    await inStrip(page, 'right', /Inbox/).click()

    // The mark is the issue's too, both ways.
    await header(page, 'Mark read').click()
    await expect(header(page, 'Mark unread')).toBeVisible()
    await leave(page)
    await expect(about).toHaveCount(0)
    await expect(row(page, first.title)).toHaveCount(0)
    await header(page, 'Mark unread').click()
    await expect(row(page, first.title)).toBeVisible()
    await expect(about).toBeVisible()
    await expect(strip(page).getByRole('status')).toBeEmpty()

    // What came in the issue after the mail is news still, and nothing is said of it.
    trackerSays(g, { ...jira, items: [{ ...first, title: 'Newer than the mail', rev: '2', time: '2026-12-28T11:55:00.000Z' }] })
    await expect(row(page, 'Newer than the mail')).toBeVisible()
    await header(page, 'Mark read').click()
    await expect(about).toHaveCount(0)
    await expect(row(page, 'Newer than the mail')).toBeVisible()
    await expect(strip(page).getByRole('status')).toBeEmpty()
    // Any other refusal is one line.
    trackerSays(g, { ...jira, refuses: { reason: 'busy', text: 'Jira asks to wait.' } })
    await expect(row(page, first.title)).toBeVisible()
    await header(page, 'Mark unread').click()
    await expect(strip(page).getByRole('status')).toHaveText('The issue is not marked unread. Jira asks to wait.')

    // A tracker that is off: the switch goes back, and says why.
    await client.call('plugin.enable', { plugin: TRACKER, project, on: false })
    await press(page)
    await expect(strip(page).getByRole('status')).toHaveText('The issue’s plugin is off in this project.')
    await expect(half(page, 'Mail')).toBeChecked()
    await page.mouse.move(0, 0)
    await shots(page, '3-tracker-off')
    await client.call('plugin.enable', { plugin: TRACKER, project, on: true })
    await untilHosts(client, TRACKER, (hosts) => hosts.some((h) => h.state === 'ready'), 'the tracker is up')
    await press(page)
    expect(await asked(page)).toEqual({ key: 'HARB-212', mail: given, where: 'tab', agent: 'claude' })
    await expect(topTab(page, 'HARB-212')).toHaveAttribute('aria-selected', 'true')
    await expect(strip(page)).toHaveCount(0)

    // Archived, it is in no list any more, and opens from its issue all the same.
    const archived = { ...ISSUE_MAIL, messages: ISSUE_MAIL.messages.map((m) => ({ ...m, labelIds: ['UNREAD'] })) }
    g.gmail({ threads: [archived, PLAIN], attachments: {} })
    await client.call('plugin.settings.set', { plugin: GMAIL, key: 'days', value: '30' })
    await leave(page)
    await expect(about).toHaveCount(0)
    await issue(page).getByRole('button', { name: 'Mail' }).click()
    await expect(strip(page)).toBeVisible()
    await expect(mail(page).getByText('added a comment')).toBeVisible()
    await expect(topTab(page, '[JIRA] (HARB-212)')).toHaveAttribute('aria-selected', 'true')
    await press(page)
    await expect(issue(page).locator('#asked')).toBeVisible()
    g.gmail({ threads: [ISSUE_MAIL, PLAIN], attachments: {} })
    await client.call('plugin.settings.set', { plugin: GMAIL, key: 'days', value: '7' })
    await expect(about).toBeVisible()

    // Without the tracker Inbox opens it as a mail, and then it has no switch.
    await client.call('plugin.enable', { plugin: TRACKER, project, on: false })
    await leave(page)
    await about.locator('.open').click()
    await expect(over(page)).toBeVisible()
    await expect(mail(page).getByText('added a comment')).toBeVisible()
    await expect(strip(page)).toBeHidden()
  } finally {
    await g.stop()
  }
})
