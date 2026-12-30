// One conversation in one column, from old to new: older messages behind one fold, the last of those that are read, and what is new
// in a box. The backend (mails.js) says what there is and where it goes; the page draws a message once and keeps it there, so that the
// scroll place and the person's notes stay when another one comes.

import { takeTextNotes, view } from '/sdk/1/view.js'
import { draw, fill } from './draw.js'
import { fit } from './fit.js'
import { link } from './links.js'

const $ = (id) => document.getElementById(id)
const el = (tag, className = '', text = '') => Object.assign(document.createElement(tag), { className, textContent: text })
const button = (text, press) => {
  const b = el('button', 'al-small', text)
  b.type = 'button'
  b.addEventListener('click', press)
  return b
}
const plural = (n, one, many) => (n === 1 ? one : many.replace('#', String(n)))

await view.ready
const { thread, account } = view.params ?? {}
const send = (message) => view.post({ thread, ...message }).catch(() => {})
/** By id: { box, body, bar, place, drawn, plain, places }, places by picture. */
const messages = new Map()
/** Where each message is, by id, as it was said first: `old`, `open` or `new`. */
const where = new Map()
const LISTS = { old: $('older').querySelector('.list'), open: $('read'), new: $('new').querySelector('.list'), after: $('after') }
let first = true
let reading = false
let latest = []

// ---- what the backend says -------------------------------------------------------------------------------------------------

function show(head) {
  // Read anew, as after the backend was started again: what is here stays until it is there.
  if (head.state === 'loading' && messages.size) return
  tell(head)
  $('mail').hidden = head.state !== 'ready'
  if (head.state !== 'ready') {
    // Not to be shown any more, or not there yet.
    for (const list of Object.values(LISTS)) list.replaceChildren()
    $('title').textContent = ''
    $('older').open = false
    messages.clear()
    where.clear()
    aim = null
    latest = []
    first = true
    $('news').replaceChildren()
    return
  }
  if ($('title').textContent !== head.title) $('title').textContent = head.title
  const total = head.messages.length + head.left
  $('count').hidden = total < 2
  const count = `${total} messages${head.people ? ` with ${head.people}` : ''}`
  $('count').textContent = head.left ? `${count}. The newest ${head.messages.length} are here, the others are in Gmail.` : count
  latest = head.messages.map((m) => m.id)
  const looks = new Map(head.messages.map((m) => [m.id, m.plain]))
  const anew = new Set()
  for (const [id, m] of messages) {
    // Read again it may have become words alone, or be so no longer, and those are not the same words. An agent gets those of now.
    if (looks.has(id) && !(m.drawn && m.plain !== looks.get(id))) continue
    anew.add(id)
    m.box.remove()
    messages.delete(id)
  }
  const came = []
  for (const m of head.messages) if (!where.has(m.id)) where.set(m.id, m.place)
  const lastNew = head.messages.findLastIndex((m) => where.get(m.id) === 'new')
  for (const [i, m] of head.messages.entries()) {
    if (!messages.has(m.id)) {
      const place = where.get(m.id)
      const made = message(m, place)
      messages.set(m.id, made)
      // An answer to what is new comes after it.
      const list = LISTS[place === 'open' && lastNew >= 0 && i > lastNew ? 'after' : place] ?? LISTS.open
      const next = head.messages.slice(i + 1).find((x) => messages.get(x.id)?.box.parentElement === list)
      list.insertBefore(made.box, next ? messages.get(next.id).box : null)
      if (!first && !m.mine && !anew.has(m.id)) came.push(m)
    }
    pictures(messages.get(m.id), m)
  }
  const [old, fresh] = [LISTS.old, LISTS.new].map((list) => list.childElementCount)
  $('older').hidden = !old
  $('older-count').textContent = plural(old, '1 older message', '# older messages')
  $('new').hidden = !fresh
  $('new-count').textContent = plural(fresh, '1 new message', '# new messages')
  if (came.length) news(came.at(-1))
  void fetchBodies()
}

let slow
function tell({ state, notice }) {
  $('notice').hidden = !notice
  if (notice) {
    $('notice').dataset.tone = notice.tone ?? 'warn'
    $('notice-title').textContent = notice.title
    $('notice-text').textContent = notice.text
    $('notice-actions').hidden = !notice.again
  }
  $('waiting').hidden = state !== 'loading'
  clearTimeout(slow)
  if (state !== 'loading') return
  $('waiting').textContent = 'Reading the mail from Gmail…'
  slow = setTimeout(() => ($('waiting').textContent = 'Reading the mail from Gmail… Google lets a program ask only so much in a minute, so this can take one. The mail comes by itself.'), 6_000)
}

