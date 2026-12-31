// The backend against a fake ctx, with Google's stand-in in the place of backend/google.js (scripts/test.mjs puts it there): what the
// page asks and is told. Deno runs it (the node tests in test/ cannot import `agentloft:plugin`): `node scripts/test.mjs deno`.

import plugin from '../backend/main.ts'
import { SCOPE } from '../backend/account.js'
import { API, AUTH_URL, send } from '../backend/google.js'
import { call } from '../backend/http.js'

function assertEquals(got: unknown, want: unknown) {
  const [a, b] = [JSON.stringify(got), JSON.stringify(want)]
  if (a !== b) throw new Error(`got ${a}, want ${b}`)
}

// deno-lint-ignore no-explicit-any -- the fake plays every handler's host side
type Handler = (...args: any[]) => any

const ID = '4821-harbor.apps.googleusercontent.com'
const token = (accessToken: string) => ({
  grant: 'G-1',
  accessToken,
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  grantedScopes: [SCOPE],
})

const OWNER = { principal: { kind: 'device' }, client: 7, project: 'p1' }

/** A ctx that keeps its handlers, so a test can play the page and the host. */
async function started(kept: Record<string, string> = {}, before: { marks?: Map<string, unknown>; views?: { options: Record<string, unknown>; placement: number; title?: string; meta?: string | null }[] } = {}) {
  const on: Record<string, Handler> = {}
  const posted: unknown[] = []
  const secrets = new Map(Object.entries(kept))
  const marks = before.marks ?? new Map<string, unknown>()
  const asked: { provider: { authUrl: string }; done: (t: unknown) => void }[] = []
  const reg = { dispose() {} }
  let service: Record<string, Handler> = {}
  let settings: Record<string, unknown> = { clientId: ID, from: 'inbox', label: '', days: '7', minutes: 2, fullText: true }
  let onSettings: Handler = () => {}
  const logged: string[] = []
  /** The views opened, the buttons' states, and what was opened in the browser. */
  const views: { options: Record<string, unknown>; placement: number; title?: string; meta?: string | null; sendTo?: unknown; closed?: boolean }[] = before.views ?? []
  /** What is said of a view after it was opened. */
  const says = (v: (typeof views)[number]) => ({ setSendTo: (to: unknown) => ((v.sendTo = to), Promise.resolve()), setTitle: (t: string) => ((v.title = t), Promise.resolve()), setMeta: (m: string | null) => ((v.meta = m), Promise.resolve()) })
  const buttons: { label: string; busy: boolean; view: number }[] = []
  /** By button and view: whether it is off. */
  const off = new Map<string, boolean>()
  const links: { url: string; client: unknown }[] = []
  let refuseAgent = false
  /** What was asked of other plugins' feeds, and how they answer. */
  const others: { to: string; project: string; method: string; args: unknown; options: unknown }[] = []
  let answer: (method: string) => unknown = () => null
  const events: { project: string; event: string; data: { state?: { state: string } } }[] = []
  const ctx = {
    plugin: { id: 'bronos.gmail' },
    secrets: {
      get: (k: string) => Promise.resolve(secrets.get(k) ?? null),
      set: (k: string, v: string) => (secrets.set(k, v), Promise.resolve()),
      delete: (k: string) => (secrets.delete(k), Promise.resolve()),
    },
    storage: {
      app: {
        get: (k: string) => Promise.resolve(marks.has(k) ? { value: marks.get(k), revision: 1 } : null),
        set: (k: string, v: unknown) => (marks.set(k, v), Promise.resolve()),
        delete: (k: string) => (marks.delete(k), Promise.resolve()),
        list: ({ prefix }: { prefix: string }) =>
          Promise.resolve({ keys: [...marks.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, revision: 1 })) }),
      },
    },
    services: {
      provide: (name: string, impl: Record<string, Handler>) => ((service = impl), assertEquals(name, 'inbox-feed'), reg),
      use: (name: string, { to, project }: { to: string; project: string }) => {
        assertEquals(name, 'inbox-feed')
        const ask = (method: string) => async (args: unknown, options: unknown) => (others.push({ to, project, method, args, options }), await answer(method))
        return { openFor: ask('openFor'), setRead: ask('setRead') }
      },
      // deno-lint-ignore no-explicit-any -- whatever the plugin sends
      emit: (_: string, event: string, data: any, { project }: { project: string }) => (events.push({ project, event, data }), Promise.resolve()),
    },
    projects: { watch: (h: Handler) => (h([{ id: 'p1' }, { id: 'p2' }]), Promise.resolve(reg)) },
    log: { warn: (line: string) => void logged.push(line) },
    settings: {
      get: () => Promise.resolve(settings),
      secret: () => Promise.resolve('GOCSPX-made-up'),
      watch: (h: Handler) => ((onSettings = h), h(settings), Promise.resolve(reg)),
    },
    oauth: {
      authorize: (provider: { authUrl: string }) => new Promise((done) => asked.push({ provider, done })),
      refresh: () => Promise.resolve(token('AT-2')),
      forget: () => Promise.resolve(),
    },
    net: { fetchPublic: () => Promise.reject(new Error('not in this test')) },
    blobs: { put: () => Promise.resolve({ $blob: 'b' }) },
    links: { open: (url: string, { client }: { client: unknown }) => (links.push({ url, client }), Promise.resolve()) },
    actions: {
      on: (id: string, h: Handler) => ((on[`action ${id}`] = h), reg),
      update: (id: string, { target, label, busy, disabled }: { target: { view: number }; label: string; busy: boolean; disabled: boolean }) => {
        off.set(`${id} ${target.view}`, disabled)
        if (id === 'read') buttons.push({ label, busy, view: target.view })
        return Promise.resolve()
      },
    },
    views: {
      open: (options: Record<string, unknown>) => {
        if (refuseAgent && options.sendTo) return Promise.reject(Object.assign(new Error('no such agent'), { code: 'refused' }))
        // One with the same key that is open is found again, and keeps where it sends to unless this names another.
        const v = views.find((x) => !x.closed && x.options.key === options.key) ?? ({ options, placement: views.length + 1 } as (typeof views)[number])
        if (!views.includes(v)) views.push(v)
        if (options.sendTo) v.sendTo = options.sendTo
        return Promise.resolve({ placement: v.placement, ...says(v) })
      },
      list: () =>
        Promise.resolve(views.filter((v) => !v.closed).map((v) => ({ placement: v.placement, key: v.options.key, host: v.options.host, project: 'p1', ...says(v), close: () => ((v.closed = true), Promise.resolve()) }))),
      onItemText: (view: string, h: Handler) => ((on[`text ${view}`] = h), reg),
      onMessage: (view: string, h: Handler) => ((on[view] = h), reg),
      watch: (view: string, h: Handler) => (view === 'mail' ? ((on.pages = h), h([])) : h([{ post: (m: unknown) => (posted.push(m), Promise.resolve()) }]), Promise.resolve(reg)),
    },
  }
  // deno-lint-ignore no-explicit-any -- a fake of the parts it uses
  await plugin.activate(ctx as any)
  return {
    ask: (m: unknown) => on.account!(m),
    posted,
    views,
    buttons,
    off,
    links,
    others,
    answers: (how: (method: string) => unknown) => (answer = how),
    /** The agents there are, or none that is offered. */
    noAgent: () => (refuseAgent = true),
    /** What the mail's page, its header's buttons and core ask. */
    mail: (m: unknown, page: object) => on.mail!(m, page),
    press: (id: string, view: number, from: object = OWNER) => on[`action ${id}`]!({ view }, from),
    text: (key: string, from: object = OWNER) => on['text mail']!({ key, placement: 1, from }),
    pages: (list: object[]) => on.pages!(list),
    secrets,
    asked,
    marks,
    events,
    logged,
    /** A call of Inbox's. */
    call: (method: string, args: unknown = {}, from: object = { principal: { kind: 'plugin', plugin: 'bronos.inbox' } }) => Promise.resolve().then(() => service[method]!(args, from)),
    set: (more: object) => onSettings(settings = { ...settings, ...more }),
  }
}
/** The tracker, as it calls. */
const JIRA = { principal: { kind: 'plugin', plugin: 'bronos.jira' }, project: 'p1' }
const HARB = { source: 'bronos.jira', key: 'HARB-212', id: '10212' }
/** A backend with its list, and the page of the first view. `told`: what that page hears; `ready`: until it has the mail. */
async function opening() {
  const p = await started(KEPT)
  await until('the list is read', async () => (await listed(p)).total === 3)
  await p.call('setRead', { ids: ['18f0a1'], read: false })
  // deno-lint-ignore no-explicit-any -- what a page is told
  const told: any[] = []
  const page = { instance: 'i1', placement: 1, from: OWNER, post: (m: unknown) => (told.push(m), Promise.resolve()) }
  p.pages([page])
  return {
    p,
    page,
    told,
    open: (more: object = {}, from: object = JIRA) => p.call('open', { id: '18f0a1', where: 'tab', agent: null, about: HARB, ...more }, from),
    hello: (thread = '18f0a1') => p.mail({ do: 'hello', thread, account: (p.views[0]!.options.params as { account: string }).account }, page),
    ready: () => until('the mail is there', () => told.findLast((m) => m.head)?.head.state === 'ready'),
    said: () => told.findLast((m) => 'said' in m)?.said,
  }
}
/** Google answers nothing until the function this gives is called. `change`: what it has from then on. */
function holdGoogle() {
  const real = Deno.readTextFile
  let go = () => {}
  let waiting = 0
  // deno-lint-ignore no-explicit-any -- what the file has
  let change: (file: any) => void = () => {}
  const gate = new Promise<void>((yes) => (go = yes))
  Deno.readTextFile = async (path, options) => {
    if (!String(path).endsWith('google.json')) return real(path, options)
    waiting++
    await gate
    const file = JSON.parse(await real(path, options))
    change(file)
    return JSON.stringify(file)
  }
  return {
    waiting: () => waiting,
    go,
    has: (how: typeof change) => (change = how),
    end: () => (go(), void (Deno.readTextFile = real)),
  }
}
const listed = (p: { call: (method: string) => Promise<{ total: number; state: { state: string; text: string } }> }) => p.call('snapshot')
const KEPT = { account: JSON.stringify({ clientId: ID, grant: 'G-1' }) }
/** Until it is so. The stand-in reads a file for each answer, and how long that takes is this computer's business. */
async function until(what: string, so: () => boolean | Promise<boolean>) {
  for (const end = Date.now() + 20_000; Date.now() < end; await new Promise((go) => setTimeout(go, 2))) if (await so()) return
  throw new Error(`never: ${what}`)
}

