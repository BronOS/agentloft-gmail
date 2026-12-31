// Gmail: a source for Inbox. The sign-in with its settings page, the feed, and the view of one conversation. Only the public
// plugin API. account.js has the sign-in, source.js the list and the feed, mails.js what is open, about.js which issue a mail is about;
// http.js is the only way to Gmail, google.js the only file that knows the network, and pictures on the web come from the daemon (`fetchPublic`, here).

import { AgentloftError, definePlugin } from 'agentloft:plugin'
import type { ActionTarget, BlobRef, Ctx, ErrorCode, From, Json, PlacementId, PluginId, ProjectId, ViewHandle, ViewHost, ViewInstance } from 'agentloft:plugin'
import { aboutOf, Abouts } from './about.js'
import { Account } from './account.js'
import { Time } from './limit.js'
import { Mails } from './mails.js'
import { clean, cut, isId } from './model.js'
import { Source } from './source.js'

const VIEW = 'account'
const MAIL = 'mail'
const FEED = 'inbox-feed'
/** In the storage: whose mail the titles of the views are of. */
const TITLES = 'titles'
/** A mark may have to wait for a place in the quota of the item's service. */
const MARK_MS = 60_000
/** An overlay that is done with stays so long for what the item's service says to its mark. */
const ANSWER_MS = 1_500
/** So long is Gmail asked for a mail that is not in the list, before its view opens: a click handed on is good for 2 s from the press. */
const LOOK_MS = 1_000
/** For a mail whose time is not known: whatever is in it is newer. */
const NEVER = '1970-01-01T00:00:00.000Z'

/** What `work` comes to, or `late` when that takes longer. */
const within = <T, L>(ms: number, work: Promise<T>, late: L) =>
  new Promise<T | L>((yes, no) => {
    const timer = setTimeout(() => yes(late), ms)
    work.then(yes, no).finally(() => clearTimeout(timer))
  })

let stop: (() => Promise<void>) | undefined

