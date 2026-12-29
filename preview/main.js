// Урьдчилан үзэх хувилбар: worker-ийг D1/R2 орлуулагчтайгаар хөтөч дотор ажиллуулна. Өгөгдөл санах ойд л байна.
import worker from '../worker/index.js'
import base from '../drizzle/0000_reserve_requests.sql'
import portal from '../drizzle/0001_customer_portal.sql'
import registrySql from '../drizzle/0002_registry_rewards.sql'
import approxSql from '../drizzle/0005_approx_price.sql'
import bankSql from '../drizzle/0009_bank_transfer.sql'
import mastersSql from '../drizzle/0008_masters.sql'
import receiptSql from '../drizzle/0007_receipt_org.sql'
import stockBonusSql from '../drizzle/0006_stock_bonus.sql'
import teamSql from '../drizzle/0004_building_team.sql'
import eventsSql from '../drizzle/0003_research_events.sql'
import seed from '../seed/demo.sql'

const SQL = await window.initSqlJs(), raw = new SQL.Database()
for (const s of [base, portal, registrySql, eventsSql, teamSql, approxSql, stockBonusSql, receiptSql, mastersSql, bankSql, seed]) raw.exec(s)
const statement = (sql, args = []) => ({
  bind: (...a) => statement(sql, a),
  exec() {
    const s = raw.prepare(sql), results = []
    try { s.bind(args.map(v => v === undefined ? null : v)); while (s.step()) results.push(s.getAsObject()) } finally { s.free() }
    return { results, meta: { changes: raw.getRowsModified() } }
  },
  async all() { return this.exec() }, async run() { return this.exec() }, async first() { return this.exec().results[0] ?? null }
})
const files = new Map()
const env = {
  DEMO_MODE: 'true', ADMIN_PHONES: '99000001',
  DB: {
    prepare: sql => statement(sql),
    async batch(list) { raw.exec('BEGIN'); try { const r = list.map(s => s.exec()); raw.exec('COMMIT'); return r } catch (e) { raw.exec('ROLLBACK'); throw e } }
  },
  BUCKET: { async put(k, v, o) { files.set(k, { body: v, httpMetadata: o.httpMetadata }) }, async get(k) { return files.get(k) || null } }
}

let cookie = ''
async function call(path, { method = 'GET', headers = {}, body } = {}, session) {
  const h = new Map(Object.entries({ ...headers, cookie: session ?? cookie })), bytes = body instanceof Blob ? await body.arrayBuffer() : null
  const r = await worker.fetch({ url: 'http://localhost' + path, method, headers: { get: k => h.get(k) ?? null }, json: async () => JSON.parse(body), arrayBuffer: async () => bytes }, env)
  const set = r.headers.get('set-cookie')?.split(';')[0]
  if (set !== undefined && session === undefined) cookie = set
  return { r, set }
}
const nativeFetch = window.fetch.bind(window)
window.fetch = async (path, init) => {
  if (typeof path !== 'string' || !path.startsWith('/api/')) return nativeFetch(path, init)
  const { r } = await call(path, init)
  return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') || '' } })
}