Deno.test('the stand-in has the exports of the real one', async () => {
  assertEquals([API, AUTH_URL.startsWith('http://accounts.google.com/')], ['https://gmail.googleapis.com', true])
  // By its address, past the import map.
  const real = await Deno.readTextFile(new URL('../backend/google.js', import.meta.url))
  const standIn = await import('../backend/google.js')
  const names = [...real.matchAll(/^export const (\w+)/gm)].map((m) => m[1]).sort()
  assertEquals(Object.keys(standIn).sort(), names)
})

Deno.test('Sign in answers at once, and the page is told when it is done', async () => {
  const p = await started()
  const { account } = await p.ask({ do: 'signIn' })
  assertEquals([account.state, p.asked.length], ['waiting', 1])
  p.asked[0]!.done(token('AT-1'))
  await until('signed in, with a list', async () => (await listed(p)).state.state === 'ok' && (await listed(p)).total > 0)
  assertEquals(p.posted.at(-1), { account: { state: 'signedIn', email: 'sam@harbor.example', hasClient: true, problem: null } })
  assertEquals((await p.ask({ do: 'signOut' })).account.state, 'signedOut')
  assertEquals(p.secrets.size, 0)
})

Deno.test('a sign-in kept from before is looked at when the backend starts', async () => {
  const p = await started({ account: JSON.stringify({ clientId: ID, grant: 'G-1' }) })
  await until('the address is known', async () => (await p.ask({ do: 'look' })).account.email === 'sam@harbor.example')
})

