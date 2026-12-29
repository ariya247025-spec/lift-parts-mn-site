import { known, receiptOf } from './orgs.js'
import { cut, masterOf, percentOf } from './masters.js'
import { teamFile } from './team.js'
import { TYPES } from './registry.js'
import { closeInvoice } from './payments.js'
import { fail, mustChange, newId, normBrand, normCode, now, ownFiles, rateLimit, settings, validate } from './lib.js'

const all = async stmt => (await stmt.all()).results
const publicUser = u => ({ id: u.id, phone: u.phone, role: u.role, ctype: u.ctype, name: u.name, email: u.email, org: u.org, regno: u.regno })
const needProfile = u => { if (!u.name || !u.ctype) fail(409, 'Эхлээд “Миний мэдээлэл” хэсэгт нэр, харилцагчийн төрлөө бөглөнө үү.') }

export async function me({ env, user }) {
  if (!user) return { user: null }
  if (user.role !== 'customer') return { user: publicUser(user) }
  const row = await env.DB.prepare(`SELECT
    (SELECT COUNT(*) FROM lifts WHERE user_id=?1) lifts, (SELECT COUNT(*) FROM lifts WHERE user_id=?1 AND status='approved') approved,
    (SELECT COALESCE(SUM(amount),0) FROM bonuses WHERE user_id=?1) bonus,
    EXISTS (SELECT 1 FROM contracts WHERE user_id=?1 AND status='valid') contracted,
    (SELECT COUNT(*) FROM team WHERE phone=(SELECT phone FROM users WHERE id=?1)) works,
    (SELECT phone FROM team WHERE owner_id=?1 AND rescue=1 LIMIT 1) rescue,
    (SELECT COUNT(*) FROM orders WHERE user_id=?1 AND status IN ('awaiting_payment','preparing','shipping')) +
    (SELECT COUNT(*) FROM emergencies WHERE user_id=?1 AND status NOT IN ('closed','cancelled')) +
    (SELECT COUNT(*) FROM consults WHERE user_id=?1 AND status NOT IN ('done','cancelled')) +
    (SELECT COUNT(*) FROM stock_requests WHERE user_id=?1 AND status IN ('waiting_quote','quoted','reserved')) active`).bind(user.id).first()
  return { user: publicUser(user), stats: { ...row, master: await masterOf(env, user.phone) } }
}
export async function saveProfile({ env, user, body }) {
  const v = validate(body, {
    ctype: { required: true, oneOf: ['individual', 'professional', 'organization'] }, name: { required: true, max: 120 },
    email: { max: 160, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: 'Мэйл хаяг буруу байна.' },
    org: { max: 160, required: body.ctype === 'organization' },
    regno: { max: 20, required: body.ctype === 'organization', pattern: /^(\d{7}|\d{11,12}|[А-ЯЁӨҮа-яёөү]{2}\d{8})$/, message: 'Регистрийн дугаар буруу байна.' }
  })
  await env.DB.prepare('UPDATE users SET ctype=?,name=?,email=?,org=?,regno=? WHERE id=?').bind(v.ctype, v.name, v.email, v.org, v.regno, user.id).run()
  return { ok: true }
}

