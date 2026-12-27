'use strict'

const { createPrivateKey, randomUUID, sign } = require('node:crypto')

const cloud = 'https://opc-poster-d3g8xfd6maa757af2.api.tcloudbasegateway.com'
const origins = new Set(['https://www.magicj.cn', 'http://127.0.0.1:14379'])
const endpoint = '/officialwebsite/api/opc'
const maxBytes = 512 * 1024
const operations = new Set(['start', 'poll', 'cancel', 'profile', 'call', 'logout', 'upload', 'agenda'])
const deviceId = randomUUID()
let session, pendingLogin, key

async function login() {
  const started = Date.now()
  const response = await fetch(cloud + '/auth/v1/signin/anonymously', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-device-id': deviceId, 'x-request-id': randomUUID() },
    body: '{}', redirect: 'error', signal: AbortSignal.timeout(6000)
  })
  if (!response.ok) throw new Error()
  const { access_token: token, expires_in } = await response.json()
  if (!token || typeof token !== 'string') throw new Error()
  const ttl = Math.min(Number(expires_in) || 0, 7200)
  session = { token, expires: started + Math.max(0, ttl - 60) * 1000 }
  return token
}

function transportToken() {
  if (session && Date.now() < session.expires) return session.token
  if (!pendingLogin) pendingLogin = login().finally(() => { pendingLogin = undefined })
  return pendingLogin
}

function readMessage(event) {
  if (typeof event.body !== 'string' || event.body.length > Math.ceil(maxBytes / 3) * 4) return
  const raw = event.isBase64Encoded === true ? Buffer.from(event.body, 'base64') : Buffer.from(event.body)
  if (raw.length > maxBytes) return
  const { operation, scene, proof, token, data, action } = JSON.parse(raw.toString('utf8'))
  if (!operations.has(operation) || action !== undefined) return
  const challenge = operation === 'poll' || operation === 'cancel'
  const authenticated = !challenge && operation !== 'start' && (operation !== 'agenda' || !!token)
  const needsData = operation === 'call' || operation === 'upload' || operation === 'agenda'
  if (challenge && (typeof scene !== 'string' || !/^[a-f0-9]{32}$/.test(scene) ||
      typeof proof !== 'string' || !/^[a-f0-9]{64}$/.test(proof))) return
  if (authenticated && (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))) return
  if (needsData && (!data || typeof data !== 'object' || Array.isArray(data))) return
  if (challenge) return { operation, scene, proof }
  if (needsData) return { operation, token, data }
  return authenticated ? { operation, token } : { operation }
}

async function relay(message) {
  key ||= createPrivateKey({ key: Buffer.from(process.env.OPC_SIGNING_KEY, 'base64'), format: 'der', type: 'pkcs8' })
  if (key.asymmetricKeyType !== 'ed25519') throw new Error()
  const token = await transportToken()
  const payload = JSON.stringify(message)
  const timestamp = Date.now()
  const signature = sign(null, Buffer.from(String(timestamp) + '\n' + payload), key).toString('base64')
  const response = await fetch(cloud + '/v1/functions/posterRequests', {
    method: 'POST',
    headers: {
      'content-type': 'application/json', authorization: 'Bearer ' + token,
      'x-opc-relay': 'v1', 'x-request-id': randomUUID()
    },
    body: JSON.stringify({ action: 'webPortal', payload, timestamp, signature }),
    redirect: 'error', signal: AbortSignal.timeout(9000)
  })
  // A timed-out write may already have succeeded. Only refresh for the next request.
  if (response.status === 401 && session?.token === token) session = undefined
  if (!response.ok) throw new Error()
  const result = await response.json()
  if (typeof result?.ok !== 'boolean') throw new Error()
  return result
}

let agendaHandler
function serveAgenda(message) {
  if (!agendaHandler) {
    const cloudbase = require('@cloudbase/node-sdk')
    const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV })
    agendaHandler = require('./agenda').createAgendaHandler(app.database(), relay)
  }
  return agendaHandler(message)
}

exports.createHandler = (send = relay, agenda = serveAgenda) => async (event = {}) => {
  const headers = {}
  for (const [name, value] of Object.entries(event.headers || {})) headers[name.toLowerCase()] = value
  const origin = headers.origin
  const output = {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', Vary: 'Origin'
  }
  const reply = (statusCode, value) => ({
    statusCode, headers: output, isBase64Encoded: false,
    body: value === undefined ? '' : JSON.stringify(value)
  })
  const invalid = () => reply(400, { ok: false, message: '登录请求格式错误' })
  const host = headers.host || event.requestContext?.domainName
  const path = event.path || event.requestContext?.path
  if (host !== 'www.magicj.cn' || path !== endpoint || !origins.has(origin)) {
    return reply(403, { ok: false, message: '请从俱乐部网页访问' })
  }
  output['Access-Control-Allow-Origin'] = origin
  if (event.httpMethod === 'OPTIONS') {
    output['Access-Control-Allow-Methods'] = 'POST, OPTIONS'
    output['Access-Control-Allow-Headers'] = 'Content-Type'
    return reply(204)
  }
  if (event.httpMethod !== 'POST') return reply(405, { ok: false, message: '请求方式错误' })
  if (!/^application\/json(?:\s*;|$)/i.test(headers['content-type'] || '')) return invalid()
  let message
  try { message = readMessage(event) } catch { return invalid() }
  if (!message) return invalid()
  try {
    return reply(200, await (message.operation === 'agenda' ? agenda(message) : send(message)))
  } catch {
    return reply(502, { ok: false, message: '俱乐部云服务暂时不可用。如已提交，请先刷新查看结果。' })
  }
}

exports.main = exports.createHandler()

