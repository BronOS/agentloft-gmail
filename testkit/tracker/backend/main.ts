// A made-up tracker, as "Mails about an item" of agentloft's docs/plugins/inbox-feed.md has one: it sends mails about its issues, opens the
// issue for such a mail, and hands the person's press on Mail to the mail's source. Its issues and how it takes a mark are in `issues.json`,
// which a spec writes before it links the plugin and again to change them: { items, tracks, refuses?: { reason, text } }.

import { AgentloftError, definePlugin } from 'agentloft:plugin'
import type { Ctx, From, Json, PluginId, ProjectId, ViewHost } from 'agentloft:plugin'

type Item = { id: string; key: string; title: string; time: string; read: boolean }
type Says = { items: Item[]; tracks: string[]; refuses?: { reason: string; text: string } }
type Asked = { key: string; mail: { source: string; id: string; time: string; read: boolean }; where: ViewHost; agent: string | null }
const FEED = 'inbox-feed'
const FILE = new URL('./issues.json', import.meta.url)
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/

export default definePlugin({
  async activate(ctx: Ctx) {
    let text = await Deno.readTextFile(FILE)
    let says = JSON.parse(text) as Says
    let list = Date.now()
    let projects: ProjectId[] = []
    /** By placement: what each view was opened for. */
    const opened = new Map<number, Asked>()
    const state = () => ({ state: 'ok', text: '', at: new Date().toISOString() })
    const sync = () => {
      for (const project of projects) ctx.services.emit(FEED, 'sync', { list, state: state() }, { project }).catch(() => {})
    }
    await ctx.projects.watch((on) => {
      projects = on.map((p) => p.id)
      sync()
    })
    setInterval(async () => {
      const now = await Deno.readTextFile(FILE).catch(() => text)
      if (now === text) return
      try {
        says = JSON.parse(now)
      } catch {
        // Half written: the next look has it.
        return
      }
      text = now
      list += 1
      sync()
    }, 50)

    ctx.views.onMessage('issue', async (message: Json, page): Promise<Json> => {
      const asked = opened.get(page.placement)
      const { project } = page.from
      if (!asked) return null
      const { key, mail, where, agent } = asked
      if ((message as { do?: string }).do !== 'mail') return asked as unknown as Json
      const id = says.items.find((i) => i.key === key)?.id
      const about = { source: ctx.plugin.id, key, ...(id ? { id } : {}) }
      await ctx.services.use(FEED, { to: mail.source as PluginId, project }).open!({ id: mail.id, where, agent, about }, { hand: true })
      const views = await ctx.views.list({ view: 'issue', project })
      await views.find((v) => v.placement === page.placement)?.close()
      return null
    })
    ctx.services.provide(FEED, {
      describe: () => ({ name: 'Jira', scope: 'All', gives: 'items', can: ['open', 'openFor', 'setRead'], mailsFrom: says.tracks }),
      snapshot: () => ({ list, total: says.items.length, items: says.items, state: state() }) as unknown as Json,
      open: () => {
        throw new AgentloftError('failed', 'gone', { reason: 'notFound' })
      },
      openFor: async (args: Json, from: From) => {
        const asked = args as unknown as Asked
        const view = await ctx.views.open({ view: 'issue', host: asked.where, key: asked.key, title: asked.key, focus: 'take', project: from.project })
        opened.set(view.placement, asked)
        return null
      },
      setRead: (args: Json) => {
        const { ids, read, until } = args as { ids: string[]; read: boolean; until?: string }
        if (until !== undefined && !TIME.test(until)) throw new AgentloftError('badParams', 'until is a time')
        const of = says.items.filter((i) => ids.includes(i.id))
        const news = of.filter((i) => until !== undefined && i.time > until)
        const yes = says.refuses ? [] : of.filter((i) => !news.includes(i))
        for (const i of yes) i.read = read
        const was = list++
        for (const project of projects) ctx.services.emit(FEED, 'items', { was, list, items: yes } as unknown as Json, { project }).catch(() => {})
        const refused = says.refuses ? of.map(({ id }) => ({ id, ...says.refuses })) : news.map(({ id }) => ({ id, reason: 'news', text: 'There is something newer.' }))
        return { done: yes.map((i) => i.id), refused } as Json
      },
    })
  },
})