$('again').addEventListener('click', () => send({ do: 'again' }))

/**
 * First all that is above what is new, and the first of that, drawn at once: only then is it known where the page opens. Then the
 * others that are open, down the page, and at last the folded ones, the newest first. Those too: a note's place is counted over
 * all the text there is, so one that is drawn when it is unfolded could take a note away from its words.
 */
async function fetchBodies() {
  if (reading) return
  reading = true
  for (;;) {
    const left = latest.filter((id) => messages.get(id) && !messages.get(id).drawn)
    if (!left.length) break
    const at = (place) => left.filter((id) => messages.get(id).place === place)
    const [fresh, open] = [at('new'), at('open')]
    const ids = first ? [...open, ...fresh.slice(0, 1)] : [open[0] ?? fresh[0] ?? left.at(-1)]
    const asked = ids.map((id) => [id, messages.get(id)])
    const got = await Promise.all(ids.map((id) => view.request({ do: 'body', thread, id }).catch(() => null)))
    // Not one that went meanwhile, or was made anew.
    for (const [i, [id, m]] of asked.entries()) if (got[i] && messages.get(id) === m) write(m, got[i])
    if (asked.some(([id, m], i) => !got[i] && messages.get(id) === m)) break
    if (first && latest.length && asked.every(([id, m]) => messages.get(id) === m)) {
      first = false
      begin()
    }
    align()
  }
  reading = false
}

// ---- where the page opens ----------------------------------------------------------------------------------------------------

/** While the page is kept at what is new: how far it was scrolled for that. The person's first move ends it. */
let aim = null
let touched = false

/** Opens at what is new when that would be out of sight, or nearly: at the lower edge there would be its title alone. */
function begin() {
  // In a tab that is not shown yet nothing has a place.
  if (!innerHeight) return addEventListener('resize', () => (begin(), align()), { once: true })
  if (scrollY === 0 && !touched && !$('new').hidden && $('new').getBoundingClientRect().top > innerHeight - 120) aim = 0
}

/** What is new stays at the top while what is above and below it gets its size: the messages, their pictures, a page made narrower. */
function align() {
  if (aim !== null && (touched || Math.abs(scrollY - aim) > 1)) aim = null
  document.documentElement.classList.toggle('aims', aim !== null)
  if (aim === null) return
  $('new').scrollIntoView({ block: 'start' })
  aim = scrollY
}
for (const type of ['wheel', 'touchmove', 'pointerdown', 'keydown']) {
  addEventListener(type, () => {
    touched = true
    align()
  }, { capture: true, passive: true })
}

// ---- the issue it is about -----------------------------------------------------------------------------------------------------

const [showsIssue, showsMail] = document.getElementsByName('shows')
/** `now`: { key } of the issue, or null for a mail like any other. `said`: a line on what could not be done there. */
function about(now, said = '') {
  $('both').hidden = !now
  $('named').textContent = now ? `Issue ${now.key}` : ''
  $('said').textContent = said
}
let going = false
/** By a press or an arrow key. Then this view goes; while it is here, it shows the mail. */
showsIssue.addEventListener('change', async () => {
  $('said').textContent = ''
  if (going) return
  going = true
  const answer = await view.request({ do: 'issue', thread, where: view.host }, { timeoutMs: 15_000 }).catch(() => ({ failed: 'The issue could not be opened. Try once more.' }))
  going = false
  const focused = document.activeElement === showsIssue
  showsMail.checked = true
  if (focused) showsMail.focus()
  $('said').textContent = answer?.failed ?? ''
})
new ResizeObserver(() => {
  document.documentElement.style.setProperty('--both', `${$('both').offsetHeight}px`)
  align()
}).observe($('both'))

// ---- a message ---------------------------------------------------------------------------------------------------------------