// ---- Жишээ хэрэглэгчид: бүх өгөгдлийг жинхэнэ API-аар үүсгэнэ
const as = async (session, method, path, body) => {
  const { r } = await call('/api' + path, { method, body: body instanceof Blob ? body : body && JSON.stringify(body) }, session)
  if (r.status >= 400) throw new Error(`${path}: ${r.body}`)
  return JSON.parse(r.body)
}
async function signIn(phone) {
  const { demo_code } = await as('', 'POST', '/otp', { phone })
  return (await call('/api/login', { method: 'POST', body: JSON.stringify({ phone, code: demo_code }) }, '')).set
}
const users = { admin: await signIn('99000001') }
await as(users.admin, 'POST', '/admin/staff', { phone: '99000002', name: 'Жишээ инженер', cert_level: 'professional' })
users.engineer = await signIn('99000002'); users.customer = await signIn('99112233')
const { customer: C, admin: A, engineer: G } = users
await as(C, 'PUT', '/profile', { ctype: 'organization', name: 'Жишээ хэрэглэгч', org: 'Жишээ СӨХ', regno: '1234567' })
const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 300 }), g = canvas.getContext('2d')
g.fillStyle = '#e5e8ec'; g.fillRect(0, 0, 400, 300); g.fillStyle = '#66707b'; g.font = 'bold 34px Arial'; g.textAlign = 'center'; g.fillText('Жишээ зураг', 200, 160)
const picture = await new Promise(ok => canvas.toBlob(ok, 'image/png')), photo = async s => (await as(s, 'POST', '/files?name=zurag.png', picture)).id
const f = await photo(C)
const lift = n => as(C, 'POST', '/lifts', { name: n, address: 'СБД, 8-р хороо, 12-р байр', brand: 'Monarch', model: 'NICE3000', rope_diameter: '10', rope_length: '80', cabinet_file: f, door_file: f, cabin_file: f })
const one = await lift('1-р орц, 1-р лифт'), two = await lift('2-р орц, 1-р лифт')
for (const l of [one, two]) await as(C, 'POST', `/lifts/${l.id}/submit`, {})
await as(A, 'POST', '/admin/lifts/' + one.id, { approve: 'yes' })
const pay = async (kind, ref_id) => as(C, 'POST', `/payments/${(await as(C, 'POST', '/payments', { kind, ref_id })).id}/demo`, {})
const buy = (id, qty) => as(C, 'POST', '/orders', { address: 'СБД, 8-р хороо, 12-р байр', items: [{ id, qty }], receipt_org: 'Жишээ СӨХ', receipt_regno: '1234567' })
const paid = await buy('demo-4', 2); await pay('order', paid.id); await as(A, 'POST', '/admin/orders/' + paid.id, { status: 'shipping', delivery_note: 'Өнөөдөр 18:00 цагаас өмнө хүргэнэ.' })
await buy('demo-3', 1)
await as(C, 'POST', '/stock', { part: 'Хаалганы мотор', description: 'Хуучин мотор дуу чимээтэй болсон', qty: 1, photos: [await photo(C)] })
const em = await as(C, 'POST', '/emergencies', { brand: 'Monarch', code: '', description: 'Лифт 5-р давхарт зогссон, хүнгүй', address: 'СБД, 8-р хороо, 12-р байр', lat: 47.9203, lng: 106.9171 })
await pay('emergency', em.id); await as(A, 'POST', '/admin/emergencies/' + em.id, { action: 'confirm' })
await as(A, 'POST', '/admin/emergencies/' + em.id, { action: 'assign', engineer_id: (await as(G, 'GET', '/me')).user.id })
raw.exec("UPDATE products SET approx=1 WHERE id IN ('demo-1','demo-5')")
for (const [name, phone, mode, years, brands, area, source] of [['Жишээ Бат-Эрдэнэ', '99110001', 'self', 14, 'Hyundai, Sigma', 'Баянзүрх', 'facebook'], ['Жишээ Ганбаа', '99110002', 'both', 8, 'Otis', 'Хан-Уул', 'friend'], ['Жишээ Төмөр', '99110003', 'self', 21, 'Sigma', 'Баянгол', 'shop'], ['Жишээ Дорж', '99112255', 'self', 11, 'Hyundai', 'Сүхбаатар дүүрэг', 'site']]) await as(null, 'POST', '/masters', { name, phone, mode, years, brands, area, source })
// Байрны баг
await as(C, 'PUT', '/service', { service_org: 'Жишээ Лифт Сервис ХХК', service_phone: '99000011' })
await as(C, 'POST', '/team', { name: 'Бат', phone: '99112244', rescue: '1' }); await as(C, 'POST', '/team', { name: 'Дорж', phone: '99112255' })
const fixer = await signIn('99110004'); await as(fixer, 'PUT', '/profile', { ctype: 'individual', name: 'Жишээ Сүхээ' })
for (let i = 1; i <= 6; i++) { const o = await as(fixer, 'POST', '/orders', { address: 'Жишээ хаяг', items: [{ id: i % 2 ? 'demo-4' : 'demo-2', qty: 1 }], receipt_regno: '800000' + i, receipt_org: `Жишээ СӨХ ${i}` }), p = await as(fixer, 'POST', '/payments', { kind: 'order', ref_id: o.id }); await as(fixer, 'POST', `/payments/${p.id}/demo`, {}) }
users.master = await signIn('99110003'); await as(A, 'POST', '/admin/masters/' + (await as(A, 'GET', '/admin/masters')).items.find(x => x.phone === '99110003').id, { status: 'offered' })
users.member = await signIn('99112244'); const mate = await signIn('99112255')
for (const [id, n] of [['demo-4', 2], ['demo-6', 1]]) { const mo = await as(mate, 'POST', '/orders', { address: 'Жишээ хаяг', items: [{ id, qty: n }] }).catch(() => null); if (mo?.id) { const mp = await as(mate, 'POST', '/payments', { kind: 'order', ref_id: mo.id }); await as(mate, 'POST', `/payments/${mp.id}/demo`, {}) } }
await as(users.member, 'POST', '/work/reports', { lift_id: one.id, description: '5-р давхарт зогссон, хаалга хаагдахгүй', code: 'E31', photos: [await photo(users.member)] })
const wish = await as(mate, 'POST', '/work/parts', { lift_id: one.id, part: 'Хаалганы ролик', qty: 2, photos: [await photo(mate)] })
await as(A, 'POST', '/admin/stock/' + wish.id, { action: 'quote', unit_price: 60000, note: 'Маргааш хүргэнэ.' })
// Гэрээт харилцагч: лифт, гэрээг админ баталсан
const K = users.contracted = await signIn('99223344'), k = await photo(K)
await as(K, 'PUT', '/profile', { ctype: 'organization', name: 'Гэрээт жишээ', org: 'Гэрээт СӨХ', regno: '7654321', email: 'jishee@example.com' })
const kl = await as(K, 'POST', '/lifts', { name: '1-р орц', address: 'ХУД, 3-р хороо, 5-р байр', brand: 'Hyundai', model: 'STVF', rope_diameter: '10', rope_length: '60', cabinet_file: k, door_file: k, cabin_file: k })
await as(K, 'POST', `/lifts/${kl.id}/submit`, {}); await as(A, 'POST', '/admin/lifts/' + kl.id, { approve: 'yes' })
await as(K, 'PUT', '/contract', { appoint_file: k, license_file: k, hoa_file: k, director_file: k }); await as(K, 'POST', '/contract/sign', { signed_file: k })
await as(A, 'POST', '/admin/contracts/' + (await as(K, 'GET', '/me')).user.id, { approve: 'yes' })
await as(C, 'POST', '/messages', { text: 'Хаалганы ролик хэр удаан хүргэгдэх вэ?' })
await as(C, 'POST', '/consults', { type: 'handover', description: 'Шинэ лифт хүлээж авахад юу шалгах вэ?' })
await as(A, 'PUT', '/admin/settings', { ...await as(A, 'GET', '/admin/settings'), reward_enabled: '1', bank_name: 'Жишээ банк', bank_account: '0000000000', bank_holder: 'Жишээ эзэмшигч', seller_name: 'LIFT PARTS MN (жишээ)', seller_regno: '0000000', contact_phone: __PHONE__ })
const sample = [['Баянгол', 'Hyundai', 2012], ['Баянгол', 'Sigma', 2008], ['Сүхбаатар дүүрэг', 'Otis', 2016], ['Хан-Уул', 'Hyundai', 2021], ['Хан-Уул', 'Mitsubishi', 2019], ['Баянзүрх', 'Fuji', 2010], ['Дархан-Уул', 'Hyundai', 2014]]
await as(A, 'POST', '/admin/survey', { rows: sample.map(([district, brand, made_year], i) => ({ district, brand, made_year, address: `Жишээ байр ${i + 1}`, label: 'L1', lift_type: i % 4 ? 'passenger' : 'freight', source: 'Жишээ өгөгдөл' })) })
for (const [n, type, value] of [[9, 'page', 'home'], [6, 'page', 'catalog'], [4, 'add', 'хаалганы ролик'], [3, 'page', 'cart'], [3, 'search', 'ролик'], [2, 'search_empty', 'гинж'], [1, 'search_empty', 'тосолгоо'], [2, 'diagnosis_empty', 'monarch e99']]) for (let i = 0; i < n; i++) await as('', 'POST', '/events', { sid: `00000000-0000-4000-8000-00000000000${i}`, type, value })
raw.exec('DELETE FROM rate_limits; DELETE FROM idempotency')

