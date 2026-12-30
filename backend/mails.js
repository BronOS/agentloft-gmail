// The opened mails: what their pages show and what an agent gets, for each thread once however many windows show it.
//
// - A thread is read whole when it is opened (120 of Gmail's units), and again only when a look finds other messages in it, or the
//   person asks. Its text is in memory alone, while a page shows it and for some minutes after, so that opening it again or moving
//   it costs nothing. Nothing of it is ever kept.
// - What is shown stays shown when it can no longer be read, and the page says why. But for one thing: the mail of an account that
//   was signed out, or of another one, is gone here at once.
// - What was unread when the person opened a thread, or came since, is new on its page as long as that is open, whatever is marked.
// - Pictures on the web are asked for only by `show`, for one message, which is the person's press in the page.

import { whyFailed } from './account.js'
import { documentOf, itemText, messagesOf, placesOf, unreadOf } from './document.js'
import { MINUTE } from './limit.js'
import { loadPictures } from './pictures.js'
import { isOlder } from './source.js'
import { say } from './words.js'

const KEEP_MS = 10 * MINUTE
const KEEP = 5
/** agentloft keeps a blob for an hour. */
const FRESH_MS = 50 * MINUTE
/** A mail that could not be read is tried again by itself no sooner. */
const AGAIN_MS = MINUTE

/** Of the pictures of one kind: whether they are on their way, how many did not come, whether they may yet, and how many were left. */
const NONE = { busy: false, failed: 0, later: false, rest: 0 }

const GONE = {
  why: 'gone',
  title: 'This conversation is no longer in Gmail',
  text: 'It was deleted, or moved to Spam or the Trash, somewhere else.',
}
const NOT_IN = {
  signedOut: { why: 'signedOut', title: 'Gmail is signed out', text: 'Sign in again in Settings › Plugins › Gmail. Then open this mail from Inbox once more.' },
  other: { why: 'other', title: 'This mail is from an earlier sign-in', text: 'Gmail was signed in anew since, maybe with another Google account. Close this, and open the mail from Inbox again.' },
}

const UNSEEN = 'A new message came that is not on this page yet. It comes by itself.'

export class Mails {
  /** By thread id: { id, owner, doc, ids, places, trouble, failedAt, loading, stale, known, behind, listed, read, marking, unmarked, pictures, over, usedAt }. */
  #open = new Map()
  /** The pages, by instance: { id, page }. */
  #pages = new Map()
  #sweeping
  #o

  /**
   * @param {{ account: import('./account.js').Account, source: () => import('./source.js').Source, time: import('./limit.js').Time,
   *   fetchPublic: (url: string, o: object) => Promise<any>, put: (bytes: Uint8Array, type: string) => Promise<any>,
   *   label: (placement: number, state: { read: boolean, busy: boolean, off: boolean, early: boolean }) => void }} o
   *   `label` is for the buttons in the view's header; `off`: the mail is not of the account there is, so neither can do its work;
   *   `early`: nothing of it is on the page yet, so there is nothing to mark
   */
  constructor(o) {
    this.#o = o
  }

  // What the view asks