Deno.test('a message that asks nothing it knows changes nothing', async () => {
  const p = await started()
  for (const m of [null, 'signIn', ['signIn'], {}, { do: 'delete' }, { do: { signIn: true } }]) {
    assertEquals((await p.ask(m)).account.state, 'signedOut')
  }
  assertEquals(p.asked.length, 0)
})

Deno.test('the read mark goes to the thread, and a thread that is gone says so', async () => {
  const labels = async () => {
    const headers = { authorization: 'Bearer AT-1' }
    const res = await send(`${API}/gmail/v1/users/me/threads/18f0a1`, { method: 'GET', headers })
    return (await res.json()).messages.map((m: { labelIds: string[] }) => m.labelIds.includes('UNREAD'))
  }
  assertEquals(await labels(), [false, true])
  await call('setUnread', { thread: '18f0a1', unread: false }, { token: 'AT-1' })
  assertEquals(await labels(), [false, false])
  await call('setUnread', { thread: '18f0a1', unread: true }, { token: 'AT-1' })
  assertEquals(await labels(), [true, true])
  const gone = await call('setUnread', { thread: 'gone', unread: true }, { token: 'AT-1' }).catch((e) => e)
  assertEquals(gone.kind, 'notFound')
})

Deno.test('Inbox takes the list, marks and reads a mail, and hears of it in every project', async () => {
  const p = await started(KEPT)
  await until('the list is read', async () => (await listed(p)).total === 3 && (await listed(p)).state.text === '')
  const page = await p.call('snapshot')
  assertEquals(page.items.map((i: { title: string }) => i.title), ['Your invoice for December', 'Re: The deploy is off until Monday', 'Lunch'])
  assertEquals([page.total, page.state.state], [3, 'ok'])
  assertEquals([...new Set(p.events.map((e) => e.project))].sort(), ['p1', 'p2'])
  assertEquals(await p.call('describe'), { name: 'Gmail', scope: 'Inbox, last 7 days', gives: 'items', can: ['open', 'setRead', 'refresh', 'content', 'signIn'] })
  const { id, rev } = page.items[1]
  assertEquals((await p.call('content', { id, rev })).parts.length, 2)
  const told = p.events.length
  assertEquals(await p.call('setRead', { ids: [id], read: !page.items[1].read }), { done: [id], refused: [] })
  await until('both projects heard', () => p.events.length >= told + 2)
  assertEquals(p.events.slice(told).map((e) => e.event), ['items', 'items'])
  await plugin.deactivate?.()
  // What is kept has no text of a mail.
  assertEquals([p.marks.has('list'), JSON.stringify([...p.marks.values()]).includes('look at the retry')], [true, false])
  assertEquals(p.logged, [])
  assertEquals((await p.ask({ do: 'signOut' })).account.state, 'signedOut')
  assertEquals((await p.call('snapshot')).total, 0)
  await until('nothing is kept', () => ![...p.marks.keys()].some((k) => k === 'list' || k.startsWith('part/')))
})

