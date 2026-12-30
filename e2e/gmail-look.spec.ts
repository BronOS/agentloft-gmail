// How a conversation stands on its page, without a daemon: made-up mails go through the plugin's own document and its own page, whose
// view module is a stand-in. What needs agentloft around it (notes, Mark read, a move to a tab) is in gmail-mail.spec.ts.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AGENTLOFT, PLUGIN } from '../testkit/agentloft.mjs'
import * as documents from '../backend/document.js'
import { expect, plain as test, type Page } from './agentloft.ts'
import { lamps, ME, NEWSLETTER, thread } from './mails.ts'

type Message = { id: string; pictures: unknown[]; plain: boolean }
type Doc = { title: string; people: string; left: number; messages: Message[] }
const documentOf = documents.documentOf as unknown as (thread: unknown, me: string) => Doc
const placesOf = documents.placesOf as unknown as (doc: Doc) => Map<string, string>

const VIEW = `const heard = []
export const takeTextNotes = () => {}
window.tell = (m) => heard.forEach((f) => f(m))
window.posted = []
export const view = { ready: Promise.resolve(), params: { thread: 't', account: 'a' }, post: async (m) => void window.posted.push(m), onMessage: (f) => heard.push(f), onReconnect() {}, onEscape() {}, openUrl: async () => {}, copy: async () => {},
  blobUrl: (ref) => '/' + ref, request: async (m) => (await fetch(m.do === 'hello' ? '/head' : '/body/' + m.id)).json() }`

const NONE = { left: 0, busy: false, failed: 0, later: false, rest: 0 }
let doc: Doc
let places: Map<string, string>
let about: object | null = null
const head = () => ({ about, state: 'ready', notice: null, title: doc.title, people: doc.people, left: doc.left, messages: doc.messages.map((m) => ({ ...m, place: places.get(m.id), web: { ...NONE, left: m.pictures.length }, own: NONE })) })

async function open(page: Page, conversation: unknown, { width = 1080, height = 760, issue = '' } = {}) {
  about = issue ? { key: issue } : null
  doc = documentOf(conversation, ME)
  places = placesOf(doc)
  await page.setViewportSize({ width, height })
  await page.route('**/*', (r) => {
    const { host, pathname } = new URL(r.request().url())
    if (host !== 'mail.test') return r.abort()
    if (pathname === '/head') return r.fulfill({ json: head() })
    if (pathname.startsWith('/body/')) return r.fulfill({ json: { ...doc.messages.find((m) => m.id === pathname.slice(6)), got: {} } })
    if (pathname === '/sdk/1/view.js') return r.fulfill({ contentType: 'text/javascript', body: VIEW })
    const file = pathname === '/sdk/1/al.css' ? join(AGENTLOFT, 'sdk/releases/1.0.0-dev/al.css') : join(PLUGIN, 'views/mail', pathname === '/' ? 'index.html' : pathname)
    if (!existsSync(file)) return r.fulfill({ status: 404, body: '' })
    return r.fulfill({ contentType: file.endsWith('.css') ? 'text/css' : file.endsWith('.js') ? 'text/javascript' : 'text/html', body: readFileSync(file) })
  })
  await page.goto('http://mail.test/')
  await page.waitForFunction((n) => document.querySelectorAll('.body:not(:empty)').length === n, doc.messages.length)
}
/** Tells the page of the conversation as it is by now. */
async function now(page: Page, conversation: unknown, more: Record<string, string>) {
  doc = documentOf(conversation, ME)
  places = new Map([...places, ...Object.entries(more)])
  await page.evaluate((m) => (window as unknown as { tell: (m: unknown) => void }).tell(m), { head: head() })
  await page.waitForFunction((n) => document.querySelectorAll('.body:not(:empty)').length === n, doc.messages.length)
}
const top = (page: Page, what: string) => page.locator(what).evaluate((e) => Math.round(e.getBoundingClientRect().top))
const scrolled = (page: Page) => page.evaluate(() => Math.round(scrollY))
const texts = (page: Page, what: string) => page.locator(what).allTextContents()

