import { cut, percentOf, REACHED, TO_STUDY } from './masters.js'
import { audit, fail, mustChange, newId, normBrand, normCode, normPhone, now, ownFiles, settings, validate } from './lib.js'
import { all, contractState, createOrder, refundBonus, withItems } from './customer.js'

const cust = 'u.name customer,u.phone,u.org'
export async function overview({ env }) {
  return env.DB.prepare(`SELECT (SELECT COUNT(*) FROM lifts WHERE status='pending') lifts,
    (SELECT COUNT(*) FROM emergencies WHERE status IN ('new','confirmed','assigned','enroute','working') OR (status IN ('reported','closed') AND final_total IS NULL)) emergencies,
    (SELECT COUNT(*) FROM orders WHERE status IN ('preparing','shipping')) orders,
    (SELECT COUNT(*) FROM stock_requests WHERE status IN ('waiting_quote','reserved')) stock,
    (SELECT COUNT(*) FROM consults WHERE status='new') consults,
    (SELECT COUNT(*) FROM messages m WHERE from_staff=0 AND id=(SELECT MAX(id) FROM messages WHERE user_id=m.user_id)) chats,
    (SELECT COUNT(*) FROM contracts WHERE status='signed_uploaded') contracts,
    (SELECT COUNT(*) FROM receipts WHERE status IN ('submitted','matched'))+(SELECT COUNT(*) FROM ebarimts WHERE status NOT IN ('issued','demo')) receipts,
    (SELECT COUNT(*) FROM masters WHERE status='new') masters, ${REACHED} masters_reached, ${TO_STUDY} masters_found,
    (SELECT COUNT(*) FROM payments WHERE provider='bank' AND status='pending' AND transfer_at IS NOT NULL) bank`).first()
}
export const adminLifts = ({ env }) => all(env.DB.prepare(`SELECT l.*,${cust} FROM lifts l JOIN users u ON u.id=l.user_id WHERE l.status IN ('pending','approved') ORDER BY l.status='approved', l.created_at DESC LIMIT 200`))
export async function reviewLift({ env, user, params, body }) {
  const v = validate(body, { approve: { required: true, oneOf: ['yes', 'no'] }, note: { max: 500, required: body.approve === 'no', message: 'Буцаах шалтгаанаа бичнэ үү.' } })
  if (v.approve === 'no') {
    await mustChange(env.DB.prepare("UPDATE lifts SET status='rejected',admin_note=? WHERE id=? AND status='pending'").bind(v.note, params[0]))
  } else {
    const amount = Number((await settings(env)).lift_bonus)
    // Бонус: UNIQUE(user_id, reason) тул нэг хэрэглэгчид нэг л удаа.
    const [r] = await env.DB.batch([
      env.DB.prepare("UPDATE lifts SET status='approved',admin_note=? WHERE id=? AND status='pending'").bind(v.note, params[0]),
      env.DB.prepare("INSERT OR IGNORE INTO bonuses (id,user_id,lift_id,reason,amount,created_at) SELECT ?,user_id,id,'first_lift',?,? FROM lifts WHERE id=? AND status='approved'").bind(newId(), amount, now(), params[0])
    ])
    if (!r.meta.changes) fail(409, 'Төлөв өөрчлөгдсөн байна. Хуудсаа шинэчилнэ үү.')
  }
  await audit(env, user, 'lift_' + v.approve, params[0]).run()
  return { ok: true }
}

