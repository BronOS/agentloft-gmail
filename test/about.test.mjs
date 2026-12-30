// What a mail is about, as another plugin says it, and which view it was said for.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { aboutOf, Abouts } from '../backend/about.js'
import { Store } from './world.mjs'

const ME = 'bronos.gmail'
const ISSUE = { source: 'bronos.jira', key: 'HARB-212', id: '10212' }
const TIME = '2026-12-30T09:48:00.000Z'
const views = [{ placement: 1, key: 'a' }, { placement: 2, key: 'b' }]

test('an issue is taken as the contract has it, and one with anything wrong is none', () => {
  assert.deepEqual(aboutOf({ ...ISSUE, html: '<b>' }, ME), ISSUE)
  assert.deepEqual(aboutOf({ source: 'test.jira', key: 'A_1-9' }, ME), { source: 'test.jira', key: 'A_1-9' })
  assert.ok(aboutOf({ source: `a.${'b'.repeat(62)}`, key: `A${'B'.repeat(49)}-1234567890`, id: '!#[]~'.repeat(40) }, ME))
  for (const none of [undefined, null, 7, 'HARB-212', [], {}]) assert.equal(aboutOf(none, ME), null)
  for (const source of [undefined, 7, '', 'jira', 'Bronos.jira', 'bronos.', '.jira', 'bronos.jira ', 'bronos.jira\n', `a.${'b'.repeat(63)}`, ME]) assert.equal(aboutOf({ ...ISSUE, source }, ME), null, String(source))
  for (const key of [undefined, 212, '', 'harb-212', 'HARB-0', 'HARB-012', 'HARB212', '1A-1', ' HARB-1', 'HARB-1\n', '<b>A-1</b>', 'HARB-12345678901', `A${'B'.repeat(50)}-1`]) assert.equal(aboutOf({ ...ISSUE, key }, ME), null, String(key))
  for (const id of [null, 10212, '', 'a b', 'a"b', 'a\\b', 'é', 'a\n', 'x'.repeat(201)]) assert.equal(aboutOf({ ...ISSUE, id }, ME), null, String(id))
})

test('a view opened for an issue, and again for none; after a stop it is known only of the views that are still there', async () => {
  const store = new Store()
  const abouts = new Abouts(store, ME)
  await abouts.load(views)
  abouts.put(1, 'a', aboutOf(ISSUE, ME), TIME, 'claude')
  for (const agent of [undefined, null, 7, '', 'a b', 'x'.repeat(129)]) {
    abouts.put(2, 'b', aboutOf(ISSUE, ME), TIME, agent)
    assert.equal(abouts.of(2, 'b').agent, null)
  }
  abouts.put(3, 'c', null, TIME)
  assert.deepEqual(abouts.of(1, 'a'), { ...ISSUE, thread: 'a', time: TIME, agent: 'claude' })
  assert.deepEqual([abouts.of(1, 'b'), abouts.of(3, 'c')], [null, null])
  const again = async (there) => {
    await new Promise(setImmediate)
    const next = new Abouts(store, ME)
    await next.load(there)
    return next
  }
  assert.deepEqual((await again(views)).of(1, 'a'), abouts.of(1, 'a'))
  // Its placement is another view's by now, or nobody's.
  const later = await again([{ placement: 1, key: 'c' }])
  assert.deepEqual([later.of(1, 'c'), later.of(1, 'a'), later.of(2, 'b')], [null, null, null])
  abouts.put(1, 'a', null, TIME)
  assert.deepEqual([abouts.of(1, 'a'), (await again(views)).of(1, 'a')], [null, null])
  // With the account it goes from the storage too.
  assert.deepEqual([abouts.clear(), abouts.clear()], [[2], []])
  await again(views)
  assert.equal(store.data.size, 0)
})

test('what is kept goes with the account also when its views were closed before a stop, so that nothing of it is here', async () => {
  const store = new Store()
  const abouts = new Abouts(store, ME)
  abouts.put(1, 'a', aboutOf(ISSUE, ME), TIME)
  await new Promise(setImmediate)
  assert.equal(store.data.size, 1)
  const next = new Abouts(store, ME)
  await next.load([])
  assert.deepEqual(next.clear(), [])
  await new Promise(setImmediate)
  assert.equal(store.data.size, 0)
})

test('what is kept is checked again, and a storage that fails costs nothing now', async () => {
  const store = new Store()
  for (const bad of ['x', [7, null, [1], [1, 'a', TIME], [1, 'a', 'today', ISSUE], [1, 'a', TIME, { ...ISSUE, key: '<b>' }]]]) {
    store.data.set('abouts', JSON.stringify(bad))
    const abouts = new Abouts(store, ME)
    await abouts.load(views)
    assert.equal(abouts.of(1, 'a'), null)
  }
  store.fail = () => {
    throw new Error('locked')
  }
  const abouts = new Abouts(store, ME)
  await abouts.load(views)
  abouts.put(1, 'a', aboutOf(ISSUE, ME), TIME)
  await new Promise(setImmediate)
  assert.equal(abouts.of(1, 'a').key, 'HARB-212')
})