  /** The person opens it, in the view at `placement`: it is read before its page is there. */
  open(id, read, placement) {
    const e = this.#entry(id, this.#o.account.owner)
    e.read ??= read
    // One that is on a page already is only looked at again.
    if (!this.#pagesOf(e).length) e.places = null
    if (placement !== undefined) this.#o.label(placement, this.#buttons(e))
    if (e.trouble || !e.doc || e.stale) void this.#load(e)
  }

  /** A page is there, for the thread and the account its view was opened with. Answers what it shows. */
  hello(page, id, owner) {
    this.#pages.set(page.instance, { id, page })
    const e = this.#entry(id, owner)
    if ((!e.doc && !e.trouble) || e.stale) void this.#load(e)
    this.#label(e)
    return this.#head(e)
  }

  /** The person asks for another try. */
  again(id) {
    const e = this.#open.get(id)
    if (e) void this.#load(e)
  }

  /** What one message says, with the pictures that are here. */
  body(id, message) {
    const [e, m] = this.#message(id, message)
    if (!m) return null
    const { tree, paper, cut, plain, files, more } = m
    return { tree, paper, cut, plain, files, more, got: Object.fromEntries(this.#picturesOf(e, m).got) }
  }

  /**
   * Loads the pictures a message came with. Asked for when it is unfolded: each may be a call to Gmail, and in a long conversation
   * every answer brings the same logo again.
   */
  own(id, message) {
    return this.#pictures(id, message, 'own')
  }

  /** Loads the pictures one message has on the web. Only for the person's press: whoever sent it learns of each time. */
  show(id, message) {
    return this.#pictures(id, message, 'web')
  }

  /** The pages there are now, one for each window that shows a view. */
  pagesAre(list) {
    const there = new Set(list.map((p) => p.instance))
    for (const key of this.#pages.keys()) if (!there.has(key)) this.#pages.delete(key)
    this.#sweep()
  }

  /** What an agent gets with the person's notes. */
  async text(id) {
    const e = this.#open.get(id) ?? this.#entry(id, this.#o.account.owner)
    if (this.#notIn(e)) throw new Error(this.#notIn(e).title)
    if (!e.doc) await this.#load(e)
    if (!e.doc || this.#notIn(e)) throw new Error(e.trouble?.title ?? 'The mail could not be read.')
    return itemText(e.doc, this.#placesOf(e))
  }

  /**
   * Marks the thread the other way. Answers what it is now, or null when Gmail did not do it, which its page then says. Before the page has
   * the mail it does nothing: nobody has seen yet what would be marked.
   */
  async mark(id) {
    const e = this.#open.get(id)
    if (!e?.doc || e.marking || this.#notIn(e)) return null
    const read = !this.#isRead(e)
    e.marking = true
    e.unmarked = null
    this.#label(e)
    let refused
    try {
      // Only what was read for its page: the list may know of a newer mail that is not there yet.
      const until = read ? e.doc.time : undefined
      const [no] = (await this.#o.source().setRead({ ids: [id], read, until })).refused
      refused = no?.reason === 'news' ? UNSEEN : no?.text
    } catch (err) {
      refused = err?.message ?? 'Gmail did not do it.'
    }
    e.marking = false
    if (refused) e.unmarked = { why: 'unmarked', title: `It is not marked ${read ? 'read' : 'unread'} in Gmail`, text: `${refused} Press Mark ${read ? 'read' : 'unread'} to try once more.` }
    else {
      e.read = read
      this.#marked(e)
    }
    this.#label(e)
    this.#tell(e)
    return refused ? null : read
  }

  // What the source tells

  holds(id) {
    const e = this.#open.get(id)
    return Boolean(e) && !this.#notIn(e)
  }

  /** The time of the newest mail in it that its page has, whatever the list knows of since; undefined before there is one. */
  time(id) {
    return this.#open.get(id)?.doc?.time
  }

  isRead(id) {
    const e = this.#open.get(id)
    return e ? this.#isRead(e) : (this.#o.source().item(id)?.read ?? false)
  }

  /** What a look has found of a thread; `null`: Gmail has none of that id now. */
  seen(id, thread) {
    const e = this.#open.get(id)
    if (!e?.doc || this.#notIn(e)) return
    if (thread === null) return void this.#check(e)
    // An answer from before what is here.
    if (isOlder(String(thread.historyId ?? ''), e.doc.history)) return
    const unread = unreadOf(thread)
    for (const m of e.doc.messages) m.unread = unread.has(m.id)
    this.#compare(e, thread)
  }

  /** The list may be another. */
  shown() {
    for (const e of this.#open.values()) {
      if (this.#notIn(e)) continue
      const item = this.#o.source().item(e.id)
      const left = e.listed && !item
      e.listed = Boolean(item)
      if (item && !e.marking && e.read !== item.read) {
        e.read = item.read
        this.#marked(e)
      }
      this.#label(e)
      if (!this.#pagesOf(e).length) continue
      // Archived, or gone: the list does not say which.
      if (left && e.doc) void this.#check(e)
      if ((e.behind || (!e.doc && e.trouble?.again)) && this.#o.time.steady() - e.failedAt >= AGAIN_MS) void this.#load(e)
    }
  }

  accountChanged() {
    for (const e of this.#open.values()) {
      const not = this.#notIn(e)
      if (not && not.why !== 'waiting') {
        e.over.abort()
        Object.assign(e, { doc: null, ids: null, places: null, trouble: null, over: new AbortController() })
        e.pictures.clear()
      } else if (!not && !e.doc && !e.trouble && this.#pagesOf(e).length) void this.#load(e)
      this.#label(e)
      this.#tell(e)
    }
  }

  // Inside

  #entry(id, owner) {
    let e = this.#open.get(id)
    // Opened for one account, and opened again for another.
    if (e && owner && e.owner !== owner && owner === this.#o.account.owner) {
      e.over.abort()
      this.#open.delete(id)
      e = undefined
    }
    if (!e) {
      e = { id, owner, doc: null, ids: null, places: null, trouble: null, failedAt: 0, loading: null, stale: false, listed: Boolean(this.#o.source().item(id)), pictures: new Map(), over: new AbortController() }
      this.#open.set(id, e)
    }
    e.usedAt = this.#o.time.steady()
    this.#sweep()
    return e
  }

  /** Why nothing of it may be shown: its account is not the one that is signed in. */
  #notIn(e) {
    const { account } = this.#o
    if (account.owner === undefined) return { ...say(account.status().problem?.why), why: 'waiting' }
    if (account.owner === null || !e.owner) return NOT_IN.signedOut
    return account.owner === e.owner ? null : NOT_IN.other
  }

  #load(e) {
    return (e.loading ??= this.#read(e))
  }

  async #read(e) {
    // After what the caller does now.
    await null
    e.stale = false
    e.trouble = e.trouble === GONE ? GONE : null
    this.#tell(e)
    const { signal } = e.over
    try {
      if (this.#notIn(e)) return
      const thread = await this.#o.source().whole(e.id)
      if (signal.aborted) return
      const doc = documentOf(thread, this.#o.account.status().email ?? '')
      // An answer from before what a look has seen already: asked for once more a little later (`shown`).
      e.behind = Boolean(doc) && isOlder(doc.history, e.known ?? '')
      if (e.behind) e.failedAt = this.#o.time.steady()
      if (doc) Object.assign(e, { doc, ids: idsOf(thread), trouble: null, read: this.#o.source().item(e.id)?.read ?? doc.read })
      else e.trouble = GONE
    } catch (err) {
      if (signal.aborted) return
      e.failedAt = this.#o.time.steady()
      e.trouble = err?.kind === 'notFound' ? GONE : wordsFor(whyFailed(err) ?? 'odd')
    } finally {
      e.loading = null
      if (e.stale && !e.trouble && !signal.aborted) void this.#load(e)
      this.#label(e)
      this.#tell(e)
    }
  }

  #compare(e, thread) {
    const ids = idsOf(thread)
    if (ids === e.ids) {
      if (e.trouble === GONE) {
        e.trouble = null
        this.#tell(e)
      }
      return
    }
    if (!ids) {
      e.trouble = GONE
      return this.#tell(e)
    }
    e.stale = true
    e.known = String(thread.historyId ?? '')
    if (this.#pagesOf(e).length) void this.#load(e)
  }

  /** Whether it is still there, at a third of the price. */
  async #check(e) {
    if (e.checking) return
    e.checking = true
    try {
      this.#compare(e, await this.#o.source().outline(e.id))
    } catch (err) {
      if (err?.kind === 'notFound') {
        e.trouble = GONE
        this.#tell(e)
      }
      // Anything else says nothing about it: what is here stays.
    } finally {
      e.checking = false
    }
  }

  #message(id, message) {
    const e = this.#open.get(id)
    const m = e && !this.#notIn(e) ? e.doc?.messages.find((x) => x.id === message) : undefined
    return [e, m]
  }

  #picturesOf(e, m) {
    let p = e.pictures.get(m.id)
    const now = this.#o.time.steady()
    // Too old to be shown on another page: as if they had never been asked for, and those on the web wait for a press again.
    if (p && now - p.at > FRESH_MS && !p.own.busy && !p.web.busy) p = undefined
    if (!p) e.pictures.set(m.id, (p = { got: new Map(), tried: new Set(), at: now, own: { ...NONE }, web: { ...NONE } }))
    return p
  }

  /** `kind`: `own`, those the message came with, or `web`. What is here already is not asked for again. */
  async #pictures(id, message, kind) {
    const [e, m] = this.#message(id, message)
    if (!m) return
    const p = this.#picturesOf(e, m)
    const wanted = m.pictures.filter((x) => Boolean(x.web) === (kind === 'web') && !p.got.has(x.id))
    if (p[kind].busy || !wanted.length) return
    // Those that were not asked for the last time come first.
    wanted.sort((a, b) => p.tried.has(a.id) - p.tried.has(b.id))
    p[kind] = { ...NONE, busy: true }
    this.#tell(e)
    const { failed, later, rest } = await loadPictures(wanted, {
      fetchPublic: this.#o.fetchPublic,
      put: this.#o.put,
      ask: (args, options) => this.#o.source().attachment(args, options),
      signal: e.over.signal,
      got: (id, picture) => {
        p.got.set(id, picture)
        this.#post(e, { picture: { message: m.id, id, ...picture } })
      },
    })
    for (const x of failed) p.tried.add(x)
    p[kind] = { busy: false, failed: failed.length, later, rest }
    this.#tell(e)
  }

  /** Its messages after a mark, which is on all of them at once. A look that has read them says it of each (`seen`). */
  #marked(e) {
    const { messages = [] } = e.doc ?? {}
    if (e.read || !messages.some((m) => m.unread)) for (const m of messages) m.unread = !e.read && !m.sent
  }

  /** Where the page has each message (document.js). What comes while it is open is never folded, and nothing there changes its place. */
  #placesOf(e) {
    if (!e.places) e.places = placesOf(e.doc)
    else for (const m of e.doc.messages) if (!e.places.has(m.id)) e.places.set(m.id, m.unread ? 'new' : 'open')
    return e.places
  }

  #isRead(e) {
    return this.#o.source().item(e.id)?.read ?? e.read ?? false
  }

  /** What the page draws around the bodies, which it asks for one by one. */
  #head(e) {
    const not = this.#notIn(e)
    if (not) return { state: not.why === 'waiting' && !not.title ? 'loading' : 'none', notice: not.title ? { ...not, again: false } : null, messages: [] }
    const notice = e.trouble ?? e.unmarked ?? null
    if (!e.doc) return { state: e.loading || !e.trouble ? 'loading' : 'none', notice, messages: [] }
    const places = this.#placesOf(e)
    return {
      state: 'ready',
      notice: e.trouble === GONE ? { ...GONE, text: `${GONE.text} Below is what it said when it was last read.` } : notice,
      busy: Boolean(e.loading),
      title: e.doc.title,
      people: e.doc.people,
      left: e.doc.left,
      messages: e.doc.messages.map((m) => {
        const { id, who, address, to, mine, time, pictures } = m
        const p = this.#picturesOf(e, m)
        const of = (kind) => ({ left: pictures.filter((x) => Boolean(x.web) === (kind === 'web') && !p.got.has(x.id)).length, ...p[kind] })
        return { id, who, address, to, mine, time, place: places.get(id), plain: m.plain, web: of('web'), own: of('own') }
      }),
    }
  }

  #pagesOf(e) {
    return [...this.#pages.values()].filter((p) => p.id === e.id)
  }

  #post(e, message) {
    for (const { page } of this.#pagesOf(e)) page.post(message).catch(() => {})
  }

  #tell(e) {
    this.#post(e, { head: this.#head(e) })
  }

  #label(e) {
    for (const { page } of this.#pagesOf(e)) this.#o.label(page.placement, this.#buttons(e))
  }

  #buttons(e) {
    return { read: this.#isRead(e), busy: Boolean(e.marking), off: Boolean(this.#notIn(e)), early: !e.doc }
  }

  /** Lets go of what no page shows: after some minutes, or when there are more than a few. */
  #sweep() {
    const now = this.#o.time.steady()
    const shown = new Set([...this.#pages.values()].map((p) => p.id))
    const idle = [...this.#open.values()].filter((e) => !shown.has(e.id)).sort((a, b) => b.usedAt - a.usedAt)
    for (const e of this.#open.values()) if (shown.has(e.id)) e.usedAt = now
    for (const [i, e] of idle.entries()) {
      if (i < KEEP && now - e.usedAt < KEEP_MS) continue
      e.over.abort()
      this.#open.delete(e.id)
    }
    if (!this.#open.size || this.#sweeping) return
    this.#sweeping = this.#o.time.after(KEEP_MS, () => {
      this.#sweeping = undefined
      this.#sweep()
    })
  }
}

/** As the settings page says it. That page has the button for a new sign-in; this one says where it is. */
function wordsFor(why) {
  const words = say(why)
  return words.again ? words : { ...words, text: `${words.text} That is in Settings › Plugins › Gmail.` }
}

const idsOf = (thread) => messagesOf(thread).map((m) => m.id).join()
