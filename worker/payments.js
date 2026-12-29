import { audit, fail, hasQpay, isDemo, mustChange, newId, now, settings, validate } from './lib.js'

const all = async stmt => (await stmt.all()).results
// Төлбөрийн дүнг үргэлж серверийн өгөгдлөөс тооцно; браузераас дүн авахгүй.
export const SOURCES = {
  order: "SELECT total AS amount FROM orders WHERE id=? AND user_id=? AND status='awaiting_payment'",
  stock: "SELECT deposit AS amount FROM stock_requests WHERE id=? AND user_id=? AND status='quoted'",
  emergency: "SELECT deposit AS amount FROM emergencies WHERE id=? AND user_id=? AND status='awaiting_payment'",
  emergency_final: "SELECT final_total-deposit AS amount FROM emergencies WHERE id=? AND user_id=? AND final_total>deposit AND final_paid=0 AND status IN ('reported','closed')",
  consult: "SELECT total AS amount FROM consults WHERE id=? AND user_id=? AND status='quoted'"
}
const SETTLE = {
  order: "UPDATE orders SET status='preparing' WHERE id=? AND status='awaiting_payment'",
  stock: "UPDATE stock_requests SET status='reserved' WHERE id=? AND status='quoted'",
  emergency: "UPDATE emergencies SET status='new' WHERE id=? AND status='awaiting_payment'",
  emergency_final: 'UPDATE emergencies SET final_paid=1 WHERE id=?',
  consult: "UPDATE consults SET status='in_progress' WHERE id=? AND status='quoted'"
}
const get = (env, id) => env.DB.prepare('SELECT * FROM payments WHERE id=?').bind(id).first()

let tokenCache = null
async function qpay(env, path, body, method = 'POST') {
  const base = env.QPAY_BASE_URL || 'https://merchant.qpay.mn'
  if (!tokenCache || tokenCache.until < now()) {
    const r = await fetch(base + '/v2/auth/token', { method: 'POST', headers: { authorization: 'Basic ' + btoa(`${env.QPAY_USERNAME}:${env.QPAY_PASSWORD}`) } })
    if (!r.ok) { console.error('QPay token', r.status); fail(502, 'QPay холболт амжилтгүй боллоо. Дахин оролдоно уу.') }
    tokenCache = { value: (await r.json()).access_token, until: now() + 5 * 6e4 }
  }
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tokenCache.value }, body: body && JSON.stringify(body) })
  if (!r.ok) { if (r.status === 401) tokenCache = null; console.error('QPay', path, r.status); fail(502, 'QPay холболт амжилтгүй боллоо. Дахин оролдоно уу.') }
  return method === 'DELETE' ? null : r.json()
}

export const hasBank = s => !!(s.bank_name && s.bank_account && s.bank_holder)
function view(p) {
  const inv = p.invoice_json ? JSON.parse(p.invoice_json) : null
  return { id: p.id, kind: p.kind, amount: p.amount, status: p.status, provider: p.provider, qr_image: inv?.qr_image, links: inv?.urls?.map(u => ({ name: u.description || u.name, link: u.link })) }
}

export async function startPayment({ env, user, body }) {
  const { kind, ref_id } = body
  if (!Object.hasOwn(SOURCES, kind) || typeof ref_id !== 'string') fail(422, 'Төлбөрийн төрөл буруу байна.')
  const src = await env.DB.prepare(SOURCES[kind]).bind(ref_id, user.id).first()
  if (!src) fail(409, 'Энэ хүсэлтэд одоогоор төлөх төлбөр алга.')
  const old = await env.DB.prepare('SELECT * FROM payments WHERE kind=? AND ref_id=?').bind(kind, ref_id).first()
  if (old?.provider === 'bank' && old.transfer_at) return view(old) // шилжүүлсэн гэж мэдэгдсэн бол QPay руу сэлгэхгүй
  const bank = hasBank(await settings(env))
  if (body.method === 'bank' && !bank) fail(409, 'Дансаар төлөх боломж тохируулаагүй байна.')
  if (body.method === 'bank' && old?.provider === 'qpay') await closeInvoice(env, kind, ref_id) // хоёр аргаар давхар төлөхөөс сэргийлнэ
  const provider = body.method === 'bank' ? 'bank' : hasQpay(env) ? 'qpay' : isDemo(env) ? 'demo' : bank ? 'bank' : fail(503, 'QPay холбогдоогүй тул төлбөр авах боломжгүй байна. Таны хүсэлт хадгалагдсан.')
  // UNIQUE(kind, ref_id): хэдэн ч удаа дарсан нэг л нэхэмжлэл үүснэ.
  await env.DB.prepare('INSERT INTO payments (id,user_id,kind,ref_id,amount,provider,created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(kind,ref_id) DO UPDATE SET provider=excluded.provider WHERE invoice_id IS NULL AND status=\'pending\'')
    .bind(newId(), user.id, kind, ref_id, src.amount, provider, now()).run()
  let p = await env.DB.prepare('SELECT * FROM payments WHERE kind=? AND ref_id=?').bind(kind, ref_id).first()
  if (p.provider === 'qpay' && !p.invoice_id) {
    const claim = await env.DB.prepare('UPDATE payments SET claimed_at=?1 WHERE id=?2 AND invoice_id IS NULL AND (claimed_at IS NULL OR claimed_at<?1-30000)').bind(now(), p.id).run()
    if (!claim.meta.changes) fail(409, 'Нэхэмжлэл үүсэж байна. Хэдэн секундын дараа дахин оролдоно уу.')
    const inv = await qpay(env, '/v2/invoice', {
      invoice_code: env.QPAY_INVOICE_CODE, sender_invoice_no: p.id, invoice_receiver_code: user.phone,
      invoice_description: `LIFT PARTS MN ${p.id.slice(0, 8)}`, amount: p.amount, callback_url: `${env.PUBLIC_URL}/api/qpay/callback?payment=${p.id}`
    })
    await env.DB.prepare('UPDATE payments SET invoice_id=?, invoice_json=? WHERE id=?').bind(inv.invoice_id, JSON.stringify({ qr_image: inv.qr_image, urls: inv.urls }), p.id).run()
    p = await get(env, p.id)
  }
  return view(p)
}