const one = (id: string, ago: number, more: object = {}) => ({ id, from: 'Mira Lang <mira@harbor.example>', subject: 'The pier', ago, text: `Text of ${id}`, labels: ['INBOX'], ...more })

test('one column from old to new: older ones behind one fold, the last two open, and what is new in a box', async ({ page }) => {
  await open(page, lamps())
  expect(await texts(page, '#older .who')).toEqual(['Mira Lang', 'Tom Hale'])
  expect(await texts(page, '#read .who')).toEqual(['You', 'Mira Lang'])
  expect(await texts(page, '#new .who')).toEqual(['Mira Lang', 'Tom Hale'])
  expect(await texts(page, '.to')).toEqual(['to you and Tom Hale', 'to Mira Lang and you', 'to Mira Lang and Tom Hale', 'to you', 'to you and Tom Hale', 'to Mira Lang and you'])
  expect(await page.locator('.face').evaluateAll((all) => all.map((e) => getComputedStyle(e, '::before').content))).toEqual(['"ML"', '"TH"', '"SR"', '"ML"', '"ML"', '"TH"'])
  await expect(page.locator('#new-count')).toHaveText('2 new messages')
  // The pictures of folded ones are asked for when they are unfolded.
  const own = () => page.evaluate(() => (window as unknown as { posted: { do: string; id: string }[] }).posted.filter((m) => m.do === 'own').map((m) => m.id).toSorted())
  expect(await own()).toEqual(['19c52', '19c53', '19c54', '19c55'])
  await expect(page.getByText('Looks good to me.')).toBeHidden()
  await page.getByText('2 older messages').click()
  await expect(page.getByText('Looks good to me.')).toBeVisible()
  await expect(page.getByText('Hi Sam, here is the first price list')).toBeVisible()
  await expect.poll(own).toHaveLength(6)
  // What a press acts on says so, and what only informs does not.
  for (const what of ['#older > summary', '#new .quote > summary']) await expect(page.locator(what).first()).toHaveCSS('cursor', 'pointer')
  await expect(page.locator('.files li').first()).toHaveCSS('cursor', 'auto')
})

