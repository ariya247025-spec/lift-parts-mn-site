// Бодит workerd + локал D1/R2 дээр бүх үндсэн урсгалыг шалгана (түр хавтас ашиглана).
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 8799, B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'lp-')), W = 'node_modules/wrangler/bin/wrangler.js'
let srv
before(async () => {
  const d1 = (...a) => execFileSync('node', [W, 'd1', ...a, '--local', '--persist-to', dir], { stdio: 'pipe' })
  d1('migrations', 'apply', 'DB'); d1('execute', 'DB', '--file', 'seed/demo.sql')
  srv = spawn('node', [W, 'dev', '--port', PORT, '--inspector-port', '9331', '--persist-to', dir, '--var', 'DEMO_MODE:true', '--var', 'ADMIN_PHONES:99000001', '--var', 'ADMIN_KEY:legacy-test'], { stdio: 'ignore' })
  for (let i = 0; i < 100; i++) { try { if ((await fetch(B + '/api/config')).ok) return } catch { /* асаж байна */ } await new Promise(r => setTimeout(r, 300)) }
  throw new Error('Сервер ассангүй')
}, { timeout: 60000 })
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }) })

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
function client(cookie = '') {
  const c = async (method, path, body, headers = {}) => {
    const r = await fetch(B + '/api' + path, { method, headers: { ...(cookie && { cookie }), ...headers }, body: body instanceof Buffer ? body : body && JSON.stringify(body) })
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
    return { status: r.status, data: await r.json().catch(() => null) }
  }
  c.ok = async (...a) => { const r = await c(...a); assert.equal(r.status, 200, `${a[0]} ${a[1]}: ${JSON.stringify(r.data)}`); return r.data }
  c.login = async phone => { const o = await c.ok('POST', '/otp', { phone }); await c.ok('POST', '/login', { phone, code: o.demo_code }); return c }
  c.file = async () => (await c.ok('POST', '/files?name=a.png', PNG)).id
  return c
}
const cust = client(), other = client(), admin = client(), eng = client()
const payFor = async (kind, ref_id) => { const p = await cust.ok('POST', '/payments', { kind, ref_id }); assert.equal((await cust.ok('POST', `/payments/${p.id}/demo`, {})).status, 'paid'); return p }

