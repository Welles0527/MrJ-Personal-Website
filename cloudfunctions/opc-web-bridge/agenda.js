'use strict'

const { createHash } = require('node:crypto')

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const hashPattern = /^[0-9a-f]{64}$/
const hashOf = chunk => createHash('sha256').update(chunk, 'utf8').digest('hex')
const mimeTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const messages = {
  signedOut: '登录已失效，请重新登录',
  forbidden: '仅已绑定的管理员可以操作会议流程',
  conflict: '本期流程已被更新，请刷新后再操作',
  duplicate: '该期号已存在，请使用不同的期号',
  notFound: '未找到该流程或图片',
  missingAsset: '图片未完整上传，请重新保存',
  invalid: '会议流程数据格式不正确，请检查期号、时间和图片',
  tooLarge: '会议流程或图片过大，请缩减后再保存',
  unavailable: '暂时无法访问云端流程，如已提交请先刷新确认结果'
}
const error = reason => ({ ok: false, reason, message: messages[reason] })
function check(condition, reason = 'invalid') {
  if (!condition) throw new Error(reason)
}
function array(value, max) {
  check(Array.isArray(value))
  check(value.length <= max, 'tooLarge')
  return value
}
function text(value, max = 8000) {
  check(typeof value === 'string' && value.length <= max)
}
function fields(obj, strings, others = '') {
  check(obj && typeof obj === 'object' && !Array.isArray(obj))
  const names = strings ? strings.split(' ') : []
  for (const key of names) text(obj[key])
  const allowed = names.concat(others ? others.split(' ') : [])
  check(Object.keys(obj).every(key => allowed.includes(key)))
}

function validateSnapshot(snapshot) {
  check(snapshot && Buffer.byteLength(JSON.stringify(snapshot)) <= 400 * 1024, 'tooLarge')
  fields(snapshot, 'club topicLabel topic date issue code heading goalTitle', 'logo cards columns groups goalLabels goals staff assets')
  text(snapshot.issue, 64)
  text(snapshot.topic, 256)
  check(snapshot.issue.trim() && (!snapshot.date || /^\d{4}-\d\d-\d\d$/.test(snapshot.date)))
  check(array(snapshot.columns, 7).length === 7 && array(snapshot.goalLabels, 4).length === 4)
  for (const label of [...snapshot.columns, ...snapshot.goalLabels]) text(label)
  const assets = array(snapshot.assets, 64)
  const hashes = new Set()
  let parts = 0
  for (const asset of assets) {
    fields(asset, 'mime', 'chunks')
    check(mimeTypes.includes(asset.mime) && array(asset.chunks, 108).length)
    parts += asset.chunks.length
    check(parts <= 120, 'tooLarge')
    for (const hash of asset.chunks) {
      check(typeof hash === 'string' && hashPattern.test(hash))
      hashes.add(hash)
    }
  }
  const used = new Set()
  function image(ref) {
    if (['', 'logo', 'signup', 'checkin', 'vote', 'ivan'].includes(ref)) return
    check(typeof ref === 'string' && /^asset:(0|[1-9]\d?)$/.test(ref) && Number(ref.slice(6)) < assets.length)
    used.add(ref)
  }
  image(snapshot.logo)
  const cardText = {
    text: 'title body', word: 'title word body', image: 'caption',
    poster: 'title label speaker role caption tagline qrLabel club',
    talk: 'title label body speaker role note', codes: '', details: ''
  }
  const cardOther = { image: 'src', poster: 'portrait qr', talk: 'points', codes: 'codes', details: 'lines' }
  for (const card of array(snapshot.cards, 100)) {
    check(typeof card?.type === 'string' && Object.hasOwn(cardText, card.type))
    fields(card, ('type ' + cardText[card.type]).trim(), cardOther[card.type])
    if (card.type === 'image') image(card.src)
    if (card.type === 'poster') { image(card.portrait); image(card.qr) }
    if (card.type === 'talk') for (const point of array(card.points, 100)) text(point)
    if (card.type === 'details') for (const line of array(card.lines, 100)) fields(line, 'label value')
    if (card.type === 'codes') for (const code of array(card.codes, 64)) {
      fields(code, 'label', 'image')
      image(code.image)
    }
  }
  check(used.size === assets.length)
  let count = 0
  for (const group of array(snapshot.groups, 150)) {
    fields(group, 'title', 'rows')
    for (const row of array(group.rows, 500)) {
      fields(row, 'name person level note', 'r prep member')
      check(++count <= 500, 'tooLarge')
      check(typeof row.r === 'number' && row.r >= 0 && row.r <= 1440 && Number.isInteger(row.r * 2))
      check(typeof row.prep === 'boolean' && [null, false, true].includes(row.member))
    }
  }
  for (const goal of array(snapshot.goals, 500)) fields(goal, 'title speaker level goal')
  for (const person of array(snapshot.staff, 500)) fields(person, 'role name level')
  return hashes
}
exports.validateSnapshot = validateSnapshot