export const adminProducts = ({ env }) => all(env.DB.prepare('SELECT * FROM products ORDER BY active DESC, created_at'))
export async function saveProduct({ env, user, body }) {
  const v = validate(body, { id: {}, name: { required: true, max: 120 }, description: { max: 1000 }, brands: { max: 300 }, price: { type: 'int', min: 1, max: 1e9 }, photo_file: {}, active: { oneOf: ['1', '0'] }, approx: { oneOf: ['1', '0'] } })
  await ownFiles(env, user, [v.photo_file], true)
  const args = [v.name, v.description || '', v.brands || '', v.price, Number(v.active ?? 1), Number(v.approx ?? 0)]
  if (v.id) await mustChange(env.DB.prepare('UPDATE products SET name=?,description=?,brands=?,price=?,active=?,approx=?,photo_file=COALESCE(?,photo_file) WHERE id=?').bind(...args, v.photo_file, v.id), 'Бараа олдсонгүй.')
  else await env.DB.prepare('INSERT INTO products (name,description,brands,price,active,approx,photo_file,id,created_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(...args, v.photo_file, newId(), now()).run()
  if (v.photo_file) await env.DB.prepare('UPDATE files SET is_public=1 WHERE id=? AND owner_id=?').bind(v.photo_file, user.id).run()
  return { ok: true }
}
export const adminOrders = async ({ env }) => withItems(env, await all(env.DB.prepare(`SELECT o.*,${cust} FROM orders o JOIN users u ON u.id=o.user_id WHERE o.status<>'awaiting_payment' ORDER BY o.created_at DESC LIMIT 200`)))
// Утсаар авсан захиалга: харилцагчийн дугаар дээр үүснэ. Тэр дугаараар нэвтэрч өөрөө төлнө.
export async function phoneOrder({ env, user, body }) {
  const v = validate(body, { phone: { required: true }, name: { max: 120 }, address: { required: true, max: 300 } })
  const phone = normPhone(v.phone) || fail(422, 'Утасны дугаар буруу байна.', { phone: '8 оронтой дугаар оруулна уу.' })
  await env.DB.prepare('INSERT INTO users (id,phone,name,created_at) VALUES (?,?,?,?) ON CONFLICT(phone) DO UPDATE SET name=COALESCE(name,excluded.name)').bind(newId(), phone, v.name, now()).run()
  const target = await env.DB.prepare("SELECT * FROM users WHERE phone=? AND role='customer'").bind(phone).first() || fail(409, 'Энэ дугаар ажилтнаар бүртгэлтэй байна.')
  const order = await createOrder({ env, user: target, body: { address: v.address, items: body.items, receipt_org: body.receipt_org, receipt_regno: body.receipt_regno } })
  await audit(env, user, 'phone_order', order.id).run()
  return order
}
export async function updateOrder({ env, user, params, body }) {
  const v = validate(body, { status: { required: true, oneOf: ['preparing', 'shipping', 'delivered', 'cancelled'] }, delivery_note: { max: 500 } })
  const s = await settings(env), percent = Number(s.reward_percent), stmts = [env.DB.prepare("UPDATE orders SET status=?,delivery_note=? WHERE id=? AND status IN ('preparing','shipping')").bind(v.status, v.delivery_note, params[0])]
  // Урамшуулал хүргэгдсэн үед л, захиалга бүрт нэг удаа (UNIQUE user_id+reason).
  if (v.status === 'delivered' && s.reward_enabled === '1') stmts.push(env.DB.prepare(`INSERT OR IGNORE INTO bonuses (id,user_id,reason,amount,created_at)
    SELECT ?1,user_id,'order:'||id,CAST(total*?2/100 AS INTEGER),?3 FROM orders o WHERE id=?4 AND status='delivered' AND total*?2/100>=1 AND (SELECT SUM(total) FROM orders WHERE user_id=o.user_id AND status='delivered')>=?5`).bind(newId(), percent, now(), params[0], Number(s.reward_threshold)))
  if (v.status === 'cancelled') stmts.push(refundBonus(env, params[0]))
  const [r] = await env.DB.batch(stmts)
  if (!r.meta.changes) fail(409, 'Төлөв өөрчлөгдсөн байна. Хуудсаа шинэчилнэ үү.')
  await audit(env, user, 'order_' + v.status, params[0]).run()
  return { ok: true }
}

export async function adminStock({ env }) {
  const items = (await all(env.DB.prepare(`SELECT s.*,${cust} FROM stock_requests s JOIN users u ON u.id=s.user_id ORDER BY s.created_at DESC LIMIT 200`))).map(r => ({ ...r, photos: JSON.parse(r.photos) }))
  const demand = await all(env.DB.prepare("SELECT part,COUNT(*) requests,SUM(qty) qty,SUM(COALESCE(total,0)) total FROM stock_requests WHERE status IN ('waiting_quote','quoted') GROUP BY part ORDER BY qty DESC LIMIT 50"))
  return { items, demand }
}
export async function quoteStock({ env, user, params, body }) {
  const v = validate(body, { action: { required: true, oneOf: ['quote', 'reject', 'issue'] }, unit_price: { type: 'int', min: 1, max: 1e9, required: body.action === 'quote' }, part: { max: 120 }, note: { max: 500, required: body.action === 'reject' } })
  // Админ ердийн үнээ бичнэ; мастер бол хувийг нь сервер өөрөө хасна.
  const owner = v.action === 'quote' ? await env.DB.prepare('SELECT u.phone FROM stock_requests s JOIN users u ON u.id=s.user_id WHERE s.id=?').bind(params[0]).first() : null, percent = owner ? await percentOf(env, owner.phone) : 0
  if (v.action === 'quote') await mustChange(env.DB.prepare("UPDATE stock_requests SET master_percent=?5,part=COALESCE(?4,part),unit_price=?1,total=?1*qty,deposit=CAST((?1*qty+1)/2 AS INTEGER),admin_note=?2,status='quoted' WHERE id=?3 AND status='waiting_quote'").bind(cut(v.unit_price, percent), v.note, params[0], v.part, percent))
  if (v.action === 'reject') await mustChange(env.DB.prepare("UPDATE stock_requests SET status='rejected',admin_note=? WHERE id=? AND status='waiting_quote'").bind(v.note, params[0]))
  if (v.action === 'issue') await mustChange(env.DB.prepare("UPDATE stock_requests SET status='issued' WHERE id=? AND status='reserved'").bind(params[0]))
  await audit(env, user, 'stock_' + v.action, params[0]).run()
  return { ok: true }
}

export const adminFaults = ({ env }) => all(env.DB.prepare('SELECT id,brand,code,description,action,source FROM fault_codes ORDER BY brand,code LIMIT 1000'))
export async function saveFault({ env, body }) {
  const v = validate(body, { brand: { required: true, max: 80 }, code: { required: true, max: 40 }, description: { required: true, max: 2000 }, action: { required: true, max: 4000 }, source: { required: true, max: 300, message: 'Гарын авлагын нэр, хуудсыг заавал бичнэ.' } })
  await env.DB.prepare(`INSERT INTO fault_codes (id,brand,brand_norm,code,code_norm,description,action,source,created_at) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(brand_norm,code_norm) DO UPDATE SET description=excluded.description,action=excluded.action,source=excluded.source`)
    .bind(newId(), v.brand, normBrand(v.brand), v.code, normCode(v.code), v.description, v.action, v.source, now()).run()
  return { ok: true }
}

// ---- Яаралтай дуудлага. Төлөгдөөгүй нь админд харагдахгүй.
const parseEm = r => ({ ...r, report_files: JSON.parse(r.report_files || '[]') })
export const adminEmergencies = async ({ env }) => (await all(env.DB.prepare(`SELECT e.*,${cust},g.name engineer FROM emergencies e JOIN users u ON u.id=e.user_id LEFT JOIN users g ON g.id=e.engineer_id WHERE e.status<>'awaiting_payment' ORDER BY e.status IN ('closed','cancelled'), e.created_at DESC LIMIT 200`))).map(parseEm)
export async function updateEmergency({ env, user, params, body }) {
  const v = validate(body, { action: { required: true, oneOf: ['confirm', 'assign', 'note', 'final', 'cancel'] }, engineer_id: { required: body.action === 'assign' }, note: { max: 500, required: ['note', 'cancel'].includes(body.action) }, final_total: { type: 'int', min: 0, max: 1e9, required: body.action === 'final' } })
  const id = params[0], q = (sql, ...a) => mustChange(env.DB.prepare(sql).bind(...a))
  if (v.action === 'confirm') await q("UPDATE emergencies SET status='confirmed',customer_note=COALESCE(?,customer_note) WHERE id=? AND status='new'", v.note, id)
  if (v.action === 'assign') {
    await engineer(env, v.engineer_id)
    await q("UPDATE emergencies SET engineer_id=?,status='assigned',eng_lat=NULL,eng_lng=NULL,eng_loc_at=NULL,eta_minutes=NULL WHERE id=? AND status IN ('confirmed','assigned')", v.engineer_id, id)
  }
  if (v.action === 'note') await q("UPDATE emergencies SET customer_note=? WHERE id=? AND status NOT IN ('awaiting_payment','cancelled')", v.note, id)
  if (v.action === 'final') await q("UPDATE emergencies SET final_total=? WHERE id=? AND final_total IS NULL AND status IN ('reported','closed')", v.final_total, id)
  if (v.action === 'cancel') await q("UPDATE emergencies SET status='cancelled',customer_note=? WHERE id=? AND status IN ('new','confirmed','assigned')", v.note, id)
  await audit(env, user, 'emergency_' + v.action, id).run()
  return { ok: true }
}
async function engineer(env, id) {
  return await env.DB.prepare("SELECT * FROM users WHERE id=? AND role='engineer'").bind(id).first() || fail(422, 'Инженер олдсонгүй.')
}
export const engineerJobs = async ({ env, user }) => ({
  emergencies: (await all(env.DB.prepare(`SELECT e.id,e.brand,e.code,e.description,e.address,e.lat,e.lng,e.status,e.eta_minutes,e.report,e.report_files,e.rating,e.created_at,e.deposit=0 contracted,${cust} FROM emergencies e JOIN users u ON u.id=e.user_id WHERE e.engineer_id=? AND e.status<>'cancelled' ORDER BY e.created_at DESC LIMIT 100`).bind(user.id))).map(parseEm),
  consults: await all(env.DB.prepare(`SELECT c.*,${cust} FROM consults c JOIN users u ON u.id=c.user_id WHERE c.engineer_id=? AND c.status<>'cancelled' ORDER BY c.created_at DESC LIMIT 100`).bind(user.id)),
  rate: Number((await settings(env)).consult_rate)
})
export async function engineerEmergency({ env, user, params, body }) {
  const v = validate(body, {
    action: { required: true, oneOf: ['location', 'arrive', 'report'] }, lat: { type: 'number', min: -90, max: 90, required: body.action === 'location' }, lng: { type: 'number', min: -180, max: 180, required: body.action === 'location' },
    eta_minutes: { type: 'int', min: 0, max: 1440, required: body.action === 'location' }, report: { max: 5000, required: body.action === 'report' }, files: { type: 'files', max: 10, required: body.action === 'report' }
  })
  const id = params[0], q = (sql, ...a) => mustChange(env.DB.prepare(sql).bind(...a, id, user.id))
  if (v.action === 'location') await q("UPDATE emergencies SET eng_lat=?,eng_lng=?,eta_minutes=?,eng_loc_at=?,status='enroute' WHERE id=? AND engineer_id=? AND status IN ('assigned','enroute')", v.lat, v.lng, v.eta_minutes, now())
  if (v.action === 'arrive') await q("UPDATE emergencies SET status='working' WHERE id=? AND engineer_id=? AND status IN ('assigned','enroute')")
  if (v.action === 'report') {
    await ownFiles(env, user, v.files, true)
    await q("UPDATE emergencies SET report=?,report_files=?,status='reported' WHERE id=? AND engineer_id=? AND status='working'", v.report, JSON.stringify(v.files))
    await env.DB.prepare('UPDATE files SET shared_with=(SELECT user_id FROM emergencies WHERE id=?) WHERE owner_id=? AND id IN (SELECT value FROM json_each(?))').bind(id, user.id, JSON.stringify(v.files)).run()
  }
  return { ok: true }
}

// ---- Зөвлөгөө
export const adminConsults = ({ env }) => all(env.DB.prepare(`SELECT c.*,${cust},g.name engineer FROM consults c JOIN users u ON u.id=c.user_id LEFT JOIN users g ON g.id=c.engineer_id ORDER BY c.status IN ('done','cancelled'), c.created_at DESC LIMIT 200`))
const LEVELS = ['none', 'professional', 'consulting']
export async function assignConsult({ env, user, params, body }) {
  const v = validate(body, { engineer_id: { required: true } }), e = await engineer(env, v.engineer_id), min = (await settings(env)).consult_min_level
  if (LEVELS.indexOf(e.cert_level) < LEVELS.indexOf(min)) fail(422, 'Энэ инженерийн эрхийн зэрэг тохиргоонд заасан шаардлагад хүрэхгүй байна.')
  await mustChange(env.DB.prepare("UPDATE consults SET engineer_id=?,status='assigned' WHERE id=? AND status IN ('new','assigned')").bind(e.id, params[0]))
  await audit(env, user, 'consult_assign', params[0]).run()
  return { ok: true }
}
export async function engineerConsult({ env, user, params, body }) {
  const v = validate(body, { action: { required: true, oneOf: ['quote', 'finish'] }, hours: { type: 'number', min: 0.5, max: 200, required: body.action === 'quote' }, note: { max: 1000 }, conclusion: { max: 10000, required: body.action === 'finish' } })
  if (v.action === 'quote') {
    if (v.hours * 2 % 1) fail(422, 'Цагийг 0.5-аар оруулна уу.', { hours: '0.5-ын алхмаар оруулна.' })
    const rate = Number((await settings(env)).consult_rate)
    await mustChange(env.DB.prepare("UPDATE consults SET hours=?,rate=?,total=?,engineer_note=?,status='quoted' WHERE id=? AND engineer_id=? AND status='assigned'").bind(v.hours, rate, Math.round(rate * v.hours), v.note, params[0], user.id))
  } else await mustChange(env.DB.prepare("UPDATE consults SET conclusion=?,status='done' WHERE id=? AND engineer_id=? AND status='in_progress'").bind(v.conclusion, params[0], user.id))
  return { ok: true }
}

// ---- Чат
export const adminChats = ({ env }) => all(env.DB.prepare(`SELECT m.user_id,${cust},m.text last,m.from_staff,m.created_at FROM messages m JOIN users u ON u.id=m.user_id WHERE m.id IN (SELECT MAX(id) FROM messages GROUP BY user_id) ORDER BY m.from_staff,m.created_at DESC LIMIT 200`))
export const adminChat = ({ env, params }) => all(env.DB.prepare('SELECT * FROM (SELECT id,from_staff,text,created_at FROM messages WHERE user_id=? ORDER BY id DESC LIMIT 200) ORDER BY id').bind(params[0]))
export async function adminReply({ env, user, params, body }) {
  const { text } = validate(body, { text: { required: true, max: 4000 } })
  if (!await env.DB.prepare("SELECT 1 FROM users WHERE id=? AND role='customer'").bind(params[0]).first()) fail(404, 'Харилцагч олдсонгүй.')
  await env.DB.prepare('INSERT INTO messages (user_id,author_id,from_staff,text,created_at) VALUES (?,?,1,?,?)').bind(params[0], user.id, text, now()).run()
  return { ok: true }
}

// ---- Гэрээ, баримт
export const adminContracts = ({ env }) => all(env.DB.prepare(`SELECT c.*,${cust} FROM contracts c JOIN users u ON u.id=c.user_id ORDER BY c.status<>'signed_uploaded', c.updated_at DESC LIMIT 200`))
export async function reviewContract({ env, user, params, body }) {
  const v = validate(body, { approve: { required: true, oneOf: ['yes', 'no', 'end'] }, note: { max: 500, required: body.approve !== 'yes', message: 'Шалтгаанаа бичнэ үү.' } })
  if (v.approve === 'yes') {
    const owner = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(params[0]).first() || fail(404, 'Гэрээ олдсонгүй.')
    if ((await contractState(env, owner)).need.length) fail(409, 'Гэрээний материал дутуу болсон байна.')
  }
  // end: гэрээ дуусгавар болоход урьдчилгаагүй дуудлагын эрх хаагдана.
  await mustChange(env.DB.prepare('UPDATE contracts SET status=?,admin_note=?,updated_at=? WHERE user_id=? AND status=?').bind(v.approve === 'yes' ? 'valid' : 'rejected', v.note, now(), params[0], v.approve === 'end' ? 'valid' : 'signed_uploaded'))
  await audit(env, user, 'contract_' + v.approve, params[0]).run()
  return { ok: true }
}
export const adminReceipts = ({ env }) => all(env.DB.prepare(`SELECT r.*,${cust} FROM receipts r JOIN users u ON u.id=r.user_id ORDER BY r.status IN ('issued','rejected'), r.created_at DESC LIMIT 200`))
export async function reviewReceipt({ env, user, params, body }) {
  const v = validate(body, { action: { required: true, oneOf: ['match', 'reject', 'issue'] }, note: { max: 500, required: body.action === 'reject' }, ebarimt_no: { max: 60, required: body.action === 'issue', pattern: /^\d{10,40}$/, message: 'eBarimt системээс гарсан ДДТД дугаарыг оруулна уу.' } })
  if (v.action === 'issue') await mustChange(env.DB.prepare("UPDATE receipts SET status='issued',ebarimt_no=? WHERE id=? AND status='matched'").bind(v.ebarimt_no, params[0]))
  else await mustChange(env.DB.prepare("UPDATE receipts SET status=?,admin_note=? WHERE id=? AND status='submitted'").bind(v.action === 'match' ? 'matched' : 'rejected', v.note, params[0]))
  await audit(env, user, 'receipt_' + v.action, params[0]).run()
  return { ok: true }
}

// ---- Ажилтан, тохиргоо
export const adminStaff = ({ env }) => all(env.DB.prepare("SELECT id,name,phone,role,cert_level,cert_no FROM users WHERE role<>'customer' ORDER BY role,name"))
export async function saveStaff({ env, user, body }) {
  const v = validate(body, { phone: { required: true }, name: { required: true, max: 120 }, cert_level: { required: true, oneOf: LEVELS }, cert_no: { max: 60 } })
  const phone = normPhone(v.phone) || fail(422, 'Утасны дугаар буруу байна.', { phone: '8 оронтой дугаар оруулна уу.' })
  // Идэвхтэй харилцагчийг санамсаргүй инженер болгохгүй.
  await mustChange(env.DB.prepare(`INSERT INTO users (id,phone,name,role,cert_level,cert_no,created_at) VALUES (?,?,?,'engineer',?,?,?)
    ON CONFLICT(phone) DO UPDATE SET name=excluded.name,cert_level=excluded.cert_level,cert_no=excluded.cert_no WHERE role='engineer'`)
    .bind(newId(), phone, v.name, v.cert_level, v.cert_no, now()), 'Энэ дугаар харилцагч эсвэл админаар бүртгэлтэй байна.')
  await audit(env, user, 'staff_save', phone).run()
  return { ok: true }
}
export const getSettings = ({ env }) => settings(env)
export async function saveSettings({ env, user, body }) {
  const v = validate(body, {
    emergency_deposit: { required: true, type: 'int', min: 180000, max: 1e8 }, consult_rate: { required: true, type: 'int', min: 1, max: 1e8 }, lift_bonus: { required: true, type: 'int', min: 1, max: 1e8 },
    reward_enabled: { required: true, oneOf: ['0', '1'] }, reward_percent: { required: true, type: 'int', min: 1, max: 50 }, reward_threshold: { required: true, type: 'int', min: 0, max: 1e10 }, reward_max_use: { required: true, type: 'int', min: 1, max: 90 }, registry_target: { required: true, type: 'int', min: 1, max: 1e6 }, master_percent: { required: true, type: 'int', min: 1, max: 50 }, master_target: { required: true, type: 'int', min: 1, max: 1e10 }, fixer_orgs: { required: true, type: 'int', min: 1, max: 1000 },
    bank_name: { max: 80 }, bank_account: { max: 40, pattern: /^[A-Za-z0-9 -]{5,40}$/, message: 'Дансны дугаар буруу байна.' }, bank_holder: { max: 120 }, seller_name: { max: 160 }, seller_regno: { max: 20, pattern: /^\d{7}$/, message: 'РД 7 оронтой тоо байна.' },
    contact_phone: { max: 20, pattern: /^[+\d\s-]{6,20}$/, message: 'Утасны дугаар буруу байна.' },
    consult_min_level: { required: true, oneOf: LEVELS }, consult_notice: { required: true, max: 1000 }, contract_required_fields: { required: true, max: 200, pattern: /^(name|phone|email|org|regno)(,\s*(name|phone|email|org|regno))*$/, message: 'name,phone,email,org,regno-оос таслалаар.' }, contract_template: { required: true, max: 50000 }
  })
  await env.DB.batch([...Object.entries(v).map(([k, x]) => env.DB.prepare('INSERT INTO settings (key,value) VALUES (?1,?2) ON CONFLICT(key) DO UPDATE SET value=?2').bind(k, String(x ?? ''))), audit(env, user, 'settings', null)])
  return { ok: true }
}

// ---- Борлуулалт: зөвхөн бодит өгөгдлөөс. Демо төлбөрийг тусад нь тоолно.
export async function sales({ env }) {
  const since = now() - 30 * 864e5
  const [byKind, top, unpaid] = await env.DB.batch([
    env.DB.prepare("SELECT kind,provider,COUNT(*) count,SUM(amount) amount FROM payments WHERE status='paid' AND paid_at>? GROUP BY kind,provider").bind(since),
    env.DB.prepare("SELECT i.name,SUM(i.qty) qty,SUM(i.qty*i.price) amount FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.status IN ('preparing','shipping','delivered') AND o.created_at>? GROUP BY i.product_id ORDER BY amount DESC LIMIT 10").bind(since),
    env.DB.prepare(`SELECT o.id,o.total,o.created_at,${cust},(SELECT group_concat(name||' × '||qty,', ') FROM order_items WHERE order_id=o.id) items FROM orders o JOIN users u ON u.id=o.user_id WHERE o.status='awaiting_payment' AND o.created_at>? ORDER BY o.created_at DESC LIMIT 50`).bind(since)
  ])
  return { byKind: byKind.results, top: top.results, unpaid: unpaid.results }
}