Deno.test('a label that is missing is on the settings page and in the state', async () => {
  const p = await started(KEPT)
  p.set({ from: 'label', label: 'Wrok' })
  await until('it is said', async () => (await p.ask({ do: 'look' })).account.problem?.title === 'Gmail has no label “Wrok”')
  assertEquals((await p.call('snapshot')).state.text, 'Gmail has no label “Wrok”')
  p.set({ label: 'work/clients' })
  await until('its list', async () => (await listed(p)).total === 1)
  assertEquals([(await p.ask({ do: 'look' })).account.problem, (await p.call('snapshot')).total], [null, 1])
})

Deno.test('a guest gets nothing, whichever plugin the call came through', async () => {
  const p = await started(KEPT)
  for (const from of [{ principal: { kind: 'plugin', plugin: 'bronos.inbox' }, guest: 'read' }, { principal: { kind: 'guest' } }]) {
    for (const method of ['describe', 'snapshot', 'setRead', 'content', 'signIn', 'open']) {
      assertEquals((await p.call(method, {}, from).catch((e) => e)).code, 'refused')
    }
  }
  for (const from of [{ principal: { kind: 'guest' } }, { principal: { kind: 'device' }, guest: 'read' }]) {
    const page = { instance: 'i', placement: 1, from, post: () => Promise.resolve() }
    for (const ask of [() => p.mail({ do: 'hello', thread: '18f0a1' }, page), () => p.text('18f0a1', from), () => p.press('read', 1, from), () => p.press('web', 1, from)]) {
      assertEquals((await Promise.resolve().then(ask).catch((e) => e)).code, 'refused')
    }
  }
  assertEquals([p.asked.length, p.views.length, p.links.length], [0, 0, 0])
})

