// Draws screenshot.png again (1600 x 1000), after the look changed: `node scripts/test.mjs picture`. A conversation over the real Inbox, with a note.

import { join } from 'node:path'
import { PLUGIN } from '../testkit/agentloft.mjs'
import { approveBundled, expect, freshProject, selectText, signInTrusted, test } from './agentloft.ts'
import { googleDaemon } from './google.ts'
import { inbox, linkInbox, row, signInToGmail, view } from './inbox.ts'
import { lamps, PLAIN } from './mails.ts'

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.25, locale: 'en-GB', timezoneId: 'Europe/Berlin', colorScheme: 'light' })

test('screenshot.png', async ({ context, page }) => {
  const g = await googleDaemon({ also: ['agentloft.claude', 'agentloft.codex'] })
  try {
    g.gmail({ threads: [lamps(), PLAIN], attachments: {} })
    await g.browse(context)
    const client = await g.daemon.trusted()
    const { project } = await freshProject(g.daemon, client, 'harbor', 1)
    await approveBundled(g.daemon, [project])
    await g.link(project)
    await signInTrusted(context, page, g.daemon)
    await signInToGmail(g, client, context)
    await page.goto(`${g.daemon.url}/p/${project}`)
    // No name of this computer or its person in the picture.
    await page.locator('.xterm').first().click()
    await page.keyboard.type("PS1='$ '; clear\n")
    await linkInbox(g, client, project, page)
    await row(page, 'The lamps and the blankets').locator('.open').click({ timeout: 30_000 })
    const mail = view(page, 'Gmail')
    await expect(mail.getByText('the mill agreed.')).toBeVisible()
    const frame = (await (await mail.locator('html').elementHandle())!.ownerFrame())!
    await selectText(page, frame, 'whether the lamp goes out before March')
    await page.getByRole('group', { name: 'Selected text' }).getByRole('button', { name: /^Add note/ }).click()
    await page.getByRole('group', { name: 'New note' }).getByRole('textbox').fill('It does: it ships on 20 February. Write her an answer.')
    await page.keyboard.press('Enter')
    await expect(mail.locator('.al-note-numbers button')).toHaveText(['1'])
    await mail.locator('html').evaluate((h) => h.scrollTo(0, 0))
    await page.mouse.move(640, 2)
    await expect(inbox(page).locator('html')).toHaveAttribute('data-scheme', 'light')
    await page.screenshot({ path: join(PLUGIN, 'screenshot.png') })
  } finally {
    await g.stop()
  }
})