export default definePlugin({
  async activate(ctx: Ctx) {
    let pages: readonly ViewInstance[] = []
    let mailPages: readonly ViewInstance[] = []
    const abouts = new Abouts(ctx.storage.app, ctx.plugin.id)
    await abouts.load(await ctx.views.list({ view: MAIL }).catch(() => []))
    const account = new Account({
      oauth: ctx.oauth,
      secrets: ctx.secrets,
      storage: ctx.storage.app,
      settings: ctx.settings,
      changed: () => {
        source.accountChanged()
        mails.accountChanged()
        tell()
        nameless()
      },
      held: (ms: number) => source.hold(ms),
    })
    const refusal = (code: string, message: string, more?: object) => new AgentloftError(code as ErrorCode, message, more)
    const time = new Time()
    const mails: Mails = new Mails({
      account,
      source: () => source,
      time,
      fetchPublic: (url: string, options: object) => ctx.net.fetchPublic(url, options),
      put: (bytes: Uint8Array, type: string): Promise<BlobRef> => ctx.blobs.put(bytes, { type }),
      label: (placement: number, { read, busy, off, early }: { read: boolean; busy: boolean; off: boolean; early: boolean }) => {
        const target = { view: placement as PlacementId }
        // Its view may be closed by now.
        ctx.actions.update('read', { target, label: read ? 'Mark unread' : 'Mark read', busy, disabled: off || early }).catch(() => {})
        ctx.actions.update('web', { target, disabled: off }).catch(() => {})
      },
    })
    const source: Source = new Source({
      account,
      mails,
      storage: ctx.storage.app,
      emit: (project: string, event: string, data: object) => ctx.services.emit(FEED, event, data as Json, { project: project as ProjectId }),
      time,
      warn: (what: string) => ctx.log.warn(what),
      changed: () => tell(),
      refusal,
    })
    /** What the page shows: the account's problem, or else why no mail comes. */
    const status = () => {
      const s = account.status()
      const here = s.state === 'signedIn' ? source.problem : null
      return { ...s, problem: s.problem && s.problem.why !== here?.why ? s.problem : here }
    }
    const tell = () => {
      for (const p of pages) p.post({ account: status() }).catch(() => {})
    }

    /** Whose mail the views there are were opened with, also before a stop. `undefined`: not known. */
    let named = (await ctx.storage.app.get(TITLES).catch(() => null))?.value
    /** Without the account a title of its mail is gone too: from the tabs, the headers and what is kept of them. */
    const nameless = async () => {
      const { owner } = account
      if (owner === undefined || owner === named) return
      const before = named
      named = owner
      if (owner === null || before !== undefined) {
        for (const placement of abouts.clear()) tellAbout(placement, null)
        const views = await ctx.views.list({ view: MAIL }).catch(() => [])
        await Promise.allSettled(views.flatMap((view) => [view.setTitle('Mail'), view.setMeta(null)]))
      }
      // Only now: after a stop on the way it is done again.
      await ctx.storage.app.set(TITLES, named ?? null).catch(() => {})
    }

    ctx.views.onMessage(VIEW, async (message: Json) => {
      const ask = (message as { do?: unknown } | null)?.do
      // Inside the handler: the daemon opens Google's page for the click behind this call.
      if (ask === 'signIn') await account.signIn()
      else if (ask === 'cancel') account.cancel()
      else if (ask === 'signOut') await account.signOut()
      else if (ask === 'check') await account.check()
      else if (ask === 'recheck') {
        await account.check()
        source.again()
      } else if (ask === 'look') await account.look()
      return { account: status() }
    })

    /** A guest's act has no business with the person's mail, whichever plugin it came through. */
    const isGuest = (from: From) => from.guest !== undefined || from.principal.kind === 'guest'
    const owners = (from: From) => {
      if (isGuest(from)) throw refusal('refused', 'Mail is the owner’s alone.')
    }
    const mine = <A, R>(answer: (args: A, from: From) => R) => (args: A, from: From) => {
      owners(from)
      return answer(args, from)
    }

    /** The switch over a mail, on the person's own pages of its view: which issue it is about, or none, and a line on what could not be done there. */
    const tellAbout = (placement: PlacementId | number, about: { key: string } | null, said = '') => {
      for (const p of mailPages) if (p.placement === placement && !isGuest(p.from)) p.post({ about: about && { key: about.key }, said }).catch(() => {})
    }
    /** The feed of the plugin that has the issue. */
    const feedOf = (about: { source: string }, project?: ProjectId) => ctx.services.use(FEED, { to: about.source as PluginId, project })
    const offHere = (e: unknown) => (e as { reason?: string } | null)?.reason === 'noProvider'

    /** The person's press on Issue: the issue's view comes, and this one goes. Answers why not, in a line. The press goes on at once. */
    const toIssue = async (page: ViewInstance, thread: string, where: unknown): Promise<Json> => {
      const about = abouts.of(page.placement, thread)
      const { project } = page.from
      if (!about || (where !== 'overlay' && where !== 'tab')) return { failed: 'It is no longer known which issue this is.' }
      const mail = { source: ctx.plugin.id, id: thread, time: mails.time(thread) ?? about.time, read: mails.isRead(thread) }
      try {
        await feedOf(about, project).openFor!({ key: about.key, mail, where, agent: about.agent }, { hand: true })
      } catch (e) {
        if (offHere(e)) return { failed: 'The issue’s plugin is off in this project.' }
        return { failed: 'The issue could not be opened. Try once more.' }
      }
      const views = await ctx.views.list({ view: MAIL, project }).catch(() => [])
      // The person opened the mail once more meanwhile.
      if (abouts.of(page.placement, thread) !== about) return null
      // When it stays after all it shows the mail, as before.
      await views.find((v) => v.placement === page.placement)?.close().catch(() => {})
      return null
    }
    /**
     * Marks the issue a mail is about along with it, up to `until`, the time of what the person saw: what is newer in it is news still, and that
     * is no failure. `about` is what the mail was about at the press. Answers false when it was refused, which the page then says.
     */
    const markIssue = async ({ placement, key = '', project }: ViewHandle, about: NonNullable<ReturnType<Abouts['of']>>, read: boolean, until: string): Promise<boolean> => {
      if (!about.id) return true
      // Else it was opened for something else meanwhile, and no line of this one is said there.
      const say = (line: string) => abouts.of(placement, key) === about && tellAbout(placement, about, line)
      say('')
      let why = 'Its plugin could not be asked.'
      try {
        const said = await feedOf(about, project).setRead!({ ids: [about.id], read, until }, { timeoutMs: MARK_MS })
        const [no] = (said as { refused?: { reason?: unknown; text?: unknown }[] } | null)?.refused ?? []
        if (!no || no.reason === 'news') return true
        why = clean(no.text, 200) || 'Its plugin did not do it.'
      } catch (e) {
        if (offHere(e)) why = 'Its plugin is off in this project.'
      }
      say(`The issue is not marked ${read ? 'read' : 'unread'}. ${why}`)
      return false
    }

    /**
     * Opens a conversation of the list in its view, or finds that view. For a click handed on, so nothing is waited for before. But for a mail
     * that left the list, archived or old: a tracker that has an issue for it still opens it, and first Gmail is asked whether it is there.
     */
    const open = async (args: Json, from: From): Promise<null> => {
      const { id, where, agent, about: given } = (args ?? {}) as Record<string, unknown>
      if (typeof id !== 'string' || (where !== 'overlay' && where !== 'tab') || (agent !== undefined && agent !== null && typeof agent !== 'string')) {
        throw refusal('badParams', 'open takes an item’s id, where (overlay or tab) and an agent or null')
      }
      // Only a tracker says what a mail is about, and only of its own issues.
      const said = aboutOf(given, ctx.plugin.id)
      const about = said && from.principal.kind === 'plugin' && from.principal.plugin === said.source ? said : null
      let item = isId(id) ? source.item(id) : undefined
      let looking: ReturnType<Source['find']> | undefined
      if (!item) {
        if (!isId(id) || !about) throw refusal('notFound', 'It is no longer in the list.')
        const { owner } = account
        const signedOut = () => refusal('refused', 'Gmail is signed out.', { reason: 'signedOut' })
        if (!account.signedIn) throw signedOut()
        looking = source.find(id)
        // When Gmail is slow or cannot be asked, the view opens all the same, and its page says how it goes.
        const found = await within(LOOK_MS, looking.catch(() => undefined), undefined)
        if (account.owner !== owner) throw signedOut()
        if (found === null) throw refusal('notFound', 'It is no longer in Gmail.')
        item = found
      }
      const options = {
        view: MAIL,
        host: where as ViewHost,
        key: id,
        title: item ? cut(item.title, 80) : 'Mail',
        params: { thread: id, account: account.owner ?? null },
        focus: 'take' as const,
        project: from.project,
      }
      let sends = Boolean(agent)
      const plainly = () => ctx.views.open(options)
      const view = await (agent ? ctx.views.open({ ...options, sendTo: { newTab: { agent } } }).catch((e) => {
        // Not offered in this project: the person picks one at Send. What is about the view itself fails once more.
        if (e?.code !== 'refused' && e?.code !== 'badParams' && e?.code !== 'notFound') throw e
        sends = false
        return plainly()
      }) : plainly())
      // One that was there would keep the agent of the time before.
      if (!sends) view.setSendTo(null).catch(() => {})
      abouts.put(view.placement, id, about, item?.time ?? NEVER, agent)
      tellAbout(view.placement, about)
      mails.open(id, item?.read, view.placement)
      const named = ({ title, from }: NonNullable<typeof item>) => {
        view.setTitle(cut(title, 80)).catch(() => {})
        const who = from?.name ?? from?.address
        if (who) view.setMeta(cut(who, 120)).catch(() => {})
      }
      // Also of one that was there: it may have lost them when its account was signed out.
      if (item) named(item)
      else {
        const its = abouts.of(view.placement, id)
        looking?.then((found) => {
          if (!found || !its || abouts.of(view.placement, id) !== its) return
          abouts.dated(its, found.time)
          named(found)
        }).catch(() => {})
      }
      return null
    }
    /** The view a button of its header was pressed on. */
    const viewAt = async (target: ActionTarget, from: From): Promise<ViewHandle | undefined> => {
      owners(from)
      const views = await ctx.views.list({ view: MAIL, project: from.project })
      return views.find((v) => 'view' in target && v.placement === target.view)
    }

    ctx.views.onMessage(MAIL, (message: Json, page: ViewInstance): Json | Promise<Json> => {
      owners(page.from)
      const m = (message ?? {}) as Record<string, unknown>
      const { thread, id } = m
      if (!isId(thread)) return null
      if (m.do === 'hello') {
        const about = abouts.of(page.placement, thread)
        return { ...mails.hello(page, thread, m.account), about: about && { key: about.key } } as Json
      }
      if (m.do === 'issue') return toIssue(page, thread as string, m.where)
      if (m.do === 'again') mails.again(thread)
      else if (m.do === 'body') return mails.body(thread, id) as Json
      else if (m.do === 'own') void mails.own(thread, id)
      else if (m.do === 'show') void mails.show(thread, id)
      return null
    })
    ctx.views.onItemText(MAIL, ({ key, from }) => {
      owners(from)
      return mails.text(key)
    })
    ctx.actions.on('read', async (target, from) => {
      const view = await viewAt(target, from)
      if (!view?.key) return
      const { key, placement } = view
      // Of the press: the view may be opened for something else before Gmail has answered.
      const about = abouts.of(placement, key)
      const until = mails.time(key)
      const read = await mails.mark(key)
      if (read === null) return
      const marked = about ? markIssue(view, about, read, until ?? about.time) : Promise.resolve(true)
      if (!read || view.host !== 'overlay') return
      // Read is done with, as in the list. In a tab it stays: there the person closes what they are done with. So does an overlay that has to
      // say that the issue is not marked, and one that was opened anew or marked unread while that was waited for.
      if (await within(ANSWER_MS, marked, true) && abouts.of(placement, key) === about && mails.isRead(key)) {
        // The person may have closed it meanwhile.
        await view.close().catch(() => {})
      }
    })
    ctx.actions.on('web', async (target, from) => {
      const view = await viewAt(target, from)
      if (!view?.key || from.client === undefined || !mails.holds(view.key)) return
      // Which of the accounts in the browser is meant, only its address says.
      const who = account.status().email
      await ctx.links.open(`https://mail.google.com/mail/${who ? `?authuser=${encodeURIComponent(who)}` : ''}#all/${view.key}`, { client: from.client })
    })
    // docs/plugins/inbox-feed.md
    ctx.services.provide(FEED, {
      describe: mine(() => source.describe() as Json),
      snapshot: mine((args: Json) => source.snapshot(args) as Json),
      setRead: mine(async (args: Json) => (await source.setRead(args)) as Json),
      refresh: mine(() => source.refresh()),
      content: mine(async (args: Json) => (await source.content(args)) as Json),
      // Inside the handler, for the click handed on. How it ends is a `sync`. Without a click nothing would open, and one that waits stays.
      signIn: mine(async (_: Json, from: From) => {
        const { started } = from.handed === undefined ? { started: false } : await account.signIn()
        return { started, state: source.snapshot({}).state } as Json
      }),
      open: mine(open),
    })

    await ctx.views.watch(VIEW, (list) => {
      pages = list
    })
    await ctx.views.watch(MAIL, (list) => {
      mailPages = list
      mails.pagesAre(list)
    })
    await ctx.settings.watch((values) => {
      account.settings(values)
      source.settings(values)
    })
    await account.start()
    await source.start()
    await ctx.projects.watch((list) => source.projects(list.map((p) => p.id)))
    stop = () => source.stop()
    // Not waited for: Google may be slow, or out of reach.
    void account.check()
  },
  async deactivate() {
    await stop?.()
  },
})