// Нэг гүйлгээнд багцалсан тул төлбөр ба захиалгын төлөв үргэлж хамт өөрчлөгдөнө. Давтан дуудахад аюулгүй.
export const settle = (env, p) => env.DB.batch([
  env.DB.prepare("UPDATE payments SET status='paid', paid_at=? WHERE id=? AND status='pending'").bind(now(), p.id),
  env.DB.prepare(SETTLE[p.kind]).bind(p.ref_id),
  env.DB.prepare(`INSERT INTO ebarimts (payment_id,user_id,kind,ref_id,regno,org,amount,status,created_at)
    SELECT p.id,p.user_id,p.kind,p.ref_id,r.receipt_regno,r.receipt_org,p.amount,CASE p.provider WHEN 'demo' THEN 'demo' ELSE 'waiting' END,?2 FROM payments p
    JOIN (SELECT 'order' kind,id,receipt_regno,receipt_org FROM orders UNION ALL SELECT 'stock',id,receipt_regno,receipt_org FROM stock_requests) r ON r.kind=p.kind AND r.id=p.ref_id
    WHERE p.id=?1 AND p.status='paid' AND r.receipt_regno IS NOT NULL ON CONFLICT(payment_id) DO NOTHING`).bind(p.id, now())
])

// ---- eBarimt: РД-тэй төлбөр орж ирмэгц QPay-ээр шууд олгоно.
// QPAY_EBARIMT_ORG_TYPE (байгууллагын хүлээн авагчийн код) тохируулаагүй бол илгээхгүй, админ гараар олгоно. Баримт хэзээ ч зохиохгүй.
async function issueBarimt(env, id) {
  if (!hasQpay(env) || !env.QPAY_EBARIMT_ORG_TYPE) return
  const claim = await env.DB.prepare("UPDATE ebarimts SET status='sending',error=NULL,updated_at=?2 WHERE payment_id=?1 AND status='waiting' AND qpay_payment_id IS NOT NULL").bind(id, now()).run()
  if (!claim.meta.changes) return
  const b = await env.DB.prepare('SELECT * FROM ebarimts WHERE payment_id=?').bind(id).first()
  try {
    const r = await qpay(env, '/v2/ebarimt_v3/create', { payment_id: b.qpay_payment_id, ebarimt_receiver_type: env.QPAY_EBARIMT_ORG_TYPE, ebarimt_receiver: b.regno })
    if (!r?.ebarimt_receipt_id && !r?.ebarimt_qr_data) throw new Error('QPay баримтын дугаар буцаасангүй')
    await env.DB.prepare("UPDATE ebarimts SET status='issued',ddtd=?2,qr=?3,updated_at=?4 WHERE payment_id=?1").bind(id, r.ebarimt_receipt_id || null, r.ebarimt_qr_data || null, now()).run()
  } catch (e) {
    console.error('eBarimt', id, e.message)
    await env.DB.prepare("UPDATE ebarimts SET status='failed',error=?2,updated_at=?3 WHERE payment_id=?1 AND status='sending'").bind(id, String(e.message).slice(0, 200), now()).run()
  }
}
export const listBarimts = ({ env, user }) => all(env.DB.prepare('SELECT kind,ref_id,regno,org,amount,status,ddtd,qr,created_at FROM ebarimts WHERE user_id=? ORDER BY created_at DESC LIMIT 200').bind(user.id))
export const adminBarimts = async ({ env }) => ({ auto: hasQpay(env) && !!env.QPAY_EBARIMT_ORG_TYPE, items: await all(env.DB.prepare("SELECT b.*,u.name customer,u.phone FROM ebarimts b JOIN users u ON u.id=b.user_id ORDER BY b.status IN ('issued','demo'),b.created_at DESC LIMIT 200")) })
export async function reviewBarimt({ env, user, params, body }) {
  const v = validate(body, { action: { required: true, oneOf: ['issue', 'retry'] }, ddtd: { max: 60, required: body.action === 'issue', pattern: /^\d{10,40}$/, message: 'eBarimt системээс гарсан ДДТД дугаарыг оруулна уу.' } }), id = params[0]
  if (v.action === 'issue') await mustChange(env.DB.prepare("UPDATE ebarimts SET status='issued',ddtd=?2,error=NULL,updated_at=?3 WHERE payment_id=?1 AND status IN ('waiting','failed','sending')").bind(id, v.ddtd, now()))
  else {
    if (!hasQpay(env) || !env.QPAY_EBARIMT_ORG_TYPE) fail(409, 'QPay-ийн eBarimt тохируулаагүй байна.')
    await mustChange(env.DB.prepare("UPDATE ebarimts SET status='waiting' WHERE payment_id=? AND status IN ('failed','waiting') AND qpay_payment_id IS NOT NULL").bind(id)); await issueBarimt(env, id)
  }
  await audit(env, user, 'ebarimt_' + v.action, id).run()
  return { ok: true }
}

