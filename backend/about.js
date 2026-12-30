// Mails about an item ("Mails about an item" in agentloft's docs/plugins/inbox-feed.md): a tracker's mail opens as its issue, and from there
// it is opened here with what it is about. Such a view has a switch back to the issue, and its read mark is the issue's too.

import { isTime } from './model.js'

const KEPT = 'abouts'
/** More views than anybody has open: an end for what is kept. */
const MOST = 200

const PLUGIN = /^(?=.{3,64}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/
const NAME = /^[A-Z][A-Z0-9_]{0,49}-[1-9][0-9]{0,9}$/
/** ASCII without spaces, `"` and `\`. */
const ID = /^[!#-[\]-~]{1,200}$/
const fits = (v, form) => typeof v === 'string' && form.test(v)

/**
 * What a mail is about, as `open` was given it: { source, key, id? } and nothing else of it. null for none, and for one with anything wrong.
 * @param {unknown} v @param {string} me this plugin, which has no issues
 */
export function aboutOf(v, me) {
  if (typeof v !== 'object' || v === null) return null
  const { source, key, id } = v
  if (!fits(source, PLUGIN) || source === me || !fits(key, NAME) || !(id === undefined || fits(id, ID))) return null
  return { source, key, ...(id === undefined ? {} : { id }) }
}

/**
 * What the mail of each view is about, by the view's placement. An open that finds its view there changes no `params`, so it is told to the
 * page, and kept here for after a stop: the names of the plugin and the issue, and the mail's time.
 */
export class Abouts {
  /** By placement: { thread, source, key, id?, time }. The thread too, for after a stop the placement may be another view's. */
  #by = new Map()
  #me
  #line = Promise.resolve()
  #store

  /** @param {object} store `ctx.storage.app` @param {string} me this plugin's id */
  constructor(store, me) {
    this.#store = store
    this.#me = me
  }

  /** @param {readonly { placement: number, key?: string }[]} views those there are */
  async load(views) {
    const kept = (await this.#store.get(KEPT).catch(() => null))?.value
    for (const [placement, thread, time, given] of Array.isArray(kept) ? kept.filter(Array.isArray) : []) {
      const about = aboutOf(given, this.#me)
      if (about && isTime(time) && views.some((v) => v.placement === placement && v.key === thread)) this.#by.set(placement, { ...about, thread, time })
    }
  }

  of(placement, thread) {
    const about = this.#by.get(placement)
    return about?.thread === thread ? about : null
  }

  /** A view was opened, for `about` or for none. `time`: the mail's. */
  put(placement, thread, about, time) {
    if (!this.#by.delete(placement) && !about) return
    if (about) this.#by.set(placement, { ...about, thread, time })
    for (const oldest of this.#by.keys()) if (this.#by.size > MOST) this.#by.delete(oldest)
    this.#keep()
  }

  /** The account is another: the names came from its mail. Answers the views that had one. */
  clear() {
    const had = [...this.#by.keys()]
    this.#by.clear()
    if (had.length) this.#keep()
    return had
  }

  /** One after another. That it cannot be kept costs the switch after a stop, and nothing now. */
  #keep() {
    this.#line = this.#line
      .then(() => (this.#by.size ? this.#store.set(KEPT, [...this.#by].map(([placement, { thread, time, ...about }]) => [placement, thread, time, about])) : this.#store.delete(KEPT)))
      .catch(() => {})
  }
}