// ---- Файл
const sniff = b => {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  const s = String.fromCharCode(...b.slice(0, 12))
  if (s.startsWith('RIFF') && s.slice(8) === 'WEBP') return 'image/webp'
  if (s.startsWith('%PDF-')) return 'application/pdf'
  if (s.startsWith('PK\x03\x04')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  return null
}
const MAX_FILE = 10 * 1024 * 1024
export async function upload({ req, env, user, url }) {
  if (Number(req.headers.get('content-length') || 0) > MAX_FILE) fail(413, 'Файл 10MB-аас ихгүй байна.')
  await rateLimit(env, `upload:${user.id}`, 200, 36e5)
  const buf = await req.arrayBuffer()
  if (!buf.byteLength || buf.byteLength > MAX_FILE) fail(413, 'Файл 10MB-аас ихгүй байна.')
  const name = (url.searchParams.get('name') || 'file').slice(0, 120)
  const mime = sniff(new Uint8Array(buf, 0, Math.min(12, buf.byteLength))) || (/\.csv$/i.test(name) ? 'text/csv' : fail(415, 'JPG, PNG, WEBP, PDF, XLSX эсвэл CSV файл оруулна уу.'))
  const id = newId()
  await env.BUCKET.put(`portal/${id}`, buf, { httpMetadata: { contentType: mime } })
  await env.DB.prepare('INSERT INTO files (id,owner_id,mime,name,size,created_at) VALUES (?,?,?,?,?,?)').bind(id, user.id, mime, name, buf.byteLength, now()).run()
  return { id, mime, name }
}
export async function getFile({ env, user, params }) {
  const f = await env.DB.prepare('SELECT * FROM files WHERE id=?').bind(params[0]).first()
  const allowed = f && (f.is_public || (user && (user.role === 'admin' || f.owner_id === user.id || f.shared_with === user.id || (user.role === 'customer' && await teamFile(env, user, f.id)))))
  if (!allowed) fail(404, 'Файл олдсонгүй.')
  const obj = await env.BUCKET.get(`portal/${f.id}`)
  if (!obj) fail(404, 'Файл олдсонгүй.')
  const image = f.mime.startsWith('image/')
  return new Response(obj.body, { headers: {
    'content-type': f.mime, 'content-disposition': `${image ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, '')}`,
    'cache-control': f.is_public ? 'public, max-age=3600' : 'private, max-age=300', 'content-security-policy': "default-src 'none'; sandbox"
  } })
}

// ---- Лифт
const liftSpec = {
  name: { required: true, max: 120 }, address: { max: 240 }, brand: { max: 80 }, model: { max: 80 },
  rope_diameter: { type: 'number', min: 1, max: 50 }, rope_length: { type: 'number', min: 1, max: 5000 },
  cabinet_file: {}, door_file: {}, cabin_file: {}
}
const needed = Object.keys(liftSpec) // бонус авахад заавал
Object.assign(liftSpec, { lift_type: { oneOf: TYPES }, district: { max: 80 }, made_year: { type: 'int', min: 1950, max: 2100 }, floors: { type: 'int', min: 1, max: 200 }, capacity_kg: { type: 'int', min: 50, max: 20000 } })
const liftKeys = Object.keys(liftSpec)
const missing = l => needed.filter(k => l[k] === null || l[k] === '')
export const listLifts = async ({ env, user }) =>
  (await all(env.DB.prepare('SELECT * FROM lifts WHERE user_id=? ORDER BY created_at').bind(user.id))).map(l => ({ ...l, missing: missing(l) }))
export async function createLift({ env, user, body }) {
  const v = validate(body, liftSpec), id = newId()
  await ownFiles(env, user, [v.cabinet_file, v.door_file, v.cabin_file], true)
  await mustChange(env.DB.prepare(`INSERT INTO lifts (id,user_id,${liftKeys},created_at) SELECT ?,?,${liftKeys.map(() => '?')},? WHERE (SELECT COUNT(*) FROM lifts WHERE user_id=?)<10`)
    .bind(id, user.id, ...liftKeys.map(k => v[k]), now(), user.id), 'Нэг хэрэглэгч 10 хүртэл лифт бүртгэнэ.')
  return { id, missing: missing(v) }
}
export async function updateLift({ env, user, params, body }) {
  const v = validate(body, liftSpec)
  await ownFiles(env, user, [v.cabinet_file, v.door_file, v.cabin_file], true)
  // Зассан бүртгэл дахин шалгагдана.
  await mustChange(env.DB.prepare(`UPDATE lifts SET ${liftKeys.map(k => k + '=?')},status='draft',admin_note=NULL WHERE id=? AND user_id=?`).bind(...liftKeys.map(k => v[k]), params[0], user.id), 'Лифт олдсонгүй.')
  return { id: params[0], missing: missing(v) }
}
export async function submitLift({ env, user, params }) {
  needProfile(user)
  const l = await env.DB.prepare('SELECT * FROM lifts WHERE id=? AND user_id=?').bind(params[0], user.id).first() || fail(404, 'Лифт олдсонгүй.')
  if (missing(l).length) fail(422, 'Мэдээлэл дутуу байна. Бүх талбар, 3 зургийг оруулна уу.', Object.fromEntries(missing(l).map(k => [k, 'Дутуу байна.'])))
  await mustChange(env.DB.prepare("UPDATE lifts SET status='pending' WHERE id=? AND status IN ('draft','rejected')").bind(l.id), 'Энэ лифт аль хэдийн илгээгдсэн байна.')
  return { ok: true }
}

// ---- Каталог, захиалга
export async function products({ env, user }) {
  const list = await all(env.DB.prepare('SELECT id,name,description,brands,price,approx,photo_file,sprite FROM products WHERE active=1 ORDER BY created_at'))
  if (user?.role !== 'customer') return list
  const percent = await percentOf(env, user.phone)
  const lifts = await all(env.DB.prepare('SELECT brand,model FROM lifts WHERE user_id=?').bind(user.id))
  const bought = await all(env.DB.prepare("SELECT DISTINCT i.product_id id, p.brands FROM order_items i JOIN orders o ON o.id=i.order_id JOIN products p ON p.id=i.product_id WHERE o.user_id=? AND o.status IN ('preparing','shipping','delivered')").bind(user.id))
  const split = s => String(s || '').split(',').map(normBrand).filter(Boolean)
  const mine = lifts.map(l => normBrand(`${l.brand || ''} ${l.model || ''}`)), boughtIds = new Set(bought.map(b => b.id)), boughtBrands = new Set(bought.flatMap(b => split(b.brands)))
  return list.map(p => {
    const b = split(p.brands)
    const why = b.some(x => mine.some(m => m.includes(x))) ? 'Таны лифтэд тохирно' : boughtIds.has(p.id) ? 'Өмнө нь авсан' : b.some(x => boughtBrands.has(x)) ? 'Өмнөх худалдан авалтад тохирно' : null
    return { ...p, why, ...(percent && p.price ? { price: cut(p.price, percent), list_price: p.price } : {}) }
  }).sort((a, b) => !!b.why - !!a.why)
}
async function ownLift(env, user, id) {
  if (id && !await env.DB.prepare('SELECT 1 FROM lifts WHERE id=? AND user_id=?').bind(id, user.id).first()) fail(422, 'Лифт олдсонгүй.', { lift_id: 'Өөрийн лифтээс сонгоно уу.' })
}
export async function rewards({ env, user }) {
  const s = await settings(env), r = await env.DB.prepare(`SELECT (SELECT COALESCE(SUM(amount),0) FROM bonuses WHERE user_id=?1) balance,
    (SELECT COALESCE(SUM(total),0) FROM orders WHERE user_id=?1 AND status='delivered') spent`).bind(user.id).first()
  const history = await all(env.DB.prepare('SELECT reason,amount,created_at FROM bonuses WHERE user_id=? ORDER BY created_at DESC LIMIT 50').bind(user.id))
  return { ...r, enabled: s.reward_enabled === '1', percent: Number(s.reward_percent), threshold: Number(s.reward_threshold), max_use: Number(s.reward_max_use), history }
}
// Бонус зарцуулах нь урамшуулал олгох тохиргооноос хамаарахгүй: олгосон бонус үргэлж хүчинтэй.
const usable = (r, sum) => Math.max(0, Math.min(r.balance, Math.floor(sum * r.max_use / 100)))
export async function createOrder({ env, user, body }) {
  const { address, lift_id, use_bonus } = validate(body, { address: { required: true, max: 300 }, lift_id: {}, use_bonus: { oneOf: ['1', '0'] } })
  const [regno, org] = receiptOf(body)
  await ownLift(env, user, lift_id)
  const items = body.items
  if (!Array.isArray(items) || !items.length || items.length > 50 || items.some(i => typeof i?.id !== 'string' || !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 999)) fail(422, 'Сагс хоосон эсвэл буруу байна.')
  const ids = [...new Set(items.map(i => i.id))]
  if (ids.length !== items.length) fail(422, 'Сагсанд давхардсан бараа байна.')
  const found = await all(env.DB.prepare(`SELECT id,name,price FROM products WHERE active=1 AND approx=0 AND price IS NOT NULL AND id IN (${ids.map(() => '?')})`).bind(...ids))
  if (found.length !== ids.length) fail(409, 'Зарим бараа байхгүй эсвэл үнийн санал шаардлагатай болсон байна.')
  const percent = await percentOf(env, user.phone)
  const id = newId(), rows = found.map(p => ({ ...p, price: cut(p.price, percent), qty: items.find(i => i.id === p.id).qty })), sum = rows.reduce((s, r) => s + r.price * r.qty, 0)
  let discount = 0
  if (use_bonus === '1') discount = usable(await rewards({ env, user }), sum)
  // Бонусыг захиалгатай нэг гүйлгээнд хасна: үлдэгдэл хүрэхгүй бол захиалга ч үүсэхгүй.
  const spend = 'spend:' + id, done = await env.DB.batch([
    env.DB.prepare('INSERT INTO bonuses (id,user_id,reason,amount,created_at) SELECT ?1,?2,?3,-?4,?5 WHERE ?4>0 AND (SELECT COALESCE(SUM(amount),0) FROM bonuses WHERE user_id=?2)>=?4').bind(newId(), user.id, spend, discount, now()),
    env.DB.prepare('INSERT INTO orders (id,user_id,total,discount,lift_id,address,created_at,receipt_regno,receipt_org) SELECT ?1,?2,?3,?4,?5,?6,?7,?9,?10 WHERE ?4=0 OR EXISTS (SELECT 1 FROM bonuses WHERE user_id=?2 AND reason=?8)').bind(id, user.id, sum - discount, discount, lift_id, address, now(), spend, regno, org),
    ...rows.map(r => env.DB.prepare('INSERT INTO order_items (order_id,product_id,name,price,qty) SELECT ?1,?2,?3,?4,?5 WHERE EXISTS (SELECT 1 FROM orders WHERE id=?1)').bind(id, r.id, r.name, r.price, r.qty))
  ])
  if (!done[1].meta.changes) fail(409, 'Бонусын үлдэгдэл өөрчлөгдсөн байна. Дахин оролдоно уу.')
  return { id, total: sum - discount, discount }
}
// Цуцлахад ашигласан бонус нэг удаа буцна.
export const refundBonus = (env, orderId) => env.DB.prepare(`INSERT OR IGNORE INTO bonuses (id,user_id,reason,amount,created_at)
  SELECT ?1,user_id,'refund:'||id,discount,?2 FROM orders WHERE id=?3 AND status='cancelled' AND discount>0`).bind(newId(), now(), orderId)
export async function cancelOrder({ env, user, params }) {
  const o = await env.DB.prepare("SELECT id FROM orders WHERE id=? AND user_id=? AND status='awaiting_payment'").bind(params[0], user.id).first() || fail(409, 'Зөвхөн төлөөгүй захиалгыг цуцална.')
  await closeInvoice(env, 'order', o.id)
  const [r] = await env.DB.batch([env.DB.prepare("UPDATE orders SET status='cancelled' WHERE id=? AND status='awaiting_payment'").bind(o.id), refundBonus(env, o.id)])
  if (!r.meta.changes) fail(409, 'Захиалгын төлөв өөрчлөгдсөн байна.')
  return { ok: true }
}
export async function withItems(env, orders) {
  if (!orders.length) return orders
  const items = await all(env.DB.prepare('SELECT * FROM order_items WHERE order_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(orders.map(o => o.id))))
  return orders.map(o => ({ ...o, items: items.filter(i => i.order_id === o.id) }))
}
export const listOrders = async ({ env, user }) => withItems(env, await all(env.DB.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 100').bind(user.id)))

// ---- Нөөцийн хүсэлт
// Каталогийн барааны бодит үнийг зураггүй асууж болно.
export async function catalogName(env, id) {
  return id ? (await env.DB.prepare('SELECT name FROM products WHERE id=? AND active=1').bind(id).first() || fail(409, 'Бараа каталогоос хасагдсан байна.')).name : null
}
export async function createStock({ env, user, body }) {
  const v = validate(body, { part: { max: 120 }, description: { max: 1000 }, qty: { type: 'int', min: 1, max: 9999 }, photos: { required: !body.product_id, type: 'files', max: 5, message: 'Сэлбэгийнхээ зургийг оруулна уу.' }, lift_id: {}, product_id: {} })
  v.photos ||= []; v.part = await catalogName(env, v.product_id) || v.part
  await ownLift(env, user, v.lift_id)
  await ownFiles(env, user, v.photos, true)
  const id = newId(), [org] = await known(env, user)
  await env.DB.prepare('INSERT INTO stock_requests (id,user_id,part,description,qty,photos,lift_id,created_at,receipt_regno,receipt_org) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(id, user.id, v.part || 'Нэр тодорхойгүй сэлбэг', v.description || '', v.qty || 1, JSON.stringify(v.photos), v.lift_id, now(), org?.regno ?? null, org?.org ?? null).run()
  return { id }
}
export const listStock = async ({ env, user }) =>
  (await all(env.DB.prepare('SELECT * FROM stock_requests WHERE user_id=? ORDER BY created_at DESC LIMIT 100').bind(user.id))).map(r => ({ ...r, photos: JSON.parse(r.photos) }))

// Үнэ нь гарсан сэлбэгээс бонус хасах / буцаах. Төлбөр эхэлсэн бол нэхэмжлэлийг эхлээд хаана.
export async function stockBonus({ env, user, params, body }) {
  const { use } = validate(body, { use: { required: true, oneOf: ['1', '0'] } }), id = params[0], reason = 'spend:' + id
  const s = await env.DB.prepare("SELECT total,discount FROM stock_requests WHERE id=? AND user_id=? AND status='quoted'").bind(id, user.id).first() || fail(409, 'Энэ хүсэлтэд бонус ашиглах боломжгүй.')
  if (use === '1' ? s.discount : !s.discount) return { ok: true, discount: s.discount }
  const d = use === '1' ? usable(await rewards({ env, user }), s.total) : 0
  if (use === '1' && !d) fail(409, 'Ашиглах бонус алга.')
  await closeInvoice(env, 'stock', id)
  const free = "EXISTS (SELECT 1 FROM stock_requests WHERE id=?1 AND user_id=?2 AND status='quoted' AND total=?4) AND NOT EXISTS (SELECT 1 FROM payments WHERE kind='stock' AND ref_id=?1)"
  const done = await env.DB.batch(use === '1' ? [
    env.DB.prepare(`INSERT INTO bonuses (id,user_id,reason,amount,created_at) SELECT ?5,?2,?3,-?6,?7 WHERE (SELECT COALESCE(SUM(amount),0) FROM bonuses WHERE user_id=?2)>=?6 AND ${free}`).bind(id, user.id, reason, s.total, newId(), d, now()),
    env.DB.prepare("UPDATE stock_requests SET discount=?1,total=total-?1,deposit=CAST((total-?1+1)/2 AS INTEGER) WHERE id=?2 AND status='quoted' AND discount=0 AND EXISTS (SELECT 1 FROM bonuses WHERE user_id=?3 AND reason=?4)").bind(d, id, user.id, reason)
  ] : [
    env.DB.prepare(`DELETE FROM bonuses WHERE user_id=?2 AND reason=?3 AND ${free}`).bind(id, user.id, reason, s.total),
    env.DB.prepare("UPDATE stock_requests SET total=total+discount,deposit=CAST((total+discount+1)/2 AS INTEGER),discount=0 WHERE id=?1 AND status='quoted' AND discount>0 AND NOT EXISTS (SELECT 1 FROM bonuses WHERE user_id=?2 AND reason=?3)").bind(id, user.id, reason)
  ])
  if (!done[1].meta.changes) fail(409, 'Төлөв өөрчлөгдсөн байна. Хуудсаа шинэчилнэ үү.')
  return { ok: true, discount: d }
}

// ---- Алдааны код: зөвхөн админы баталгаажуулсан сангаас.
export async function diagnosis({ env, url }) {
  const brand = normBrand(url.searchParams.get('brand')).slice(0, 80), code = normCode(url.searchParams.get('code')).slice(0, 40)
  if (!brand || !code) fail(422, 'Брэнд, алдааны кодоо оруулна уу.', { ...(!brand && { brand: 'Брэнд оруулна уу.' }), ...(!code && { code: 'Код оруулна уу.' }) })
  return { results: await all(env.DB.prepare('SELECT brand,code,description,action,source FROM fault_codes WHERE code_norm=?1 AND (instr(brand_norm,?2)>0 OR instr(?2,brand_norm)>0) LIMIT 5').bind(code, brand)) }
}

// ---- Чат
export const messages = ({ env, user }) => all(env.DB.prepare('SELECT * FROM (SELECT id,from_staff,text,created_at FROM messages WHERE user_id=? ORDER BY id DESC LIMIT 200) ORDER BY id').bind(user.id))
export async function sendMessage({ env, user, body }) {
  const { text } = validate(body, { text: { required: true, max: 2000 } })
  await rateLimit(env, `chat:${user.id}`, 30, 36e5)
  await env.DB.prepare('INSERT INTO messages (user_id,author_id,from_staff,text,created_at) VALUES (?,?,0,?,?)').bind(user.id, user.id, text, now()).run()
  return { ok: true }
}

// ---- Яаралтай дуудлага. Хүчинтэй гэрээтэй бол урьдчилгаагүй (deposit=0), шууд админд очно. Бусад нь төлсний дараа.
export async function createEmergency({ env, user, body }) {
  const v = validate(body, {
    brand: { required: true, max: 80 }, code: { max: 40 }, description: { required: true, max: 2000 }, address: { required: true, max: 300 },
    lat: { required: true, type: 'number', min: 41, max: 53, message: 'Байршлаа оруулна уу (Монгол Улсын хүрээнд).' }, lng: { required: true, type: 'number', min: 87, max: 120, message: 'Байршлаа оруулна уу (Монгол Улсын хүрээнд).' }
  })
  await rateLimit(env, `emergency:${user.id}`, 10, 36e5)
  const contracted = await env.DB.prepare("SELECT 1 FROM contracts WHERE user_id=? AND status='valid'").bind(user.id).first()
  const id = newId(), deposit = contracted ? 0 : Number((await settings(env)).emergency_deposit), status = contracted ? 'new' : 'awaiting_payment'
  await env.DB.prepare('INSERT INTO emergencies (id,user_id,brand,code,description,address,lat,lng,deposit,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, user.id, v.brand, v.code, v.description, v.address, v.lat, v.lng, deposit, status, now()).run()
  return { id, status }
}
// Инженерийн байршил, хугацаа зөвхөн админд; харилцагчид админы бичсэн төлөв л очно.
export const listEmergencies = async ({ env, user }) =>
  (await all(env.DB.prepare(`SELECT e.id,e.brand,e.code,e.description,e.address,e.status,e.deposit,e.customer_note,e.report,e.report_files,e.final_total,e.final_paid,e.rating,e.created_at,u.name engineer
    FROM emergencies e LEFT JOIN users u ON u.id=e.engineer_id WHERE e.user_id=? ORDER BY e.created_at DESC LIMIT 100`).bind(user.id))).map(r => ({ ...r, report_files: JSON.parse(r.report_files || '[]') }))
export async function rateEmergency({ env, user, params, body }) {
  const v = validate(body, { rating: { required: true, type: 'int', min: 1, max: 5 }, comment: { max: 1000 } })
  await mustChange(env.DB.prepare("UPDATE emergencies SET rating=?,rating_comment=?,status='closed' WHERE id=? AND user_id=? AND status='reported'").bind(v.rating, v.comment, params[0], user.id))
  return { ok: true }
}

// ---- Төлбөртэй зөвлөгөө
export async function createConsult({ env, user, body }) {
  needProfile(user)
  const v = validate(body, { type: { required: true, oneOf: ['order', 'handover', 'technical'] }, description: { required: true, max: 3000 } }), id = newId()
  await env.DB.prepare('INSERT INTO consults (id,user_id,type,description,created_at) VALUES (?,?,?,?,?)').bind(id, user.id, v.type, v.description, now()).run()
  return { id }
}
export const listConsults = async ({ env, user }) => ({
  notice: (await settings(env)).consult_notice, rate: Number((await settings(env)).consult_rate),
  items: await all(env.DB.prepare('SELECT c.id,c.type,c.description,c.status,c.hours,c.rate,c.total,c.engineer_note,c.conclusion,c.created_at,u.name engineer FROM consults c LEFT JOIN users u ON u.id=c.engineer_id WHERE c.user_id=? ORDER BY c.created_at DESC LIMIT 100').bind(user.id))
})

// ---- Гэрээ
const DOCS = ['appoint_file', 'license_file', 'hoa_file', 'director_file']
export async function contractState(env, user) {
  const s = await settings(env)
  const c = await env.DB.prepare('SELECT * FROM contracts WHERE user_id=?').bind(user.id).first() || { status: 'collecting' }
  const lifts = await all(env.DB.prepare("SELECT name,address,brand,model FROM lifts WHERE user_id=? AND status='approved' ORDER BY created_at").bind(user.id))
  const need = [...s.contract_required_fields.split(',').map(x => x.trim()).filter(k => k && !user[k]), ...(lifts.length ? [] : ['lift']), ...DOCS.filter(k => !c[k])]
  return { s, c, lifts, need }
}
export async function getContract({ env, user }) {
  const { s, c, lifts, need } = await contractState(env, user)
  const values = { ...user, date: new Date(now() + 8 * 36e5).toISOString().slice(0, 10), lifts: lifts.map((l, i) => `${i + 1}. ${l.name}, ${l.address} — ${l.brand} ${l.model}`).join('\n') }
  return { ...c, missing: need, text: need.length ? null : s.contract_template.replace(/\{\{(name|phone|email|org|regno|date|lifts)\}\}/g, (_, k) => values[k] || '') }
}
export async function saveContract({ env, user, body }) {
  const v = validate(body, Object.fromEntries(DOCS.map(k => [k, {}])))
  await ownFiles(env, user, DOCS.map(k => v[k]))
  // Хүчин төгөлдөр болсон гэрээний материалыг солихгүй. Скан илгээсэн бол дахин оруулна.
  await mustChange(env.DB.prepare(`INSERT INTO contracts (user_id,${DOCS},updated_at) VALUES (?1,?2,?3,?4,?5,?6)
    ON CONFLICT(user_id) DO UPDATE SET ${DOCS.map(k => `${k}=COALESCE(excluded.${k},${k})`)},status='collecting',signed_file=NULL,updated_at=?6 WHERE status<>'valid'`).bind(user.id, ...DOCS.map(k => v[k]), now()), 'Хүчин төгөлдөр гэрээний материалыг өөрчлөх боломжгүй.')
  return { ok: true }
}
export async function signContract({ env, user, body }) {
  const v = validate(body, { signed_file: { required: true, message: 'Гарын үсэг, тамгатай сканаа оруулна уу.' } })
  await ownFiles(env, user, [v.signed_file])
  if ((await contractState(env, user)).need.length) fail(409, 'Гэрээний материал дутуу байна.')
  await mustChange(env.DB.prepare("UPDATE contracts SET signed_file=?,status='signed_uploaded',admin_note=NULL,updated_at=? WHERE user_id=? AND status IN ('collecting','rejected')").bind(v.signed_file, now(), user.id))
  return { ok: true }
}

// ---- Баримт
export async function createReceipt({ env, user, body }) {
  const v = validate(body, {
    regno: { required: true, pattern: /^(\d{7}|\d{11,12})$/, message: 'Байгууллагын регистр буруу байна (7 орон).' }, paid_on: { required: true, pattern: /^\d{4}-\d{2}-\d{2}$/ },
    amount: { required: true, type: 'int', min: 1, max: 1e10 }, txn: { required: true, max: 100 }, statement_file: {}
  })
  if (Number.isNaN(Date.parse(v.paid_on)) || v.paid_on > new Date(now() + 8 * 36e5).toISOString().slice(0, 10)) fail(422, 'Огноо буруу байна.', { paid_on: 'Ирээдүйн огноо байж болохгүй.' })
  await ownFiles(env, user, [v.statement_file])
  await mustChange(env.DB.prepare('INSERT INTO receipts (id,user_id,regno,paid_on,amount,txn,statement_file,created_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(user_id,txn) DO NOTHING')
    .bind(newId(), user.id, v.regno, v.paid_on, v.amount, v.txn, v.statement_file, now()), 'Энэ гүйлгээний дугаараар хүсэлт аль хэдийн үүссэн байна.')
  return { ok: true }
}
export const listReceipts = ({ env, user }) => all(env.DB.prepare('SELECT * FROM receipts WHERE user_id=? ORDER BY created_at DESC LIMIT 100').bind(user.id))
export { all }