async function verifyQpay(env, p) {
  if (p.status === 'paid' || p.provider !== 'qpay' || !p.invoice_id) return p
  const r = await qpay(env, '/v2/payment/check', { object_type: 'INVOICE', object_id: p.invoice_id, offset: { page_number: 1, page_limit: 100 } })
  if (Number(r.paid_amount || 0) >= p.amount) {
    await settle(env, p)
    const row = r.rows?.find(x => x.payment_id && (!x.payment_status || x.payment_status === 'PAID') && Number(x.payment_amount) >= p.amount)
    if (row) { await env.DB.prepare("UPDATE ebarimts SET qpay_payment_id=? WHERE payment_id=? AND status='waiting'").bind(String(row.payment_id), p.id).run(); await issueBarimt(env, p.id) }
    return get(env, p.id)
  }
  return p
}
// Цуцлахын өмнө нэхэмжлэлийг хаана: дараа нь төлөгдөж мөнгө гацахаас сэргийлнэ.
export async function closeInvoice(env, kind, ref) {
  let p = await env.DB.prepare('SELECT * FROM payments WHERE kind=? AND ref_id=?').bind(kind, ref).first()
  if (!p) return
  p = await verifyQpay(env, p)
  if (p.status === 'paid') fail(409, 'Төлбөр төлөгдсөн байна. Админтай холбогдоно уу.')
  if (p.provider === 'bank' && p.transfer_at) fail(409, 'Шилжүүлэг хийсэн гэж мэдэгдсэн байна. Өөрчлөх бол бидэн рүү залгана уу.')
  if (p.provider === 'qpay' && p.claimed_at && !p.invoice_id) fail(409, 'Нэхэмжлэл үүсэж байна. Түр хүлээгээд дахин оролдоно уу.')
  if (p.invoice_id) await qpay(env, '/v2/invoice/' + p.invoice_id, null, 'DELETE')
  await env.DB.prepare("DELETE FROM payments WHERE id=? AND status='pending' AND transfer_at IS NULL").bind(p.id).run()
}
export async function checkPayment({ env, user, params }) {
  const p = await get(env, params[0])
  if (!p || p.user_id !== user.id) fail(404, 'Төлбөр олдсонгүй.')
  return view(await verifyQpay(env, p))
}
// Callback-ийн агуулгад итгэхгүй: QPay-ээс өөрөө лавлаж баталгаажуулна.
export async function qpayCallback({ env, url }) {
  const p = await get(env, url.searchParams.get('payment') || '')
  if (p && hasQpay(env)) await verifyQpay(env, p)
  return new Response('SUCCESS')
}
export async function demoPay({ env, user, params }) {
  if (!isDemo(env) || hasQpay(env)) fail(403, 'Демо төлбөр идэвхгүй байна.')
  const p = await get(env, params[0])
  if (!p || p.user_id !== user.id || p.provider !== 'demo') fail(404, 'Төлбөр олдсонгүй.')
  await settle(env, p)
  return view(await get(env, p.id))
}