function when(time) {
  const at = new Date(time)
  const now = new Date()
  if (at.toDateString() === now.toDateString()) return `Today, ${at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
  const day = { day: 'numeric', month: 'short', ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) }
  return at.toLocaleString(undefined, { ...day, hour: '2-digit', minute: '2-digit' })
}

/** Of the first and the last word of a name, or of an address. */
function initials(name) {
  const words = name.split('@')[0].match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'’.-]*/gu) ?? []
  return [...new Set([words[0], words.at(-1)])].map((w) => (w ? [...w][0].toUpperCase() : '')).join('')
}

function message(m, place) {
  const box = el('article', 'msg')
  const head = el('header')
  head.append(el(place === 'new' ? 'h3' : 'h2', 'who', m.mine ? 'You' : m.who))
  // Drawn by the style sheet, so that they are no text a note could be on.
  const face = el('span', 'face')
  face.dataset.initials = initials(m.who) || '?'
  face.setAttribute('aria-hidden', 'true')
  if (m.address && !m.mine) head.append(el('span', 'address', m.address))
  if (m.time) {
    const time = el('time', '', when(m.time))
    time.dateTime = m.time
    time.title = new Date(m.time).toLocaleString()
    head.append(time)
  }
  if (m.to) head.append(el('span', 'to', `to ${m.to}`))
  box.setAttribute('aria-label', `${m.mine ? 'You' : m.who}${m.time ? `, ${when(m.time)}` : ''}`)
  const bar = el('div', 'bar')
  bar.hidden = true
  const frame = el('div', 'frame')
  const body = el('div', 'body')
  frame.append(body)
  box.append(face, head, bar, frame)
  return { id: m.id, box, body, bar, place, drawn: false, needs: 0, places: new Map(), barSays: '' }
}

$('older').addEventListener('toggle', () => {
  for (const m of messages.values()) own(m)
})

function files(list, more) {
  const out = el('ul', 'files')
  out.setAttribute('aria-label', 'Attached')
  out.title = 'Attached. To open one, use Open in Gmail above.'
  for (const f of list) {
    const li = el('li', '', f.name)
    if (f.size !== null) li.append(el('span', '', sizeText(f.size)))
    out.append(li)
  }
  if (more) out.append(el('li', '', `and ${more} more`))
  return out
}
const sizeText = (n) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

function write(m, { tree, paper, cut, plain, files: attached, more, got }) {
  m.drawn = true
  m.plain = plain
  m.body.classList.toggle('paper', paper)
  m.body.append(draw(tree, { link, picture: (at, id) => (m.places.get(id) ?? m.places.set(id, []).get(id)).push(at), wide: (px) => (m.needs = Math.max(m.needs, px)) }))
  if (!tree.length) m.body.append(el('p', 'aside', cut ? '' : 'This message has no text.'))
  if (plain) m.bar.before(el('p', 'aside', 'This mail is shown as words alone: its look was too much to make. Open in Gmail has it.'))
  if (cut) m.box.append(el('p', 'aside', 'This mail is too long to be shown in full. The rest is in Gmail.'))
  if (attached.length) m.box.append(files(attached, more))
  for (const [id, picture] of Object.entries(got)) place(m, id, picture)
  byBody.set(m.body, m)
  fitted(m)
  m.body.addEventListener('scroll', () => edge(m.body), { passive: true })
  wide.observe(m.body)
  own(m)
}

/** The pictures it came with, once it is unfolded. */
function own(m) {
  if (m.drawn && !m.own && (m.place !== 'old' || $('older').open)) {
    m.own = true
    send({ do: 'own', id: m.id })
  }
}

function place(m, id, { ref, width, height }) {
  for (const at of m.places.get(id) ?? []) fill(at, view.blobUrl(ref), { width, height })
  m.places.delete(id)
  if (!m.places.size) pictures(m, {})
  align()
}

/** The lines about pictures: those on the web, which wait for the person, and those of the mail's own that did not come. */
function pictures(m, { web = { left: 0 }, own = { left: 0 } }) {
  // All are here, whatever a backend that was started again knows of it.
  if (m.drawn && !m.places.size) web = own = { left: 0 }
  const says = JSON.stringify([web, own.busy ? 0 : own])
  if (says === m.barSays) return
  m.barSays = says
  const focused = m.bar.contains(document.activeElement)
  const lines = []
  const line = (text, name, what) => {
    const at = el('div', 'line')
    at.append(el('span', '', text), ...(name ? [button(name, () => send({ do: what, id: m.id }))] : []))
    lines.push(at)
  }
  const failed = ({ failed, later, left }, what) => line(plural(failed, 'A picture could not be shown.', '# pictures could not be shown.'), later && left === failed && 'Try again', what)
  if (web.left && web.busy) line(plural(web.left, 'Loading a picture…', 'Loading # pictures…'))
  else {
    if (web.left && web.failed) failed(web, 'show')
    // Not asked for yet, or more than are shown at a time.
    const n = web.left - (web.failed ?? 0)
    if (n > 0) {
      line(
        plural(n, 'A picture on the web is not shown. It would tell the sender that you read this.', '# pictures on the web are not shown. They would tell the sender that you read this.'),
        plural(n, 'Show picture', 'Show pictures'),
        'show',
      )
    }
  }
  if (own.left && !own.busy) {
    if (own.failed) failed(own, 'own')
    if (own.rest) line(plural(own.rest, 'A picture is not shown yet.', '# pictures are not shown yet.'), plural(own.rest, 'Show it', 'Show more'), 'own')
  }
  m.bar.hidden = !lines.length
  m.bar.replaceChildren(...lines)
  if (!focused) return
  // The button is gone: the keyboard stays where it was.
  const next = m.bar.querySelector('button') ?? (lines.length ? m.bar : m.body)
  if (next.tagName !== 'BUTTON' && !next.hasAttribute('tabindex')) next.tabIndex = -1
  next.focus({ preventScroll: true })
}

/** One came while the page is open. Nothing moves by itself. */
function news(m) {
  const go = button('Show it', () => {
    messages.get(m.id)?.box.scrollIntoView({ block: 'start' })
    $('news').replaceChildren()
  })
  const hide = button('Dismiss', () => $('news').replaceChildren())
  hide.className = 'al-small al-ghost'
  $('news').replaceChildren(el('span', '', `A new message from ${m.who}`), go, hide)
}

// ---- a wide mail ---------------------------------------------------------------------------------------------------------------

const byBody = new WeakMap()
/**
 * A mail on white paper was made for a width. Where the initials beside it leave less than that, it goes below them and has the
 * whole width.
 */
function room(m) {
  if (!m.body.classList.contains('paper') || !m.body.clientWidth) return
  const { paddingLeft, paddingRight } = getComputedStyle(m.body)
  const inside = parseFloat(paddingLeft) + parseFloat(paddingRight)
  if (m.body.scrollWidth > m.body.clientWidth + 1) m.needs = Math.max(m.needs, m.body.scrollWidth - inside)
  const beside = m.box.querySelector('header').clientWidth - inside - (m.body.offsetWidth - m.body.clientWidth)
  m.box.classList.toggle('broad', m.needs > beside + 1)
}
function fitted(m) {
  room(m)
  fit(m.body)
  room(m)
}

/** What is wider than the page scrolls in its own frame, by the keys too. It is said, for what is out there goes to an agent as well. */
const wide = new ResizeObserver((list) => {
  for (const { target } of list) {
    fitted(byBody.get(target))
    const over = target.scrollWidth > target.clientWidth + 1
    const { parentElement: frame } = target
    const line = frame.previousElementSibling?.matches('.wider') ? frame.previousElementSibling : null
    if (over && !line) {
      target.tabIndex = 0
      target.setAttribute('role', 'group')
      target.setAttribute('aria-label', 'A wide message')
      frame.before(el('p', 'aside wider', 'This mail is wider than the page. Scroll it to the right to see all of it.'))
    } else if (!over && line) {
      line.remove()
      for (const name of ['tabindex', 'role', 'aria-label']) target.removeAttribute(name)
    }
    edge(target)
  }
  align()
})
function edge(body) {
  body.parentElement.toggleAttribute('data-more', body.scrollLeft + body.clientWidth < body.scrollWidth - 1)
}

// ---- the start ---------------------------------------------------------------------------------------------------------------

view.onMessage((message) => {
  if (message?.head) show(message.head)
  if (message?.about !== undefined) about(message.about, message.said)
  const p = message?.picture
  const m = p && messages.get(p.message)
  if (m) place(m, p.id, p)
})
const hello = async () => {
  const head = await view.request({ do: 'hello', thread, account }).catch(() => null)
  if (!head) return
  about(head.about)
  show(head)
}
view.onReconnect(hello)
tell({ state: 'loading', notice: null })
takeTextNotes($('mail'))
await hello()