test('a mail that is alone has the page, whether it was read or not; with all read the newest is open and there is no box', async ({ page }) => {
  await open(page, NEWSLETTER)
  await expect(page.locator('#new')).toBeHidden()
  await expect(page.locator('#count')).toBeHidden()
  await expect(page.locator('#read .body')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show pictures' })).toHaveCSS('cursor', 'pointer')
  await open(page, thread('t', one('a', 9), one('b', 8), one('c', 7), one('d', 6)))
  await expect(page.locator('#new')).toBeHidden()
  await expect(page.locator('#older-count')).toHaveText('2 older messages')
  await expect(page.getByText('Text of d')).toBeVisible()
  expect(await scrolled(page)).toBe(0)
})

test('one that is unread before others that are read is in the box; the answer to it below', async ({ page }) => {
  await open(page, thread('t', one('a', 9), one('b', 8), one('c', 7, { labels: ['INBOX', 'UNREAD'] }), one('d', 6, { from: `Sam <${ME}>`, labels: ['SENT'] })))
  await expect(page.locator('#older .body')).toHaveText(['Text of a'])
  await expect(page.locator('#read .body')).toHaveText(['Text of b'])
  await expect(page.locator('#new .body')).toHaveText(['Text of c'])
  await expect(page.locator('#after .body')).toHaveText(['Text of d'])
})

test('below a long mail the page opens at what is new, and stays there until the person moves it', async ({ page }) => {
  await open(page, lamps(30), { height: 500 })
  await expect.poll(() => top(page, '#new')).toBe(12)
  // Made narrower, as by the notes beside it, the mails above are higher.
  await page.setViewportSize({ width: 560, height: 500 })
  await expect.poll(() => top(page, '#new')).toBe(12)
  await page.mouse.move(200, 300)
  await page.mouse.wheel(0, -200)
  await expect.poll(() => top(page, '#new')).toBeGreaterThan(100)
  await page.waitForTimeout(200)
  const at = await scrolled(page)
  const more = lamps(30)
  more.messages.push(...thread('19c5', one('19c56', 1, { labels: ['INBOX', 'UNREAD'] }), one('19c57', 0, { from: `Sam <${ME}>`, labels: ['SENT'] })).messages)
  await now(page, more, { '19c56': 'new', '19c57': 'open' })
  expect(await scrolled(page)).toBe(at)
  await expect(page.locator('#new-count')).toHaveText('3 new messages')
  await expect(page.locator('#after .who')).toHaveText(['You'])
  await expect(page.locator('#news')).toContainText('A new message from Mira Lang')
  // What is there stays where it is, whatever is said of it later.
  await now(page, more, Object.fromEntries(more.messages.map((m) => [m.id, 'old'])))
  await expect(page.locator('#new .msg')).toHaveCount(3)
})

test('a mail about an issue: the switch stays over the page, and what the page opens at stands below it', async ({ page }) => {
  await open(page, lamps(30), { height: 500, issue: 'HARB-212' })
  const strip = page.locator('#both')
  const below = async () => (await top(page, '#new')) - (await strip.evaluate((s) => Math.round(s.getBoundingClientRect().bottom)))
  await expect.poll(below).toBe(12)
  expect([await scrolled(page) > 0, await top(page, '#both')]).toEqual([true, 0])
  await expect(page.getByRole('radio', { name: 'Mail' })).toBeChecked()
  // A line in it may need more room, and what is new gives way.
  await page.setViewportSize({ width: 380, height: 500 })
  await page.evaluate((m) => (window as unknown as { tell: (m: unknown) => void }).tell(m), { about: { key: 'HARB-212' }, said: 'The issue is not marked read. Jira asks to wait. Try again in a few minutes.' })
  await expect.poll(async () => (await strip.boundingBox())!.height).toBeGreaterThan(60)
  await expect.poll(below).toBe(12)
  // Nothing of it is in what the notes are on.
  await expect(page.locator('#mail #both')).toHaveCount(0)
  // Opened again for nothing it goes.
  await page.evaluate(() => (window as unknown as { tell: (m: unknown) => void }).tell({ about: null, said: '' }))
  await expect(strip).toBeHidden()
  await expect.poll(() => top(page, '#new')).toBe(12)
})

test('where what is new is in sight the page opens at its top', async ({ page }) => {
  await open(page, lamps())
  expect(await scrolled(page)).toBe(0)
  await expect(page.locator('#new-count')).toBeInViewport()
})

test('a mail on white paper that needs more room than there is beside the initials has the whole width below them', async ({ page }) => {
  const left = async (what: string) => page.locator(what).evaluate((e) => Math.round(e.getBoundingClientRect().left))
  await open(page, NEWSLETTER)
  expect(await left('.frame')).toBe(77)
  for (const [width, at] of [[770, 40], [790, 77], [620, 40], [900, 77]] as const) {
    await page.setViewportSize({ width, height: 760 })
    await expect.poll(() => left('.frame'), `${width} px`).toBe(at)
  }
  // One with no width of its own has room anywhere.
  await page.setViewportSize({ width: 620, height: 760 })
  await open(page, thread('t', one('a', 9, { text: undefined, html: '<p style="color:#a00">Red words, and few</p>' })), { width: 620 })
  await expect(page.locator('.body')).toHaveClass(/paper/)
  expect(await left('.frame')).toBe(77)
  // On a phone the words have it always; the numbers of the notes keep their place.
  await page.setViewportSize({ width: 390, height: 760 })
  await expect.poll(() => left('.frame')).toBe(38)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