// ---- Хүрээний хязгаарлалт: зураг, байршил, хэвлэх
const say = t => { document.querySelectorAll('.toast').forEach(x => x.remove()); const d = Object.assign(document.createElement('div'), { className: 'toast', textContent: t }); document.body.append(d); setTimeout(() => d.remove(), 3500) }
const urls = new Map()
const blobUrl = id => { const x = files.get('portal/' + id); if (x && !urls.has(id)) urls.set(id, URL.createObjectURL(new Blob([x.body], { type: x.httpMetadata.contentType }))); return urls.get(id) || '' }
const fix = () => document.querySelectorAll('img[src^="/api/files/"]').forEach(i => { i.src = blobUrl(i.getAttribute('src').slice(11)) })
new MutationObserver(fix).observe(document.body, { childList: true, subtree: true })
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="/api/files/"]')
  if (e.target.closest('a[href^="sms:"]')) { e.preventDefault(); return say('Бодит сайтад мессеж бэлдэж нээнэ.') }
  if (e.target.closest('a[href^="tel:"]')) { e.preventDefault(); return say(`Бодит сайтад ${e.target.closest('a').getAttribute('href').slice(4)} руу залгана.`) }
  if (e.target.closest('a[href$="registry-csv"]')) { e.preventDefault(); return say('Урьдчилсан хувилбарт татахгүй. Бодит сайтад ажиллана.') }
  if (!a) return
  e.preventDefault(); const id = a.getAttribute('href').slice(11)
  if (!files.get('portal/' + id)?.httpMetadata.contentType.startsWith('image/')) return say('Энэ файлыг урьдчилсан хувилбарт нээхгүй.')
  const d = document.createElement('div'); d.className = 'modal show'; d.innerHTML = `<img alt="Хавсаргасан зураг" style="max-width:100%;max-height:90vh;border-radius:12px" src="${blobUrl(id)}">`; d.onclick = () => d.remove(); document.body.append(d)
}, true)
Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: ok => { ok({ coords: { latitude: 47.9185, longitude: 106.9176 } }); setTimeout(() => say('Жишээ байршил ашиглалаа.'), 50) } } })
window.print = () => say('Урьдчилсан хувилбарт хэвлэхгүй. Бодит сайтад ажиллана.')

// Туршилтын хуудас хамгаалалттай хүрээнд нээгддэг тул хөтчийн confirm цонх ажилладаггүй.
window.confirm = () => true
const bar = document.querySelector('#who')
bar.onclick = e => {
  const b = e.target.closest('button'); if (!b) return
  cookie = users[b.dataset.as] || ''
  bar.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b))
  history.replaceState(null, '', { guest: '#login', admin: '#overview', engineer: '#jobs' }[b.dataset.as] || '#home')
  document.querySelector('#reboot').click()
}
document.querySelector('#boot')?.remove()
cookie = users.customer // нэвтэрсэн жишээ харилцагчаар эхэлнэ
await import('./portal.js')
bar.hidden = false