Deno.test('open: one view for a conversation, with the agent asked for or the person’s pick; its page, its buttons and its text', async () => {
  const p = await started(KEPT)
  await until('the list is read', async () => (await listed(p)).total === 3)
  const bad = [null, {}, { id: 7, where: 'tab', agent: null }, { id: '18f0a1', where: 'zone', agent: null }, { id: '18f0a1', where: 'tab', agent: 7 }]
  for (const args of bad) assertEquals((await p.call('open', args).catch((e) => e)).code, 'badParams')
  for (const id of ['../x', 'ffff', '']) assertEquals((await p.call('open', { id, where: 'tab', agent: null }).catch((e) => e)).code, 'notFound')
  assertEquals(p.views.length, 0)
  // An earlier test may have read it.
  await p.call('setRead', { ids: ['18f0a1'], read: false })

  assertEquals(await p.call('open', { id: '18f0a1', where: 'overlay', agent: 'claude' }), null)
  const [{ options, meta }] = p.views as [(typeof p.views)[number]]
  const { params, ...rest } = options as { params: { thread: string; account: string } }
  assertEquals(rest, { view: 'mail', host: 'overlay', key: '18f0a1', title: 'Re: The deploy is off until Monday', focus: 'take', sendTo: { newTab: { agent: 'claude' } } })
  assertEquals([params.thread, typeof params.account, meta], ['18f0a1', 'string', 'Mira'])

  // deno-lint-ignore no-explicit-any -- what a page is told
  const told: any[] = []
  const page = { instance: 'i1', placement: 1, from: OWNER, post: (m: unknown) => (told.push(m), Promise.resolve()) }
  p.pages([page])
  let head = p.mail({ do: 'hello', thread: params.thread, account: params.account }, page)
  await until('the mail is there', () => (head = told.findLast((m) => m.head)?.head ?? head).state === 'ready')
  assertEquals([head.title, head.messages.length], ['Re: The deploy is off until Monday', 2])
  assertEquals(JSON.stringify(p.mail({ do: 'body', thread: '18f0a1', id: '18f0a1' }, page).tree).includes('look at the retry'), true)
  for (const m of [null, 7, { do: 'body' }, { do: 'body', thread: '../x', id: 1 }, { do: 'delete', thread: '18f0a1' }]) assertEquals(p.mail(m, page) ?? null, null)
  assertEquals((await p.text('18f0a1')).startsWith('A conversation of 2 messages'), true)

  assertEquals(p.buttons.at(-1), { label: 'Mark read', busy: false, view: 1 })
  await p.press('web', 1)
  assertEquals(p.links, [{ url: 'https://mail.google.com/mail/?authuser=sam%40harbor.example#all/18f0a1', client: 7 }])
  await p.press('web', 99)
  await p.press('read', 99)
  assertEquals(p.links.length, 1)
  await p.press('read', 1)
  assertEquals([p.buttons.at(-1)?.label, p.views[0]!.closed], ['Mark unread', true])

  // An agent that is not offered leaves the pick to the person. In a tab a mail that is read stays.
  p.noAgent()
  await p.call('open', { id: '18f0a1', where: 'tab', agent: 'nobody' })
  assertEquals([p.views.length, p.views[1]!.options.host, p.views[1]!.options.sendTo], [2, 'tab', undefined])
  await p.press('read', 2)
  await p.press('read', 2)
  assertEquals([p.buttons.at(-1)?.label, p.views[1]!.closed], ['Mark unread', undefined])

  // With the account its mail's subject goes too, and the name of who wrote it.
  assertEquals([p.views[1]!.title, p.views[1]!.meta], ['Re: The deploy is off until Monday', 'Mira'])
  await p.ask({ do: 'signOut' })
  await until('the title is gone', () => p.views[1]!.title === 'Mail')
  assertEquals(p.views[1]!.meta, null)
  assertEquals(p.logged, [])
  await plugin.deactivate?.()
})

