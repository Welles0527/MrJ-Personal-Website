'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash, randomUUID } = require('node:crypto')
const { createAgendaHandler } = require('../cloudfunctions/opc-web-bridge/agenda')
const { createHandler } = require('../cloudfunctions/opc-web-bridge')

const admin = 'a'.repeat(64)
const member = 'b'.repeat(64)
const unbound = 'c'.repeat(64)
const expired = 'd'.repeat(64)

function snapshot(issue = '第 6 期') {
  return {
    issue, date: '2026-12-26', topic: '本期主题', club: 'OPC', code: '', topicLabel: '主题', logo: 'logo',
    cards: [{ type: 'codes', codes: [{ label: '签到', image: 'checkin' }] }],
    heading: '会议流程', columns: ['时间', '环节', 'G', 'Y', 'R', '担任者', '备注'],
    groups: [{ title: '开始', rows: [{ name: '开场', r: 4.5, person: '', level: '', member: null, prep: false, note: '' }] }],
    goalTitle: '', goalLabels: ['', '', '', ''], goals: [], staff: [], assets: []
  }
}

function setup() {
  const docs = new Map([['issue_template', {
    revision: 1, publishedRevision: 0, snapshot: snapshot(), publishedSnapshot: null
  }]])
  function store(records) {
    return {
      collection(name) {
        assert.equal(name, 'opc_agendas')
        return {
          doc(id) {
            return {
              async get() {
                return { data: records.has(id) ? [structuredClone(records.get(id))] : [] }
              },
              async set(data) {
                records.set(id, structuredClone(data))
                return {}
              }
            }
          }
        }
      }
    }
  }
  const db = store(docs)
  let queue = Promise.resolve()
  db.runTransaction = fn => {
    queue = queue.then(async () => {
      const copy = structuredClone(docs)
      const result = await fn(store(copy))
      for (const [key, value] of copy) docs.set(key, value)
      return result
    })
    return queue
  }
  const profiles = new Map([
    [admin, { ok: true, bound: { id: 'owner' }, level: 'admin' }],
    [member, { ok: true, bound: { id: 'member' }, level: 'member' }],
    [unbound, { ok: true, level: 'admin' }]
  ])
  const relay = async message => {
    assert.deepEqual(message, { operation: 'profile', token: message.token })
    return profiles.get(message.token) || { ok: false, reason: 'signedOut' }
  }
  const handler = createAgendaHandler(db, relay)
  const request = (token, action, args = {}) => handler({ token, data: { action, ...args } })
  const save = (id, record, expectedRevision = 0) => request(admin, 'save', { id, snapshot: record, expectedRevision })
  const publish = (id, expectedRevision) => request(admin, 'publish', { id, expectedRevision })
  return { handler, profiles, request, save, publish }
}

test('the bridge accepts anonymous agenda requests, preserves existing login and rejects bad envelopes', async () => {
  const { handler } = setup()
  const bridge = createHandler(async message => ({ ok: true, message }), handler)
  const send = async (message, origin = 'https://www.magicj.cn') => {
    const reply = await bridge({
      httpMethod: 'POST', headers: { host: 'www.magicj.cn', origin, 'content-type': 'application/json' },
      path: '/officialwebsite/api/opc', body: JSON.stringify(message)
    })
    return { status: reply.statusCode, ...JSON.parse(reply.body) }
  }
  const start = { operation: 'start' }
  assert.deepEqual((await send(start)).message, start)
  assert.equal((await send({ operation: 'call', data: {} })).status, 400)
  const list = { operation: 'agenda', data: { action: 'list', level: 'admin' } }
  assert.deepEqual(await send(list), { status: 200, ok: true, admin: false, issues: [] })
  assert.equal((await send({ ...list, token: admin })).admin, true)
  assert.equal((await send({ ...list, token: 'invalid' })).status, 400)
  assert.equal((await send(list, 'https://other.invalid')).status, 403)
  assert.equal((await send({ ...list, action: 'call' })).status, 400)
  assert.equal((await send({ ...list, extra: 'x'.repeat(524288) })).status, 400)
})

test('server checks current binding and admin level on each private operation', async () => {
  const { request, profiles } = setup()
  for (const token of [undefined, '', member, unbound]) {
    for (const action of ['save', 'publish', 'put', 'read', 'chunk']) {
      const result = await request(token, action, { id: 'template', admin: true, level: 'admin', bound: { id: 'test' } })
      assert.equal(result.reason, 'forbidden')
    }
    assert.equal((await request(token, 'save', { public: true })).reason, 'forbidden')
  }
  assert.equal((await request(expired, 'list')).reason, 'signedOut')
  assert.equal((await request(admin, 'list')).admin, true)
  profiles.set(admin, profiles.get(member))
  assert.equal((await request(admin, 'read', { id: 'template' })).reason, 'forbidden')
  assert.equal((await request(admin, 'list')).admin, false)
})