function createAgendaHandler(db, relay) {
  const doc = (id, store) => store.collection('opc_agendas').doc(id)
  async function get(id, store = db) {
    const result = await doc(id, store).get()
    check(!result.code, 'unavailable')
    const value = Array.isArray(result.data) ? result.data[0] : result.data
    return value && Object.keys(value).length ? value : null
  }
  async function set(id, value, store = db) {
    const result = await doc(id, store).set(value)
    check(!result.code, 'unavailable')
  }

  async function update({ action, id, snapshot, expectedRevision }) {
    check(Number.isSafeInteger(expectedRevision) && expectedRevision >= 0)
    if (action === 'save') {
      const hashes = [...validateSnapshot(snapshot)]
      for (let i = 0; i < hashes.length; i += 6) {
        await Promise.all(hashes.slice(i, i + 6).map(async hash => {
          const item = await get('chunk_' + hash)
          check(item && typeof item.chunk === 'string' && hashOf(item.chunk) === hash, 'missingAsset')
        }))
      }
    }
    return db.runTransaction(async tx => {
      const current = await get('issue_' + id, tx)
      if ((current?.revision || 0) !== expectedRevision) return error('conflict')
      if (!current && action === 'publish') return error('notFound')
      // A single transactional directory preserves creation order without a query page limit.
      const issues = (await get('directory', tx))?.issues || []
      const item = issues.find(entry => entry.id === id)
      if (!!item !== !!current) return error('unavailable')
      const publishing = action === 'publish'
      const draft = publishing ? current.snapshot : snapshot
      const { issue, date, topic } = draft
      const number = issue.replace(/\s/g, '')
      if (issues.some(other => other.id !== id && [other.draft, other.published].some(meta =>
        meta && meta.issue.replace(/\s/g, '') === number))) return error('duplicate')
      const revision = publishing ? current.revision : expectedRevision + 1
      const publishedRevision = publishing ? revision : (current?.publishedRevision || 0)
      const meta = { issue, date, topic, revision }
      const entry = item || { id, published: null }
      if (!item) issues.unshift(entry)
      entry.draft = meta
      if (publishing) entry.published = meta
      if (Buffer.byteLength(JSON.stringify(issues)) > 800 * 1024) return error('tooLarge')
      await set('issue_' + id, {
        snapshot: draft, revision, publishedRevision,
        publishedSnapshot: publishing ? draft : (current?.publishedSnapshot || null)
      }, tx)
      await set('directory', { issues }, tx)
      return { ok: true, revision, publishedRevision }
    })
  }

  return async ({ token, data }) => {
    try {
      check(data && typeof data === 'object' && !Array.isArray(data))
      const { action, id, hash, chunk } = data
      const reading = action === 'read' || action === 'chunk'
      check(reading || ['list', 'put', 'save', 'publish'].includes(action))
      const isPublic = (reading || action === 'list') && data.public === true
      let admin = false
      if (token && !isPublic) {
        check(typeof token === 'string' && hashPattern.test(token), 'signedOut')
        const profile = await relay({ operation: 'profile', token })
        if (!profile?.ok) return error(profile?.reason === 'signedOut' ? 'signedOut' : 'unavailable')
        admin = !!profile.bound?.id && profile.level === 'admin'
      }
      if (action === 'list') {
        const issues = []
        for (const entry of (await get('directory'))?.issues || []) {
          const meta = admin ? entry.draft : entry.published
          if (!meta || entry.id === 'template') continue
          const { issue, date, topic, revision } = meta
          issues.push({ id: entry.id, issue, date, topic, revision, publishedRevision: entry.published?.revision || 0 })
        }
        return { ok: true, admin, issues }
      }
      check(admin || isPublic, 'forbidden')
      if (action === 'put') {
        check(typeof chunk === 'string' && chunk.length > 0 && chunk.length <= 262144 &&
          /^[A-Za-z0-9+/]+={0,2}$/.test(chunk) && Buffer.from(chunk, 'base64').toString('base64') === chunk)
        const digest = hashOf(chunk)
        await set('chunk_' + digest, { chunk })
        return { ok: true, hash: digest }
      }
      if (id === 'template') check(admin && reading, 'forbidden')
      else check(typeof id === 'string' && uuid.test(id))
      if (!reading) return await update(data)

      const record = await get('issue_' + id)
      const snapshot = isPublic ? record?.publishedSnapshot : record?.snapshot
      if (!snapshot) return error('notFound')
      if (action === 'chunk') {
        check(typeof hash === 'string' && hashPattern.test(hash))
        if (!snapshot.assets.some(asset => asset.chunks.includes(hash))) return error('notFound')
        const part = await get('chunk_' + hash)
        return part ? { ok: true, chunk: part.chunk } : error('missingAsset')
      }
      const publishedRevision = record.publishedRevision
      return { ok: true, snapshot, revision: isPublic ? publishedRevision : record.revision, publishedRevision }
    } catch (err) {
      return error(Object.hasOwn(messages, err.message) ? err.message : 'unavailable')
    }
  }
}

exports.createAgendaHandler = createAgendaHandler