Deno.test('a mail about an issue: the switch, the press on it at once, and one mark for both', async () => {
  const p = await started(KEPT)
  await until('the list is read', async () => (await listed(p)).total === 3)
  await p.call('setRead', { ids: ['18f0a1'], read: false })
  const { time } = (await p.call('snapshot')).items.find((i: { id: string }) => i.id === '18f0a1')
  const about = { source: 'bronos.jira', key: 'HARB-212', id: '10212' }
  const open = (more: object = {}) => p.call('open', { id: '18f0a1', where: 'tab', agent: null, ...more }, JIRA)
  await open({ about, agent: 'claude' })
  // deno-lint-ignore no-explicit-any -- what a page is told
  const told: any[] = []
  const page = { instance: 'i1', placement: 1, from: OWNER, post: (m: unknown) => (told.push(m), Promise.resolve()) }
  const hello = () => p.mail({ do: 'hello', thread: '18f0a1', account: (p.views[0]!.options.params as { account: string }).account }, page)
  p.pages([page])
  assertEquals(hello().about, { key: 'HARB-212' })
  await until('the mail is there', () => told.findLast((m) => m.head)?.head.state === 'ready')

  // The click is handed on before anything is waited for.
  p.answers(() => Promise.reject(Object.assign(new Error('no'), { code: 'refused', reason: 'noProvider' })))
  const press = p.mail({ do: 'issue', thread: '18f0a1', where: 'tab' }, page)
  const args = { key: 'HARB-212', mail: { source: 'bronos.gmail', id: '18f0a1', time, read: false }, where: 'tab', agent: 'claude' }
  assertEquals(p.others, [{ to: 'bronos.jira', project: 'p1', method: 'openFor', args, options: { hand: true } }])
  assertEquals(await press, { failed: 'The issue’s plugin is off in this project.' })
  assertEquals(p.views[0]!.closed, undefined)
  for (const where of [undefined, 'zone']) assertEquals(typeof (await p.mail({ do: 'issue', thread: '18f0a1', where }, page)).failed, 'string')
  assertEquals(p.others.length, 1)

  const said = () => told.findLast((m) => m.about)?.said
  const marks = [
    [() => ({ done: ['10212'], refused: [] }), ''],
    [() => ({ done: [], refused: [{ id: '10212', reason: 'news', text: 'There is more.' }] }), ''],
    [() => ({ done: [], refused: [{ id: '10212', reason: 'refused', text: 'Jira\u202e says no.' }] }), 'The issue is not marked read. Jira says no.'],
    [() => Promise.reject(new Error('gone')), 'The issue is not marked unread. Its plugin could not be asked.'],
    [() => null, ''],
  ] as const
  for (const [i, [how, line]] of marks.entries()) {
    p.answers(how)
    p.others.length = 0
    await p.press('read', 1)
    assertEquals(p.others, [{ to: 'bronos.jira', project: 'p1', method: 'setRead', args: { ids: ['10212'], read: i % 2 === 0, until: time }, options: { timeoutMs: 60_000 } }])
    await until(`it is said, or nothing: ${line}`, () => said() === line)
  }

  // After a stop it is there still. Opened again without it, or with a bad one, it is a mail like any other.
  await plugin.deactivate?.()
  const again = await started(Object.fromEntries(p.secrets), { marks: p.marks, views: p.views })
  assertEquals(again.mail({ do: 'hello', thread: '18f0a1' }, page).about, { key: 'HARB-212' })
  await plugin.deactivate?.()
  const others = [[{}, null], [{ about: { ...about, key: 'harb-212' } }, null], [{ about: { source: 'bronos.jira', key: 'HARB-9' } }, { key: 'HARB-9' }]] as const
  for (const [other, want] of others) {
    p.views.length = 0
    await open({ about })
    p.views.length = 0
    await open(other)
    assertEquals([hello().about, told.findLast((m) => 'about' in m).about], [want, want])
  }
  // Not in the tracker's list: there is nothing to mark there.
  p.others.length = 0
  await p.press('read', 1)
  assertEquals(p.others, [])
  // The press closes the mail once the issue is there.
  p.answers(() => null)
  assertEquals([await p.mail({ do: 'issue', thread: '18f0a1', where: 'tab' }, page), p.views[0]!.closed], [null, true])
  assertEquals((await p.mail({ do: 'issue', thread: '18f0a1', where: 'tab' }, { ...page, placement: 9 })).failed, 'It is no longer known which issue this is.')
  await p.ask({ do: 'signOut' })
  await until('its name is gone too', () => !p.marks.has('abouts') && told.findLast((m) => 'about' in m).about === null)
  assertEquals(p.logged, [])
  await plugin.deactivate?.()
})

Deno.test('no guest hears which issue a mail is about, nor what its tracker says', async () => {
  const { p, page, told, open, hello, ready } = await opening()
  const heard: unknown[] = []
  const post = (m: unknown) => (heard.push(m), Promise.resolve())
  p.pages([page, { ...page, instance: 'i2', from: { principal: { kind: 'guest' } }, post }, { ...page, instance: 'i3', from: { ...OWNER, guest: 'read' }, post }])
  await open()
  hello()
  await ready()
  p.answers(() => ({ refused: [{ id: '10212', reason: 'busy', text: 'Jira asks to wait.' }] }))
  await p.press('read', 1)
  await until('the person hears it', () => told.some((m) => m.said?.includes('Jira asks to wait.')))
  assertEquals([told.some((m) => m.about?.key === 'HARB-212'), heard], [true, []])
  await plugin.deactivate?.()
})

Deno.test('only the plugin that has the issue says that a mail is about it', async () => {
  const { p, open, hello } = await opening()
  const others = [{ principal: { kind: 'plugin', plugin: 'bronos.inbox' } }, { principal: { kind: 'plugin', plugin: 'test.jira' } }, OWNER]
  for (const from of others) {
    await open({}, from)
    assertEquals(hello().about, null)
    assertEquals((await open({ id: 'ffff' }, from).catch((e: unknown) => e)).code, 'notFound')
  }
  await open()
  assertEquals([hello().about, p.views.length], [{ key: 'HARB-212' }, 1])
  await plugin.deactivate?.()
})