test('template is private and read-only, copy is independent, duplicate numbers are rejected', async () => {
  const { request, save, publish } = setup()
  assert.deepEqual((await request(admin, 'list')).issues, [])
  assert.equal((await request(admin, 'read', { id: 'template', public: true })).reason, 'forbidden')
  assert.equal((await save('template', snapshot(), 1)).reason, 'forbidden')
  assert.equal((await publish('template', 1)).reason, 'forbidden')
  const first = randomUUID(), second = randomUUID()
  const copy = (await request(admin, 'read', { id: 'template' })).snapshot
  assert.equal((await save(first, copy)).revision, 1)
  copy.issue = '第6 期 '
  assert.equal((await save(second, copy)).reason, 'duplicate')
  copy.issue = '第 7 期'
  assert.equal((await save(second, copy)).revision, 1)
  assert.equal((await request(admin, 'read', { id: first })).snapshot.issue, '第 6 期')
  assert.deepEqual((await request(admin, 'list')).issues.map(entry => entry.id), [second, first])
})

test('published snapshot, list metadata and referenced chunks never expose later drafts', async () => {
  const { request, save, publish } = setup()
  const id = randomUUID(), record = snapshot()
  const chunk = 'iVBORw0KGgo=', later = 'iVBORw0KGgoAAA=='
  const { hash } = await request(admin, 'put', { chunk })
  assert.equal(hash, createHash('sha256').update(chunk, 'utf8').digest('hex'))
  assert.equal((await request(admin, 'put', { chunk })).hash, hash)
  const privateHash = (await request(admin, 'put', { chunk: later })).hash
  record.assets.push({ mime: 'image/png', chunks: [hash] })
  record.logo = 'asset:0'
  assert.deepEqual(await save(id, record), { ok: true, revision: 1, publishedRevision: 0 })
  assert.deepEqual((await request(member, 'list')).issues, [])
  assert.equal((await request(undefined, 'read', { id, public: true })).reason, 'notFound')
  assert.equal((await request(admin, 'chunk', { id, hash: privateHash })).reason, 'notFound')
  assert.deepEqual(await publish(id, 1), { ok: true, revision: 1, publishedRevision: 1 })
  const published = structuredClone(record)
  record.issue = '第 8 期'
  record.topic = '仅供内部'
  record.date = '2027-01-09'
  record.groups[0].rows[0].note = '草稿备注'
  record.assets[0].chunks[0] = privateHash
  assert.deepEqual(await save(id, record, 1), { ok: true, revision: 2, publishedRevision: 1 })
  assert.equal((await save(randomUUID(), published)).reason, 'duplicate')
  for (const token of [undefined, member, admin]) {
    assert.deepEqual((await request(token, 'list', { public: true })).issues, [{
      id, issue: published.issue, topic: published.topic, date: published.date, revision: 1, publishedRevision: 1
    }])
    assert.deepEqual(await request(token, 'read', { id, public: true }),
      { ok: true, snapshot: published, revision: 1, publishedRevision: 1 })
    assert.equal((await request(token, 'chunk', { id, hash: privateHash, public: true })).reason, 'notFound')
    assert.deepEqual(await request(token, 'chunk', { id, hash, public: true }), { ok: true, chunk })
  }
  assert.equal((await request(admin, 'chunk', { id, hash: privateHash })).chunk, later)
  assert.equal((await publish(id, 1)).reason, 'conflict')
  assert.equal((await publish(id, 2)).publishedRevision, 2)
  assert.equal((await request(undefined, 'read', { id, public: true })).snapshot.topic, record.topic)
  assert.equal((await request(member, 'chunk', { id, hash, public: true })).reason, 'notFound')
})

test('concurrent saves conflict and more than 100 issues stay ordered by creation time', async () => {
  const { request, save, publish } = setup()
  const id = randomUUID()
  const writes = await Promise.all([save(id, snapshot('0')), save(id, snapshot('1'))])
  assert.equal(writes.filter(r => r.ok).length, 1)
  assert.equal(writes.filter(r => r.reason === 'conflict').length, 1)
  await publish(id, 1)
  for (let n = 2; n <= 102; n++) {
    const next = randomUUID()
    assert.equal((await save(next, snapshot(String(n)))).ok, true)
    assert.equal((await publish(next, 1)).ok, true)
  }
  await save(id, snapshot('上期'), 1)
  const list = (await request(undefined, 'list')).issues
  assert.equal(list.length, 102)
  assert.equal(list[0].issue, '102')
  assert.equal(list.at(-1).id, id)
})

test('rejects malformed snapshots, missing chunks, invalid R and oversized uploads', async () => {
  const { request, save } = setup()
  const id = randomUUID()
  for (const r of [-1, 0.2, 1441, '5', NaN]) {
    const record = snapshot()
    record.groups[0].rows[0].r = r
    assert.equal((await save(id, record)).reason, 'invalid')
  }
  assert.equal((await save('bogus', snapshot())).reason, 'invalid')
  for (const chunk of ['bad', '%=', 'a'.repeat(262148)]) {
    assert.equal((await request(admin, 'put', { chunk })).reason, 'invalid')
  }
  const record = snapshot()
  record.assets = [{ mime: 'image/png', chunks: ['a'.repeat(64)] }]
  assert.equal((await save(id, record)).reason, 'invalid')
  record.logo = 'asset:0'
  assert.equal((await save(id, record)).reason, 'missingAsset')
  record.assets[0].mime = 'image/svg+xml'
  assert.equal((await save(id, record)).reason, 'invalid')
  record.topic = 'x'.repeat(420000)
  assert.equal((await save(id, record)).reason, 'tooLarge')
})
