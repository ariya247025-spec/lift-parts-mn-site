// Демо УНТРААЛТТАЙ горим: SMS/QPay-г локал орлуулагч серверээр шалгана. Бодит QPay руу хандахгүй.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 8798, B = `http://localhost:${PORT}/api`, dir = mkdtempSync(join(tmpdir(), 'lp-')), W = 'node_modules/wrangler/bin/wrangler.js'
let srv, sms, paid = 0, invoices = 0, removed = 0
const mock = createServer((q, r) => {
  let b = ''; q.on('data', x => { b += x }); q.on('end', () => {
    const out = q.url === '/sms' ? (sms = JSON.parse(b), {}) : q.url === '/v2/auth/token' ? { access_token: 't' }
      : q.url === '/v2/invoice' ? (invoices++, { invoice_id: 'inv', qr_image: 'AAAA', urls: [{ name: 'Bank', link: 'bank://x' }] }) : q.method === 'DELETE' ? (removed++, {}) : { paid_amount: paid }
    r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(out))
  })
})
before(async () => {
  await new Promise(ok => mock.listen(8797, ok))
  for (const a of [['migrations', 'apply', 'DB'], ['execute', 'DB', '--file', 'seed/demo.sql']]) execFileSync('node', [W, 'd1', ...a, '--local', '--persist-to', dir], { stdio: 'pipe' })
  const vars = { DEMO_MODE: 'false', OTP_SECRET: 'test', SMS_API_URL: 'http://localhost:8797/sms', SMS_API_KEY: 'x', QPAY_BASE_URL: 'http://localhost:8797', QPAY_USERNAME: 'u', QPAY_PASSWORD: 'p', QPAY_INVOICE_CODE: 'c', PUBLIC_URL: 'http://localhost:8798' }
  srv = spawn('node', [W, 'dev', '--port', PORT, '--inspector-port', '9332', '--persist-to', dir, ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { stdio: process.env.DEBUG ? 'inherit' : 'ignore' })
  for (let i = 0; i < 100; i++) { try { if ((await fetch(B + '/config')).ok) return } catch { /* асаж байна */ } await new Promise(r => setTimeout(r, 300)) }
  throw new Error('Сервер ассангүй')
}, { timeout: 60000 })
after(() => { srv?.kill(); mock.close(); rmSync(dir, { recursive: true, force: true }) })

test('SMS код ил гарахгүй; QPay-г серверээс баталгаажуулна', async () => {
  let cookie = ''
  const c = async (m, p, b) => { const r = await fetch(B + p, { method: m, headers: { cookie }, body: b && JSON.stringify(b) }); if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]; return { status: r.status, data: await r.json().catch(() => null) } }
  const otp = await c('POST', '/otp', { phone: '99112233' })
  assert.deepEqual(otp.data, { sent: true }); assert.equal(sms.to, '99112233')
  assert.equal((await c('POST', '/otp', { phone: '99112233' })).status, 429)
  assert.equal((await c('POST', '/login', { phone: '99112233', code: sms.text.match(/\d{6}/)[0] })).status, 200)
  await c('PUT', '/profile', { ctype: 'individual', name: 'Бат' })
  const o = (await c('POST', '/orders', { address: 'x', items: [{ id: 'demo-4', qty: 1 }] })).data
  const p = (await c('POST', '/payments', { kind: 'order', ref_id: o.id })).data
  assert.equal(p.provider, 'qpay'); await c('POST', '/payments', { kind: 'order', ref_id: o.id }); assert.equal(invoices, 1)
  assert.equal((await c('POST', `/payments/${p.id}/demo`, {})).status, 403)
  // Хуурамч callback, дутуу төлбөр захиалгыг баталгаажуулахгүй.
  await fetch(`${B}/qpay/callback?payment=${p.id}`); paid = 100; await fetch(`${B}/qpay/callback?payment=${p.id}`)
  assert.equal((await c('GET', '/orders')).data[0].status, 'awaiting_payment')
  paid = 60000; await fetch(`${B}/qpay/callback?payment=${p.id}`); await fetch(`${B}/qpay/callback?payment=${p.id}`)
  assert.equal((await c('GET', '/orders')).data[0].status, 'preparing')
  // Цуцлахад нэхэмжлэл хаагдана; төлөгдсөн бол цуцлахгүй.
  const again = async () => { const x = (await c('POST', '/orders', { address: 'x', items: [{ id: 'demo-4', qty: 1 }] })).data; await c('POST', '/payments', { kind: 'order', ref_id: x.id }); return x.id }
  paid = 0; assert.equal((await c('POST', `/orders/${await again()}/cancel`, {})).status, 200); assert.equal(removed, 1)
  const last = await again(); paid = 60000; assert.equal((await c('POST', `/orders/${last}/cancel`, {})).status, 409)
})