Deno.test('a mark is for the issue it was pressed for, up to what was seen, and a switch closes only the view it was pressed in', async () => {
  const { p, page, told, open, hello, ready, said } = await opening()
  const { time } = (await p.call('snapshot')).items.find((i: { id: string }) => i.id === '18f0a1')
  await open()
  hello()
  assertEquals([p.off.get('read 1'), p.off.get('web 1')], [true, false])
  await p.press('read', 1)
  assertEquals(p.others, [])
  await ready()
  assertEquals(p.off.get('read 1'), false)
  p.answers(() => ({ refused: [{ id: '10212', reason: 'busy', text: 'Jira asks to wait.' }] }))
  const google = holdGoogle()
  try {
    const press = p.press('read', 1)
    await until('Gmail is asked', () => google.waiting() > 0)
    await open({ about: undefined })
    google.go()
    await press
  } finally {
    google.end()
  }
  assertEquals(p.others.map((o) => [o.method, o.args]), [['setRead', { ids: ['10212'], read: true, until: time }]])
  await new Promise((go) => setTimeout(go, 20))
  assertEquals([said(), told.findLast((m) => 'about' in m).about], ['', null])

  // The issue is slow to open, and the mail is opened once more meanwhile.
  await open()
  let there = () => {}
  p.answers(() => new Promise<void>((go) => (there = go)))
  const press = p.mail({ do: 'issue', thread: '18f0a1', where: 'tab' }, page)
  await open()
  there()
  assertEquals([await press, p.views[0]!.closed], [null, undefined])
  await plugin.deactivate?.()
})

Deno.test('the issue hears of what the page has shown, not of a mail that came since', async () => {
  const { p, page, open, hello, ready } = await opening()
  const { time } = (await p.call('snapshot')).items.find((i: { id: string }) => i.id === '18f0a1')
  await open()
  hello()
  await ready()
  const google = holdGoogle()
  try {
    // A newer mail is there. Neither the list nor the page knows of it.
    google.has((file) => {
      const { messages } = file.threads.find((t: { id: string }) => t.id === '18f0a1')
      messages.push({ ...messages.at(-1), id: '18f0a9', internalDate: String(Number(messages.at(-1).internalDate) + 60_000) })
    })
    google.go()
    // Gmail is asked right before the mark.
    assertEquals((await p.call('setRead', { ids: ['18f0a1'], read: true, until: time })).refused[0].reason, 'news')
    await p.mail({ do: 'issue', thread: '18f0a1', where: 'tab' }, page)
    assertEquals((p.others[0]!.args as { mail: { time: string } }).mail.time, time)
  } finally {
    google.end()
  }
  await plugin.deactivate?.()
})

Deno.test('a mail that left the list opens from its issue, and one that is gone does not', async () => {
  const { p, told, open, hello, page } = await opening()
  p.set({ from: 'label', label: 'work/clients' })
  await until('another list', async () => (await listed(p)).total === 1)
  const [{ id }] = (await p.call('snapshot')).items
  const out = ['18f0a1', '18f0b1', '18f0c1'].find((x) => x !== id)!
  assertEquals((await open({ id: out, about: undefined }).catch((e: unknown) => e)).code, 'notFound')
  for (const gone of ['ffff', '../x', '']) assertEquals((await open({ id: gone }).catch((e: unknown) => e)).code, 'notFound')
  assertEquals(p.views.length, 0)
  await open({ id: out })
  assertEquals([p.views[0]!.title === 'Mail', typeof p.views[0]!.meta], [false, 'string'])
  assertEquals(hello(out).about, { key: 'HARB-212' })
  await until('the mail is there', () => told.findLast((m) => m.head)?.head.state === 'ready')
  // It can be marked as any other.
  await p.press('read', 1)
  assertEquals(p.others.map((o) => o.method), ['setRead'])
  p.views[0]!.closed = true

  // Google is slow: the click is good for 2 s only, so the view opens, and has its name once that is known.
  const google = holdGoogle()
  try {
    const at = Date.now()
    const slow = ['18f0a1', '18f0b1', '18f0c1'].find((x) => x !== id && x !== out)!
    await open({ id: slow })
    assertEquals([Date.now() - at < 1_800, p.views[1]!.options.title, p.views[1]!.title], [true, 'Mail', undefined])
    // Pressed before anything is known of it: nothing of it was seen.
    void p.mail({ do: 'issue', thread: slow, where: 'tab' }, { ...page, placement: 2 })
    assertEquals((p.others.at(-1)!.args as { mail: { time: string } }).mail.time, '1970-01-01T00:00:00.000Z')
    await open({ id: slow })
    google.go()
    await until('it has its name', () => Boolean(p.views.at(-1)!.title))
  } finally {
    google.end()
  }
  await p.ask({ do: 'signOut' })
  assertEquals((await open({ id: out }).catch((e: unknown) => e)).reason, 'signedOut')
  await plugin.deactivate?.()
})

