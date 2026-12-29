import { fail, hasQpay, hasSms, HttpError, isDemo, json, now, settings } from './lib.js'
import { currentUser, login, logout, requestOtp } from './auth.js'
import { hasBank, adminBarimts, checkPayment, demoPay, listBarimts, qpayCallback, reviewBarimt, startPayment } from './payments.js'
import { legacy } from './legacy.js'
import * as c from './customer.js'
import * as s from './staff.js'
import { research, track } from './research.js'
import * as b from './bank.js'
import * as m from './masters.js'
import * as o from './orgs.js'
import * as t from './team.js'
import * as g from './registry.js'

const ASSETS = __ASSETS__ // eslint-disable-line no-undef -- build-worker.mjs орлуулна
const textTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json'
}

const ANY = null, C = ['customer'], A = ['admin'], G = ['engineer'], U = ['customer', 'engineer', 'admin']
// [арга, зам, эрх, үйлдэл]. Эрхийг энд нэг газар шалгана; :id параметр болно.
const routes = [
  ['GET', '/api/config', ANY, async ({ env }) => {
    const v = await settings(env)
    return { demo: isDemo(env), sms: hasSms(env), qpay: hasQpay(env), bank: hasBank(v), emergency_deposit: Number(v.emergency_deposit), lift_bonus: Number(v.lift_bonus), phone: v.contact_phone || '' }
  }],
  ['GET', '/api/me', ANY, c.me],
  ['POST', '/api/otp', ANY, requestOtp], ['POST', '/api/login', ANY, login], ['POST', '/api/logout', ANY, logout],
  ['GET', '/api/products', ANY, c.products], ['GET', '/api/diagnosis', ANY, c.diagnosis],
  ['GET', '/api/files/:id', ANY, c.getFile], ['POST', '/api/files', U, c.upload],
  ['GET', '/api/qpay/callback', ANY, qpayCallback], ['POST', '/api/qpay/callback', ANY, qpayCallback],

  ['PUT', '/api/profile', C, c.saveProfile],
  ['GET', '/api/lifts', C, c.listLifts], ['POST', '/api/lifts', C, c.createLift], ['PUT', '/api/lifts/:id', C, c.updateLift], ['POST', '/api/lifts/:id/submit', C, c.submitLift],
  ['GET', '/api/orders', C, c.listOrders], ['POST', '/api/orders', C, c.createOrder], ['POST', '/api/orders/:id/cancel', C, c.cancelOrder], ['GET', '/api/rewards', C, c.rewards],
  ['GET', '/api/stock', C, c.listStock], ['POST', '/api/stock', C, c.createStock], ['POST', '/api/stock/:id/bonus', C, c.stockBonus], ['POST', '/api/stock/:id/receipt', C, o.stockReceipt], ['GET', '/api/orgs', C, o.myOrgs], ['GET', '/api/ebarimts', C, listBarimts], ['GET', '/api/admin/ebarimts', A, adminBarimts], ['POST', '/api/admin/ebarimts/:id', A, reviewBarimt], ['GET', '/api/admin/orgs', A, o.adminOrgs],
  ['GET', '/api/team', C, t.getTeam], ['POST', '/api/team', C, t.addMember], ['POST', '/api/team/:id/remove', C, t.removeMember], ['POST', '/api/team/:id/rescue', C, t.setRescue], ['PUT', '/api/service', C, t.saveService],
  ['GET', '/api/work', C, t.work], ['POST', '/api/work/reports', C, t.report], ['POST', '/api/work/reports/:id/close', C, t.closeReport], ['POST', '/api/work/parts', C, t.requestPart], ['POST', '/api/work/parts/:id/fit', C, t.confirmFit],
  ['GET', '/api/emergencies', C, c.listEmergencies], ['POST', '/api/emergencies', C, c.createEmergency], ['POST', '/api/emergencies/:id/rate', C, c.rateEmergency],
  ['GET', '/api/messages', C, c.messages], ['POST', '/api/messages', C, c.sendMessage],
  ['GET', '/api/consults', C, c.listConsults], ['POST', '/api/consults', C, c.createConsult],
  ['GET', '/api/contract', C, c.getContract], ['PUT', '/api/contract', C, c.saveContract], ['POST', '/api/contract/sign', C, c.signContract],
  ['GET', '/api/receipts', C, c.listReceipts], ['POST', '/api/receipts', C, c.createReceipt],
  ['GET', '/api/payments', C, b.listBills], ['POST', '/api/payments/:id/transferred', C, b.transferred], ['GET', '/api/invoices/:id', ['customer', 'admin'], b.invoice], ['GET', '/api/admin/bank', A, b.adminBank], ['POST', '/api/admin/bank', A, b.markPaid],
  ['POST', '/api/payments', C, startPayment], ['POST', '/api/payments/:id/check', C, checkPayment], ['POST', '/api/payments/:id/demo', C, demoPay],

  ['POST', '/api/masters', ANY, m.joinMaster], ['POST', '/api/master/answer', C, m.answerOffer], ['GET', '/api/admin/masters', A, m.adminMasters], ['POST', '/api/admin/masters', A, m.addMaster], ['POST', '/api/admin/masters/:id', A, m.reviewMaster], ['POST', '/api/admin/masters/:id/remove', A, m.removeMaster],
  ['POST', '/api/events', ANY, track], ['GET', '/api/admin/research', A, research],
  ['POST', '/api/survey', ['engineer', 'admin'], g.addSurvey], ['POST', '/api/admin/survey', A, g.importSurvey], ['GET', '/api/admin/registry', A, g.registry], ['GET', '/api/admin/registry-csv', A, g.exportCsv],
  ['GET', '/api/engineer/jobs', G, s.engineerJobs], ['POST', '/api/engineer/emergencies/:id', G, s.engineerEmergency], ['POST', '/api/engineer/consults/:id', G, s.engineerConsult],

  ['GET', '/api/admin/overview', A, s.overview], ['GET', '/api/admin/sales', A, s.sales],
  ['GET', '/api/admin/lifts', A, s.adminLifts], ['POST', '/api/admin/lifts/:id', A, s.reviewLift],
  ['GET', '/api/admin/products', A, s.adminProducts], ['POST', '/api/admin/products', A, s.saveProduct],
  ['GET', '/api/admin/orders', A, s.adminOrders], ['POST', '/api/admin/orders', A, s.phoneOrder], ['POST', '/api/admin/orders/:id', A, s.updateOrder],
  ['GET', '/api/admin/stock', A, s.adminStock], ['POST', '/api/admin/stock/:id', A, s.quoteStock],
  ['GET', '/api/admin/faults', A, s.adminFaults], ['POST', '/api/admin/faults', A, s.saveFault],
  ['GET', '/api/admin/emergencies', A, s.adminEmergencies], ['POST', '/api/admin/emergencies/:id', A, s.updateEmergency],
  ['GET', '/api/admin/consults', A, s.adminConsults], ['POST', '/api/admin/consults/:id', A, s.assignConsult],
  ['GET', '/api/admin/chats', A, s.adminChats], ['GET', '/api/admin/chats/:id', A, s.adminChat], ['POST', '/api/admin/chats/:id', A, s.adminReply],
  ['GET', '/api/admin/contracts', A, s.adminContracts], ['POST', '/api/admin/contracts/:id', A, s.reviewContract],
  ['GET', '/api/admin/receipts', A, s.adminReceipts], ['POST', '/api/admin/receipts/:id', A, s.reviewReceipt],
  ['GET', '/api/admin/staff', A, s.adminStaff], ['POST', '/api/admin/staff', A, s.saveStaff],
  ['GET', '/api/admin/settings', A, s.getSettings], ['PUT', '/api/admin/settings', A, s.saveSettings]
].map(([method, path, roles, run]) => ({ method, roles, run, re: new RegExp('^' + path.replace(/:id/g, '([\\w-]{1,64})') + '$') }))