test('нэвтрэлт ба эрх', async () => {
  assert.equal((await client()('GET', '/lifts')).status, 401)
  await client().ok('POST', '/otp', { phone: '99112233' })
  const bad = client(); for (let i = 0; i < 5; i++) assert.equal((await bad('POST', '/login', { phone: '99112233', code: '000000' })).status, 401)
  await cust.login('+976 9911 2233'); await other.login('99445566'); await admin.login('99000001')
  for (const p of ['/admin/overview', '/admin/stock', '/admin/sales', '/admin/reserves', '/engineer/jobs']) assert.ok([401, 403].includes((await cust('GET', p)).status), p)
  assert.equal((await admin.ok('GET', '/me')).user.role, 'admin')
  assert.equal((await cust('PUT', '/profile', { ctype: 'individual', name: 'x' }, { origin: 'https://evil.example' })).status, 403)
  await admin.ok('POST', '/admin/staff', { phone: '99000002', name: 'Инженер', cert_level: 'professional' })
  assert.equal((await admin('POST', '/admin/staff', { phone: '99112233', name: 'x', cert_level: 'none' })).status, 409)
  await eng.login('99000002')
  assert.equal((await eng('GET', '/admin/overview')).status, 403)
})
test('профайл, лифт, бонус нэг удаа', async () => {
  assert.ok((await cust('PUT', '/profile', { ctype: 'organization', name: 'Бат' })).data.fields.regno)
  await cust.ok('PUT', '/profile', { ctype: 'organization', name: 'Бат', org: 'Тест СӨХ', regno: '1234567' })
  const f = await cust.file(), full = { name: 'L1', address: 'СБД', brand: 'Monarch', model: 'NICE3000', rope_diameter: '10', rope_length: '80', cabinet_file: f, door_file: f, cabin_file: f }
  assert.equal((await other('GET', '/files/' + f)).status, 404)
  assert.equal((await other('POST', '/lifts', full)).status, 422)
  const part = await cust.ok('POST', '/lifts', { name: 'L1' }); assert.equal(part.missing.length, 8)
  assert.equal((await cust('POST', `/lifts/${part.id}/submit`, {})).status, 422)
  await cust.ok('PUT', '/lifts/' + part.id, full); const two = await cust.ok('POST', '/lifts', { ...full, name: 'L2' })
  for (const id of [part.id, two.id]) { await cust.ok('POST', `/lifts/${id}/submit`, {}); await admin.ok('POST', '/admin/lifts/' + id, { approve: 'yes' }) }
  assert.equal((await cust.ok('GET', '/me')).stats.bonus, 50000)
  const many = await Promise.all(Array.from({ length: 10 }, (_, i) => cust('POST', '/lifts', { name: 'X' + i })))
  assert.equal(many.filter(r => r.status === 200).length, 8)
  assert.equal((await cust.ok('GET', '/lifts')).length, 10)
})
test('каталог, захиалга, давхардал', async () => {
  const p = await cust.ok('GET', '/products'); assert.equal(p[0].id, 'demo-2')
  const body = { address: 'СБД', items: [{ id: 'demo-4', qty: 2, price: 1 }] }, h = { 'idempotency-key': 'k1' }
  const a = await cust.ok('POST', '/orders', body, h), b = await cust.ok('POST', '/orders', body, h)
  assert.equal(a.id, b.id); assert.equal(a.total, 120000)
  assert.equal((await cust('POST', '/orders', { address: 'x', items: [{ id: 'demo-5', qty: 1 }] })).status, 409)
  assert.equal((await admin.ok('GET', '/admin/orders')).length, 0)
  assert.equal((await admin.ok('GET', '/admin/sales')).unpaid.length, 1)
  assert.equal((await other('POST', '/payments', { kind: 'order', ref_id: a.id })).status, 409)
  const [x, y] = await Promise.all([1, 2].map(() => cust.ok('POST', '/payments', { kind: 'order', ref_id: a.id }))); assert.equal(x.id, y.id)
  assert.equal((await other('POST', `/payments/${x.id}/demo`, {})).status, 404)
  await payFor('order', a.id)
  assert.equal((await cust('POST', '/payments', { kind: 'order', ref_id: a.id })).status, 409)
  await admin.ok('POST', '/admin/orders/' + a.id, { status: 'shipping', delivery_note: 'Өнөөдөр' })
  const o = (await cust.ok('GET', '/orders'))[0]; assert.equal(o.status, 'shipping'); assert.equal(o.items[0].qty, 2)
})
test('зөвхөн зургаар үнэ асуух, утсаар захиалга', async () => {
  const one = client(); await one.login('99556677')
  const s = await one.ok('POST', '/stock', { photos: [await one.file()] }); assert.equal((await one('POST', '/stock', {})).status, 422)
  await admin.ok('POST', '/admin/stock/' + s.id, { action: 'reject', note: 'x' })
  const o = { phone: '99334455', name: 'Утас', address: 'x', items: [{ id: 'demo-4', qty: 1 }] }
  assert.equal((await cust('POST', '/admin/orders', o)).status, 403); await admin.ok('POST', '/admin/orders', o)
  assert.equal((await admin('POST', '/admin/orders', { ...o, phone: '99000002' })).status, 409)
  const n = client(); await n.login('99334455'); const [x] = await n.ok('GET', '/orders'); assert.equal(x.status, 'awaiting_payment')
  await admin.ok('PUT', '/admin/settings', { ...await admin.ok('GET', '/admin/settings'), contact_phone: '7000-1111' }); assert.equal((await client().ok('GET', '/config')).phone, '7000-1111')
})
test('нөөц 50%', async () => {
  const s = await cust.ok('POST', '/stock', { part: 'Ролик', description: 'Fuji', qty: 3, photos: [await cust.file()] })
  assert.equal((await cust('POST', '/payments', { kind: 'stock', ref_id: s.id })).status, 409)
  assert.equal((await admin.ok('GET', '/admin/stock')).demand.find(d => d.part === 'Ролик').qty, 3)
  assert.equal((await other.ok('GET', '/stock')).length, 0)
  await admin.ok('POST', '/admin/stock/' + s.id, { action: 'quote', unit_price: 33333 })
  assert.equal((await payFor('stock', s.id)).amount, 50000)
  assert.equal((await cust.ok('GET', '/stock'))[0].status, 'reserved')
})
test('алдааны код', async () => {
  assert.deepEqual((await client().ok('GET', '/diagnosis?brand=Monarch&code=E99')).results, [])
  await admin.ok('POST', '/admin/faults', { brand: 'TestBrand', code: 'e 1', description: 'd', action: 'a', source: 'Туршилтын эх, х.1' })
  assert.equal((await client().ok('GET', '/diagnosis?brand=testbrand%20X&code=E1')).results.length, 1)
})
test('яаралтай дуудлага бүтэн урсгал', async () => {
  const e = await cust.ok('POST', '/emergencies', { brand: 'Fuji', description: 'Зогссон', address: 'СБД', lat: '47.91', lng: '106.91' })
  assert.equal((await admin.ok('GET', '/admin/emergencies')).length, 0)
  assert.equal((await payFor('emergency', e.id)).amount, 180000)
  const [row] = await admin.ok('GET', '/admin/emergencies'), id = row.id, engineer_id = (await admin.ok('GET', '/admin/staff')).find(x => x.role === 'engineer').id
  await admin.ok('POST', '/admin/emergencies/' + id, { action: 'confirm' }); await admin.ok('POST', '/admin/emergencies/' + id, { action: 'assign', engineer_id })
  await eng.ok('POST', '/engineer/emergencies/' + id, { action: 'location', lat: 47.9, lng: 106.9, eta_minutes: 15 })
  assert.equal((await admin.ok('GET', '/admin/emergencies'))[0].eta_minutes, 15)
  assert.equal((await cust.ok('GET', '/emergencies'))[0].eng_lat, undefined)
  await eng.ok('POST', '/engineer/emergencies/' + id, { action: 'arrive' })
  assert.equal((await cust('POST', `/emergencies/${id}/rate`, { rating: 5 })).status, 409)
  const f = await eng.file(); await eng.ok('POST', '/engineer/emergencies/' + id, { action: 'report', report: 'Зассан', files: [f] })
  assert.equal((await cust('GET', '/files/' + f)).status, 200); assert.equal((await other('GET', '/files/' + f)).status, 404)
  await admin.ok('POST', '/admin/emergencies/' + id, { action: 'final', final_total: 250000 })
  await cust.ok('POST', `/emergencies/${id}/rate`, { rating: '5' })
  assert.equal((await payFor('emergency_final', id)).amount, 70000)
  const done = (await cust.ok('GET', '/emergencies'))[0]; assert.equal(done.status, 'closed'); assert.equal(done.final_paid, 1)
})
test('зөвлөгөө, чат', async () => {
  await cust.ok('POST', '/messages', { text: 'Сайн уу' }); const [t] = await admin.ok('GET', '/admin/chats')
  await admin.ok('POST', '/admin/chats/' + t.user_id, { text: 'Сайн' }); assert.equal((await cust.ok('GET', '/messages')).length, 2); assert.equal((await other.ok('GET', '/messages')).length, 0)
  const c = await cust.ok('POST', '/consults', { type: 'handover', description: 'x' }), engineer_id = (await admin.ok('GET', '/admin/staff')).find(x => x.role === 'engineer').id
  const s = await admin.ok('GET', '/admin/settings')
  await admin.ok('PUT', '/admin/settings', { ...s, consult_min_level: 'consulting' }); assert.equal((await admin('POST', '/admin/consults/' + c.id, { engineer_id })).status, 422)
  await admin.ok('PUT', '/admin/settings', { ...s, consult_min_level: 'professional' }); await admin.ok('POST', '/admin/consults/' + c.id, { engineer_id })
  await eng.ok('POST', '/engineer/consults/' + c.id, { action: 'quote', hours: 1.5 })
  assert.equal((await eng('POST', '/engineer/consults/' + c.id, { action: 'finish', conclusion: 'x' })).status, 409)
  assert.equal((await payFor('consult', c.id)).amount, 187500)
  await eng.ok('POST', '/engineer/consults/' + c.id, { action: 'finish', conclusion: 'Дүгнэлт' })
})
test('гэрээ, баримт', async () => {
  const f = await cust.file(); assert.equal((await cust('POST', '/contract/sign', { signed_file: f })).status, 409)
  await cust.ok('PUT', '/contract', { appoint_file: f, license_file: f, hoa_file: f, director_file: f })
  assert.match((await cust.ok('GET', '/contract')).text, /Тест СӨХ/)
  await cust.ok('POST', '/contract/sign', { signed_file: f }); const [c] = await admin.ok('GET', '/admin/contracts')
  await admin.ok('POST', '/admin/contracts/' + c.user_id, { approve: 'yes' }); assert.equal((await cust.ok('GET', '/contract')).status, 'valid')
  assert.equal((await cust('PUT', '/contract', { appoint_file: f })).status, 409)
  // Гэрээт дуудлага урьдчилгаагүй, шууд админд; гэрээгүй болон дууссан нь төлбөртэй.
  const call = { brand: 'Fuji', description: 'Гэрээт', address: 'x', lat: 47.9, lng: 106.9, deposit: 0, status: 'new' }
  assert.equal((await cust.ok('GET', '/me')).stats.contracted, 1); assert.equal((await other.ok('GET', '/me')).stats.contracted, 0)
  const free = await cust.ok('POST', '/emergencies', call); assert.equal(free.status, 'new')
  const seen = (await admin.ok('GET', '/admin/emergencies')).find(x => x.id === free.id); assert.equal(seen.deposit, 0)
  assert.equal((await cust('POST', '/payments', { kind: 'emergency', ref_id: free.id })).status, 409)
  assert.equal((await other.ok('POST', '/emergencies', call)).status, 'awaiting_payment')
  assert.equal((await admin('POST', '/admin/contracts/' + c.user_id, { approve: 'end' })).status, 422)
  await admin.ok('POST', '/admin/contracts/' + c.user_id, { approve: 'end', note: 'Хугацаа дууссан' })
  assert.equal((await cust.ok('POST', '/emergencies', call)).status, 'awaiting_payment')
  assert.equal((await admin('POST', '/admin/lifts/x', { approve: 'end', note: 'x' })).status, 422)
  const r = { regno: '1234567', paid_on: '2026-01-05', amount: '120000', txn: 'T1' }
  await cust.ok('POST', '/receipts', r); assert.equal((await cust('POST', '/receipts', r)).status, 409)
  const [x] = await admin.ok('GET', '/admin/receipts'); assert.equal((await admin('POST', '/admin/receipts/' + x.id, { action: 'issue', ebarimt_no: '1'.repeat(33) })).status, 409)
  await admin.ok('POST', '/admin/receipts/' + x.id, { action: 'match' }); await admin.ok('POST', '/admin/receipts/' + x.id, { action: 'issue', ebarimt_no: '1'.repeat(33) })
})
test('урамшуулал: олгох, ашиглах, буцаах', async () => {
  const s = await admin.ok('GET', '/admin/settings'), shop = client(); await shop.login('99667788')
  const buy = (qty, extra) => shop('POST', '/orders', { address: 'x', items: [{ id: 'demo-4', qty }], ...extra })
  const deliver = async id => { const p = await shop.ok('POST', '/payments', { kind: 'order', ref_id: id }); await shop.ok('POST', `/payments/${p.id}/demo`, {}); await admin.ok('POST', '/admin/orders/' + id, { status: 'delivered' }) }
  const bal = async () => (await shop.ok('GET', '/rewards')).balance
  await deliver((await buy(20)).data.id); assert.equal(await bal(), 0) // унтраалттай
  await admin.ok('PUT', '/admin/settings', { ...s, reward_enabled: '1', reward_threshold: '1500000' })
  await deliver((await buy(1)).data.id); assert.equal(await bal(), 0) // босго хүрээгүй: 1,260,000
  await deliver((await buy(5)).data.id); assert.equal(await bal(), 30000) // 1,560,000 → 300,000-ийн 10%
  const both = await Promise.all([buy(10, { use_bonus: '1' }), buy(10, { use_bonus: '1' })])
  assert.equal(both.filter(r => r.data?.discount === 30000).length, 1); assert.equal(await bal(), 0)
  const used = both.find(r => r.data?.discount === 30000).data; assert.equal(used.total, 570000)
  assert.equal((await cust('POST', `/orders/${used.id}/cancel`, {})).status, 409)
  await shop.ok('POST', '/payments', { kind: 'order', ref_id: used.id })
  await shop.ok('POST', `/orders/${used.id}/cancel`, {}); assert.equal(await bal(), 30000)
  assert.equal((await shop('POST', `/orders/${used.id}/cancel`, {})).status, 409); assert.equal(await bal(), 30000)
  assert.equal((await buy(1, { use_bonus: '1' })).data.discount, 12000) // 60,000-ийн 20%
  await admin.ok('PUT', '/admin/settings', s)
})
test('лифтний сан', async () => {
  const row = { district: 'Баянгол', address: '1-р байр', label: 'L1', brand: 'Hyundai', lift_type: 'passenger', made_year: '2012', source: 'Туршилт' }
  assert.equal((await cust('POST', '/survey', row)).status, 403); assert.equal((await eng('GET', '/admin/registry')).status, 403)
  await eng.ok('POST', '/survey', row); assert.equal((await eng('POST', '/survey', row)).status, 409)
  const bad = await admin('POST', '/admin/survey', { rows: [{ ...row, label: 'L9' }, { ...row, lift_type: 'x' }] }); assert.equal(bad.status, 422); assert.match(bad.data.error, /2-р мөр/)
  assert.deepEqual(await admin.ok('POST', '/admin/survey', { rows: [row, { ...row, label: 'L2', brand: '=cmd' }] }), { added: 1, skipped: 1 })
  const r = await admin.ok('GET', '/admin/registry'); assert.equal(r.survey, 2); assert.equal(r.total, 12); assert.ok(r.brands.some(b => b.name === 'Hyundai')); assert.ok(r.parts.length)
  const login = await fetch(B + '/api/otp', { method: 'POST', body: '{"phone":"99000001"}' }).then(x => x.json())
  const ck = (await fetch(B + '/api/login', { method: 'POST', body: JSON.stringify({ phone: '99000001', code: login.demo_code }) })).headers.get('set-cookie').split(';')[0]
  const csv = await fetch(B + '/api/admin/registry-csv', { headers: { cookie: ck } }).then(x => x.text()); assert.match(csv, /"'=cmd"/); assert.doesNotMatch(csv, /9911/)
})
test('судалгаа нэргүй', async () => {
  const ev = (c, sid, type, value) => c('POST', '/events', { sid: `00000000-0000-4000-8000-00000000000${sid}`, type, value })
  for (const s of [1, 2]) { await ev(client(), s, 'page', 'catalog'); await ev(client(), s, 'search_empty', 'гинж 9911-2233') }
  await ev(client(), 1, 'search_empty', 'гинж 9911-2233'); await ev(cust, 3, 'add', 'ролик'); await ev(admin, 4, 'page', 'catalog')
  assert.equal((await ev(client(), 5, 'hack', 'x')).status, 422)
  assert.equal((await cust('GET', '/admin/research')).status, 403)
  const r = await admin.ok('GET', '/admin/research?days=30')
  assert.deepEqual(r.visits, { visits: 3, catalog: 2, carted: 1, cart: 0 }); assert.deepEqual(r.missing, [{ name: 'гинж …', count: 2 }])
  assert.equal(r.loyalty.repeat, 1); assert.equal(r.months.length, 1)
})
test('байрны баг, ялгаагүй', async () => {
  const [lift] = await cust.ok('GET', '/lifts'), att = client(), mech = client(), out = client()
  await cust.ok('PUT', '/service', { service_org: 'Сервис ХХК', service_phone: '99000055' })
  await cust.ok('POST', '/team', { name: 'Бат', phone: '99557711', rescue: '1' }); await cust.ok('POST', '/team', { name: 'Дорж', phone: '99557722' })
  assert.equal((await cust('POST', '/team', { name: 'x', phone: '99557711' })).status, 409); assert.equal((await cust('POST', '/team', { name: 'x', phone: '12' })).status, 422)
  await att.login('99557711'); await mech.login('99557722'); await out.login('99557733')
  assert.equal((await att.ok('GET', '/me')).stats.works, 1); assert.equal((await cust.ok('GET', '/me')).stats.rescue, '99557711')
  assert.equal((await out('POST', '/work/reports', { lift_id: lift.id, description: 'x' })).status, 403); assert.deepEqual(await out.ok('GET', '/work'), [])
  const pic = await att.file(), b = await att.ok('POST', '/work/reports', { lift_id: lift.id, description: 'Зогссон', photos: [pic] })
  assert.equal((await att('POST', '/work/reports', { lift_id: lift.id, description: 'x', photos: [await mech.file()] })).status, 422)
  for (const [who, code] of [[cust, 200], [mech, 200], [out, 404], [other, 404]]) assert.equal((await who('GET', '/files/' + pic)).status, code)
  assert.equal((await out('POST', `/work/reports/${b.id}/close`, { fix_note: 'x' })).status, 403); await mech.ok('POST', `/work/reports/${b.id}/close`, { fix_note: 'Ролик сольсон' })
  const p = await att.ok('POST', '/work/parts', { lift_id: lift.id, photos: [await att.file()] })
  const mine = (await cust.ok('GET', '/stock')).find(x => x.id === p.id); assert.match(mine.requested_by, /^Бат · 99557711$/)
  await admin.ok('POST', '/admin/stock/' + p.id, { action: 'quote', unit_price: 1000 })
  assert.equal((await out('POST', `/work/parts/${p.id}/fit`, { fit: 'yes' })).status, 403); assert.equal((await mech('POST', `/work/parts/${p.id}/fit`, { fit: 'no' })).status, 422)
  await mech.ok('POST', `/work/parts/${p.id}/fit`, { fit: 'yes' })
  const [w] = await mech.ok('GET', '/work'); assert.equal(w.breakdowns[0].status, 'done'); assert.equal(w.parts.find(x => x.id === p.id).fit, 'yes'); assert.equal(w.parts.find(x => x.id === p.id).total, 1000)
  assert.equal((await att.ok('GET', '/work'))[0].parts.find(x => x.id === p.id).total, 1000)
  assert.equal((await mech('POST', '/payments', { kind: 'stock', ref_id: p.id })).status, 409); await payFor('stock', p.id)
  const m = (await cust.ok('GET', '/team')).members.find(x => x.phone === '99557722'); assert.equal((await other('POST', `/team/${m.id}/remove`, {})).status, 409)
  assert.equal((await other('POST', `/team/${m.id}/rescue`, {})).status, 409); await cust.ok('POST', `/team/${m.id}/rescue`, {}); assert.deepEqual((await cust.ok('GET', '/team')).members.map(x => x.rescue), [1, 0])
  await cust.ok('POST', `/team/${m.id}/remove`, {}); assert.deepEqual(await mech.ok('GET', '/work'), []); assert.equal((await mech('GET', '/files/' + pic)).status, 404)
})
test('ойролцоо үнэ: шууд худалдахгүй, зураггүй бодит үнэ асууна', async () => {
  await admin.ok('POST', '/admin/products', { name: 'Ойролцоо бараа', price: '50000', approx: '1' })
  const p = (await cust.ok('GET', '/products')).find(x => x.name === 'Ойролцоо бараа'); assert.equal(p.approx, 1)
  assert.equal((await cust('POST', '/orders', { address: 'x', items: [{ id: p.id, qty: 1 }] })).status, 409)
  const s = await cust.ok('POST', '/stock', { product_id: p.id, part: 'өөр', photos: [] }); assert.equal((await cust.ok('GET', '/stock')).find(x => x.id === s.id).part, 'Ойролцоо бараа')
  assert.equal((await cust('POST', '/stock', { product_id: 'байхгүй' })).status, 409); assert.equal((await cust('POST', '/stock', { photos: [] })).status, 422)
})
test('бонусыг үнийн саналаас хасах, буцаах', async () => {
  const bal = async () => (await cust.ok('GET', '/rewards')).balance, start = await bal(); assert.equal((await cust.ok('GET', '/rewards')).enabled, false); assert.ok(start >= 40000)
  const s = await cust.ok('POST', '/stock', { photos: [await cust.file()] }), use = (c, u) => c('POST', `/stock/${s.id}/bonus`, { use: u }), row = async () => (await cust.ok('GET', '/stock')).find(x => x.id === s.id)
  assert.equal((await use(cust, '1')).status, 409)
  await admin.ok('POST', '/admin/stock/' + s.id, { action: 'quote', unit_price: 200001 })
  assert.equal((await use(other, '1')).status, 409)
  await cust.ok('POST', '/payments', { kind: 'stock', ref_id: s.id }) // хуучин нэхэмжлэл хаагдана
  const both = await Promise.all([use(cust, '1'), use(cust, '1')]); assert.ok(both.some(x => x.status === 200))
  let r = await row(); assert.deepEqual([r.discount, r.total, r.deposit], [40000, 160001, 80001]); assert.equal(await bal(), start - 40000)
  assert.equal((await use(cust, '0')).status, 200); r = await row(); assert.deepEqual([r.discount, r.total, r.deposit], [0, 200001, 100001]); assert.equal(await bal(), start)
  await use(cust, '1'); assert.equal((await payFor('stock', s.id)).amount, 80001)
  assert.equal((await use(cust, '0')).status, 409); assert.equal(await bal(), start - 40000)
})
test('урьдчилгаа үргэлж бүхэл төгрөг', async () => {
  const c = client(); await c.login('99776655')
  for (const [price, want] of [[100000, 50000], [100001, 50001]]) {
    const s = await c.ok('POST', '/stock', { photos: [await c.file()] }); await admin.ok('POST', '/admin/stock/' + s.id, { action: 'quote', unit_price: price })
    assert.equal((await c.ok('GET', '/stock')).find(x => x.id === s.id).deposit, want)
  }
})
test('баримтаар СӨХ-тэй холбох', async () => {
  const a = client(), b = client(); await a.login('99886611'); await b.login('99886622')
  const buy = (c, extra) => c('POST', '/orders', { address: 'x', items: [{ id: 'demo-4', qty: 1 }], ...extra }), A = { receipt_org: 'Нарны СӨХ', receipt_regno: '7001122' }
  assert.equal((await buy(a, { receipt_org: 'x' })).status, 422); assert.equal((await buy(a, { receipt_org: 'x', receipt_regno: '12' })).status, 422)
  const pay = async (c, kind, id) => { const p = await c.ok('POST', '/payments', { kind, ref_id: id }); await c.ok('POST', `/payments/${p.id}/demo`, {}) }
  const o = (await buy(a, A)).data; assert.deepEqual((await a.ok('GET', '/orgs')).linked, []) // төлөөгүй бол холбохгүй
  await pay(a, 'order', o.id); await pay(b, 'order', (await buy(b, A)).data.id)
  assert.equal((await a.ok('GET', '/orgs')).linked[0].regno, '7001122')
  const s = await a.ok('POST', '/stock', { photos: [await a.file()] }); let row = (await a.ok('GET', '/stock'))[0]; assert.equal(row.receipt_org, 'Нарны СӨХ') // сүүлд ашигласан
  assert.equal((await b('POST', `/stock/${s.id}/receipt`, A)).status, 409)
  await a.ok('POST', `/stock/${s.id}/receipt`, { receipt_org: 'Сарны СӨХ', receipt_regno: '7003344' })
  await admin.ok('POST', '/admin/stock/' + s.id, { action: 'quote', unit_price: 5000 }); await pay(a, 'stock', s.id)
  assert.equal((await a('POST', `/stock/${s.id}/receipt`, A)).status, 409)
  const slips = await a.ok('GET', '/ebarimts'); assert.deepEqual(slips.map(x => [x.regno, x.status, x.ddtd]).sort(), [['7001122', 'demo', null], ['7003344', 'demo', null]]) // демод бодит баримт зохиохгүй
  const { orgs: list, fixers } = await admin.ok('GET', '/admin/orgs'), sun = list.find(x => x.regno === '7001122'); assert.equal(sun.amount, 120000); assert.equal(sun.buyers.length, 2)
  assert.equal(list.find(x => x.regno === '7003344').buyers[0].phone, '99886611')
  assert.deepEqual(fixers, [])
  // 5 газар хүртэл энгийн, 6 дахь дээрээ хувиараа засварчин. РД-г нэргүй бичиж болно.
  const reg = async i => pay(a, 'order', (await buy(a, { receipt_regno: '700900' + i })).data.id); await Promise.all([1, 2, 3].map(reg)); assert.deepEqual((await admin.ok('GET', '/admin/orgs')).fixers, [])
  await reg(4); const six = (await admin.ok('GET', '/admin/orgs')).fixers; assert.deepEqual(six.map(x => [x.phone, x.orgs]), [['99886611', 6]]); assert.equal((await a('GET', '/admin/ebarimts')).status, 403)
  assert.equal((await a('GET', '/admin/orgs')).status, 403); assert.deepEqual(await b.ok('GET', '/work'), []); assert.equal((await b.ok('GET', '/orders')).length, 1)
})
test('мастер хайх: нээлттэй бүртгэл, залгах жагсаалт', async () => {
  const g = client(), who = { name: 'Засварчин', phone: '9977 1122', mode: 'self', years: 12, brands: 'Sigma', source: 'facebook' }
  assert.equal((await g('POST', '/masters', { name: 'x', phone: '12' })).status, 422)
  assert.deepEqual(await g.ok('POST', '/masters', who), await g.ok('POST', '/masters', { ...who, name: 'Өөр' })) // давхар бүртгэл ил гарахгүй, дарж бичихгүй
  await g.ok('POST', '/masters', { ...who, phone: '99771133', source: 'admin' })
  assert.equal((await g('GET', '/admin/masters')).status, 401); assert.equal((await cust('GET', '/admin/masters')).status, 403)
  let r = await admin.ok('GET', '/admin/masters'); const m = r.items.find(x => x.phone === '99771122')
  assert.deepEqual([m.name, m.source, m.status], ['Засварчин', 'facebook', 'new']); assert.equal(r.items.find(x => x.phone === '99771133').source, 'site')
  assert.ok(r.likely.some(x => x.phone === '99886611' && x.orgs === 6)); assert.ok(!r.likely.some(x => x.phone === '99886622'))
  const cand = r.likely.find(x => x.phone === '99886611'); assert.deepEqual([cand.strong, cand.org_list.length, cand.total, cand.id], [true, 6, 305000, undefined]); assert.ok(cand.parts.length >= 1); assert.equal((await admin.ok('GET', '/admin/overview')).masters_found, 1)
  await admin.ok('POST', '/admin/masters', { name: 'Б', phone: '99886611' }); assert.equal((await admin('POST', '/admin/masters', { name: 'Б', phone: '99886611' })).status, 409)
  await admin.ok('POST', '/admin/masters/' + m.id, { status: 'interested', note: 'Маргааш уулзана' }); assert.equal((await cust('POST', `/admin/masters/${m.id}/remove`, {})).status, 403)
  // РД-гүй ч олон удаа авдаг хүнийг олно; нэг РД дээр олон авдаг СӨХ-г олохгүй.
  const P = client(), H = client(); await P.login('99774411'); await H.login('99774422')
  const many = async (c, n, extra) => { for (let i = 0; i < n; i++) { const o = await c.ok('POST', '/orders', { address: 'x', items: [{ id: 'demo-4', qty: 1 }], ...extra }), p = await c.ok('POST', '/payments', { kind: 'order', ref_id: o.id }); await c.ok('POST', `/payments/${p.id}/demo`, {}) } }
  const seenOf = async ph => (await admin.ok('GET', '/admin/masters')).likely.find(x => x.phone === ph)
  await many(P, 5); assert.equal(await seenOf('99774411'), undefined); await many(P, 1); await many(H, 7, { receipt_regno: '7008899' })
  const pc = await seenOf('99774411'); assert.deepEqual([pc.own, pc.orgs, pc.strong], [6, 0, true]); assert.equal(await seenOf('99774422'), undefined)
  await admin.ok('POST', '/admin/masters', { name: 'П', phone: '99774411', decision: 'reject' }); assert.equal(await seenOf('99774411'), undefined)
  // Санал: зөвхөн тухайн хүнд харагдана, зөвшөөрөхөд туршилт эхэлнэ.
  const F = client(); await F.login('99886622'); await admin.ok('POST', '/admin/masters', { name: 'Ф', phone: '99886622', decision: 'offer' })
  assert.equal((await F.ok('GET', '/me')).stats.master.offer, true); assert.equal((await cust.ok('GET', '/me')).stats.master, null); assert.equal((await cust('POST', '/master/answer', { answer: 'yes' })).status, 409)
  await F.ok('POST', '/master/answer', { answer: 'yes' }); assert.equal((await F('POST', '/master/answer', { answer: 'no' })).status, 409); assert.equal((await admin.ok('GET', '/admin/masters')).items.find(x => x.phone === '99886622').status, 'trial')
  // Туршилт: зөвхөн эхэлснээс хойшхи борлуулалт тоологдоно, зөвхөн админд харагдана.
  const tm = r.items.find(x => x.phone === '99771133'), T = client(); await T.login('99771133')
  const buy = async () => { const o = await T.ok('POST', '/orders', { address: 'x', items: [{ id: 'demo-4', qty: 1 }] }), p = await T.ok('POST', '/payments', { kind: 'order', ref_id: o.id }); await T.ok('POST', `/payments/${p.id}/demo`, {}) }
  await buy(); await new Promise(z => setTimeout(z, 5)); await admin.ok('POST', '/admin/masters/' + tm.id, { status: 'trial' }); await buy(); await admin.ok('POST', '/admin/masters/' + tm.id, { status: 'trial', note: 'x' })
  const seen = await admin.ok('GET', '/admin/masters'); const sold = seen.items.find(x => x.id === tm.id); assert.deepEqual([sold.total, sold.month, sold.purchases, sold.sales, seen.target], [120000, 120000, 2, 60000, 2000000])
  assert.equal((await admin.ok('GET', '/admin/overview')).masters_reached, 0); const st = await admin.ok('GET', '/admin/settings'); await admin.ok('PUT', '/admin/settings', { ...st, master_target: '120000' }); assert.equal((await admin.ok('GET', '/admin/overview')).masters_reached, 2); 
  // Туршилтынхан зорилтод хүрэхэд, нэгдсэн нь шууд мастерын үнээр авна; бусдад хэвээр.
  const price = async c => (await c.ok('GET', '/products')).find(x => x.id === 'demo-4'), order = async c => (await c.ok('POST', '/orders', { address: 'x', items: [{ id: 'demo-4', qty: 1 }] })).total
  assert.deepEqual([(await price(T)).price, (await price(T)).list_price, await order(T)], [54000, 60000, 54000]); assert.deepEqual([(await price(cust)).price, await order(cust), (await price(g)).price], [60000, 60000, 60000])
  await admin.ok('PUT', '/admin/settings', st); assert.equal(await order(T), 60000); assert.equal((await T.ok('GET', '/me')).stats.master.active, false); assert.equal((await cust.ok('GET', '/me')).stats.master, null)
  await admin.ok('POST', '/admin/masters/' + tm.id, { status: 'joined' }); assert.equal(await order(T), 54000)
  const sr = await T.ok('POST', '/stock', { photos: [await T.file()] }); await admin.ok('POST', '/admin/stock/' + sr.id, { action: 'quote', unit_price: 100000 }); const q = (await T.ok('GET', '/stock'))[0]; assert.deepEqual([q.total, q.deposit, q.master_percent], [90000, 45000, 10])
  assert.equal((await T('GET', '/admin/masters')).status, 403)
  await admin.ok('POST', `/admin/masters/${m.id}/remove`, {}); r = await admin.ok('GET', '/admin/masters'); assert.ok(!r.items.some(x => x.id === m.id)); assert.ok(!r.likely.some(x => x.phone === '99886611'))
})
test('дансаар, нэхэмжлэлээр төлөх', async () => {
  const c = client(), x = client(); await c.login('99665511'); await x.login('99665522')
  const order = async () => (await c.ok('POST', '/orders', { address: 'x', items: [{ id: 'demo-4', qty: 1 }], receipt_regno: '7005566', receipt_org: 'Данс СӨХ' })).id, bank = id => c('POST', '/payments', { kind: 'order', ref_id: id, method: 'bank' }), one = await order()
  assert.equal((await bank(one)).status, 409); assert.equal((await c.ok('GET', '/config')).bank, false)
  const st = await admin.ok('GET', '/admin/settings'); await admin.ok('PUT', '/admin/settings', { ...st, bank_name: 'Банк', bank_account: '1234567890', bank_holder: 'Эзэн' })
  const p = (await bank(one)).data; assert.equal(p.provider, 'bank'); assert.equal((await bank(one)).data.id, p.id)
  const inv = await c.ok('GET', '/invoices/' + p.id); assert.deepEqual([inv.amount, inv.seller.account, inv.buyer.regno, inv.items.length], [60000, '1234567890', '7005566', 1]); assert.match(inv.code, /^LP[0-9A-F]{8}$/)
  assert.equal((await x('GET', '/invoices/' + p.id)).status, 404); assert.equal((await x('POST', `/payments/${p.id}/transferred`, {})).status, 409); assert.equal((await c('POST', `/payments/${p.id}/demo`, {})).status, 404)
  // Харилцагч "шилжүүлсэн" гэсэн ч админ баталгаажуултал төлөгдөхгүй, цуцлагдахгүй.
  await c.ok('POST', `/payments/${p.id}/transferred`, {}); const state = async id => (await c.ok('GET', '/orders')).find(o => o.id === id).status
  assert.equal(await state(one), 'awaiting_payment'); assert.equal((await c('POST', `/orders/${one}/cancel`, {})).status, 409); assert.equal((await c.ok('POST', '/payments', { kind: 'order', ref_id: one })).provider, 'bank')
  assert.equal((await c('POST', '/admin/bank', { kind: 'order', ref_id: one, action: 'paid' })).status, 403); assert.equal((await admin.ok('GET', '/admin/overview')).bank, 1)
  const both = await Promise.all([1, 2].map(() => admin('POST', '/admin/bank', { kind: 'order', ref_id: one, action: 'paid' }))); assert.ok(both.some(r => r.status === 200))
  assert.equal(await state(one), 'preparing'); assert.equal((await c.ok('GET', '/ebarimts')).filter(b => b.ref_id === one && b.status === 'waiting').length, 1); assert.equal((await admin('POST', '/admin/bank', { kind: 'order', ref_id: one, action: 'paid' })).status, 409)
  // "Ороогүй" бол дахин цуцлах боломжтой; нэхэмжлэхгүй захиалгыг ч админ төлсөн гэж бүртгэнэ.
  const two = await order(), q = (await bank(two)).data; await c.ok('POST', `/payments/${q.id}/transferred`, {}); await admin.ok('POST', '/admin/bank', { kind: 'order', ref_id: two, action: 'missing' }); await c.ok('POST', `/orders/${two}/cancel`, {}); assert.deepEqual(await c.ok('GET', '/payments'), [])
  const three = await order(); await admin.ok('POST', '/admin/bank', { kind: 'order', ref_id: three, action: 'paid' }); assert.equal(await state(three), 'preparing')
  await admin.ok('PUT', '/admin/settings', st)
})
test('хуучин API хэвээр', async () => {
  const photo = 'data:image/png;base64,' + PNG.toString('base64'), g = client()
  const r = await g('POST', '/reserves', { customer: 'Хуучин', phone: '99', lift: 'L', part: 'Ролик', qty: 1, photos: [photo, photo, photo] })
  assert.equal(r.status, 201); assert.equal((await g('GET', '/admin/reserves')).status, 401)
  const [x] = await g.ok('GET', '/admin/reserves', undefined, { 'x-admin-key': 'legacy-test' }); assert.equal(x.images.length, 3)
  await g.ok('PATCH', '/admin/reserves/' + x.id, { status: 'Захиалахаар', stock: 2 }, { 'x-admin-key': 'legacy-test' })
  assert.equal((await admin.ok('GET', '/admin/reserves'))[0].stock, 2)
})