Deno.test('Send goes where the last opening says, also when that is nowhere', async () => {
  const { p, page, open } = await opening()
  const claude = { newTab: { agent: 'claude' } }
  const agent = async () => {
    await p.mail({ do: 'issue', thread: '18f0a1', where: 'zone' }, page)
    p.others.length = 0
    p.answers(() => Promise.reject(new Error('no')))
    await p.mail({ do: 'issue', thread: '18f0a1', where: 'tab' }, page)
    return (p.others[0]!.args as { agent: string | null }).agent
  }
  await open({ agent: 'claude' })
  assertEquals([p.views[0]!.sendTo, await agent()], [claude, 'claude'])
  await open({ agent: null })
  assertEquals([p.views[0]!.sendTo, await agent()], [null, null])
  await open({ agent: 'claude' })
  // Not offered here: not the one from before either. The issue's view hears which it was, as the contract has it.
  p.noAgent()
  await open({ agent: 'codex' })
  assertEquals([p.views.length, p.views[0]!.sendTo, await agent()], [1, null, 'codex'])
  await plugin.deactivate?.()
})

Deno.test('an overlay that is marked read waits a moment for the issue, and stays when that is refused', async () => {
  const { p, open, hello, told, said } = await opening()
  const over = async (how: () => unknown) => {
    p.views.length = told.length = 0
    await p.call('setRead', { ids: ['18f0a1'], read: false })
    await open({ where: 'overlay' })
    hello()
    await until('the mail is there', () => p.off.get('read 1') === false)
    p.answers(how)
    const at = Date.now()
    await p.press('read', 1)
    return [Boolean(p.views[0]!.closed), Date.now() - at] as const
  }
  const after = (ms: number, what: unknown) => () => new Promise((go) => setTimeout(() => go(what), ms))
  const no = (reason: string) => ({ refused: [{ id: '10212', reason, text: 'Jira asks to wait.' }] })
  assertEquals((await over(after(50, no('busy'))))[0], false)
  assertEquals(said(), 'The issue is not marked read. Jira asks to wait.')
  assertEquals((await over(after(50, no('news'))))[0], true)
  assertEquals((await over(after(50, { done: ['10212'], refused: [] })))[0], true)
  const [closed, ms] = await over(after(4_000, no('busy')))
  assertEquals([closed, ms >= 1_400 && ms < 3_000], [true, true])
  await new Promise((go) => setTimeout(go, 4_100 - ms))
  await plugin.deactivate?.()
})

Deno.test('Inbox starts the sign-in, and a sync says how it ended', async () => {
  const p = await started()
  const told = p.events.length
  const from = { principal: { kind: 'plugin', plugin: 'bronos.inbox' } }
  assertEquals((await p.call('signIn', {}, { ...from, handed: 7 })).started, true)
  assertEquals(p.asked.length, 1)
  // Without the person's click nothing is started, and the one that waits goes on.
  assertEquals([(await p.call('signIn', {}, from)).started, p.asked.length], [false, 1])
  p.asked[0]!.done(token('AT-1'))
  await until('a sync', () => p.events.slice(told).filter((e) => e.event === 'sync').at(-1)?.data.state?.state === 'ok')
})

Deno.test('a stop right after another account signed in: at the next start the tabs lose the subjects of the one before', async () => {
  const account = (owner: string) => ({ account: JSON.stringify({ clientId: ID, grant: 'G-1', email: 'sam@harbor.example', owner }) })
  const marks = new Map<string, unknown>()
  const p = await started(account('O-1'), { marks })
  await until('it is known whose they are', () => [...marks.values()].includes('O-1'))
  await plugin.deactivate?.()
  const tab = () => ({ options: { key: '18f0a1', host: 'tab' }, placement: 1, title: 'Re: The deploy is off until Monday', meta: 'Mira' })
  const same = await started(account('O-1'), { marks, views: [tab()] })
  await until('it runs', async () => (await listed(same)).total === 3)
  assertEquals(same.views[0]!.title, 'Re: The deploy is off until Monday')
  await plugin.deactivate?.()
  const other = await started(account('O-2'), { marks, views: [tab()] })
  await until('the title is gone', () => other.views[0]!.title === 'Mail' && other.views[0]!.meta === null)
  await plugin.deactivate?.()
  assertEquals(p.logged, [])
})