// Ижил Idempotency-Key-тэй хүсэлт хоёр дахь удаагаа шинэ бүртгэл үүсгэхгүй.
async function once(env, user, key, run) {
  const claim = await env.DB.prepare('INSERT OR IGNORE INTO idempotency (user_id,key,created_at) VALUES (?,?,?)').bind(user.id, key, now()).run()
  if (!claim.meta.changes) {
    const row = await env.DB.prepare('SELECT response FROM idempotency WHERE user_id=? AND key=?').bind(user.id, key).first()
    return row?.response ? JSON.parse(row.response) : fail(409, 'Хүсэлтийг боловсруулж байна. Түр хүлээнэ үү.')
  }
  try {
    const out = await run()
    await env.DB.prepare('UPDATE idempotency SET response=? WHERE user_id=? AND key=?').bind(JSON.stringify(out), user.id, key).run()
    return out
  } catch (e) {
    await env.DB.prepare('DELETE FROM idempotency WHERE user_id=? AND key=?').bind(user.id, key).run()
    throw e
  }
}

async function api(req, env, url) {
  const old = await legacy(req, env, url, async () => {
    const origin = req.headers.get('origin')
    return (!origin || origin === url.origin) && (await currentUser(req, env))?.role === 'admin'
  })
  if (old) return old
  const hits = routes.filter(r => r.re.test(url.pathname))
  const route = hits.find(r => r.method === req.method) || fail(hits.length ? 405 : 404, 'Хаяг олдсонгүй.')
  const callback = url.pathname === '/api/qpay/callback'
  const origin = req.headers.get('origin')
  if (req.method !== 'GET' && !callback && origin && origin !== url.origin) fail(403, 'Зөвшөөрөгдөөгүй эх сурвалж.')
  const user = callback ? null : await currentUser(req, env)
  if (route.roles && !user) fail(401, 'Нэвтэрнэ үү.')
  if (route.roles && !route.roles.includes(user.role)) fail(403, 'Танд энэ үйлдлийн эрх байхгүй.')
  let body = {}
  if (req.method !== 'GET' && !callback && url.pathname !== '/api/files') {
    body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Хүсэлтийн хэлбэр буруу байна.')
  }
  const ctx = { req, env, url, user, body, params: route.re.exec(url.pathname).slice(1) }
  const key = req.headers.get('idempotency-key')
  const out = key && user && req.method === 'POST' && url.pathname !== '/api/files' && url.pathname !== '/api/logout'
    ? await once(env, user, key.slice(0, 80), () => route.run(ctx)) : await route.run(ctx)
  return out instanceof Response ? out : json(out)
}

function asset(url) {
  let path
  try { path = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname) } catch { path = '' }
  if (!Object.hasOwn(ASSETS, path)) return new Response('Not found', { status: 404 })
  const extension = path.slice(path.lastIndexOf('.')), bytes = Uint8Array.from(atob(ASSETS[path]), ch => ch.charCodeAt(0))
  const headers = { 'content-type': textTypes[extension] || 'application/octet-stream', 'cache-control': ['.html', '.js'].includes(extension) ? 'no-cache' : 'public, max-age=3600' }
  return new Response(bytes, { headers })
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    let res
    if (!url.pathname.startsWith('/api/')) res = asset(url)
    else try { res = await api(req, env, url) } catch (e) {
      if (!(e instanceof HttpError)) console.error(e)
      res = e instanceof HttpError ? json({ error: e.message, fields: e.fields }, e.status) : json({ error: 'Системийн алдаа гарлаа. Дахин оролдоно уу.' }, 500)
    }
    const h = new Headers(res.headers)
    h.set('x-content-type-options', 'nosniff'); h.set('x-frame-options', 'SAMEORIGIN'); h.set('referrer-policy', 'same-origin')
    return new Response(res.body, { status: res.status, headers: h })
  }
}
