import { fail, hasQpay, isDemo, newId, now } from './lib.js'

// Төлбөрийн дүнг үргэлж серверийн өгөгдлөөс тооцно; браузераас дүн авахгүй.
const SOURCES = {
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

function view(p) {
  const inv = p.invoice_json ? JSON.parse(p.invoice_json) : null
  return { id: p.id, kind: p.kind, amount: p.amount, status: p.status, provider: p.provider, qr_image: inv?.qr_image, links: inv?.urls?.map(u => ({ name: u.description || u.name, link: u.link })) }
}

export async function startPayment({ env, user, body }) {
  const { kind, ref_id } = body
  if (!Object.hasOwn(SOURCES, kind) || typeof ref_id !== 'string') fail(422, 'Төлбөрийн төрөл буруу байна.')
  const src = await env.DB.prepare(SOURCES[kind]).bind(ref_id, user.id).first()
  if (!src) fail(409, 'Энэ хүсэлтэд одоогоор төлөх төлбөр алга.')
  const provider = hasQpay(env) ? 'qpay' : isDemo(env) ? 'demo' : fail(503, 'QPay холбогдоогүй тул төлбөр авах боломжгүй байна. Таны хүсэлт хадгалагдсан.')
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
const settle = (env, p) => env.DB.batch([
  env.DB.prepare("UPDATE payments SET status='paid', paid_at=? WHERE id=? AND status='pending'").bind(now(), p.id),
  env.DB.prepare(SETTLE[p.kind]).bind(p.ref_id)
])

async function verifyQpay(env, p) {
  if (p.status === 'paid' || p.provider !== 'qpay' || !p.invoice_id) return p
  const r = await qpay(env, '/v2/payment/check', { object_type: 'INVOICE', object_id: p.invoice_id, offset: { page_number: 1, page_limit: 100 } })
  if (Number(r.paid_amount || 0) >= p.amount) { await settle(env, p); return get(env, p.id) }
  return p
}
// Цуцлахын өмнө нэхэмжлэлийг хаана: дараа нь төлөгдөж мөнгө гацахаас сэргийлнэ.
export async function closeInvoice(env, kind, ref) {
  let p = await env.DB.prepare('SELECT * FROM payments WHERE kind=? AND ref_id=?').bind(kind, ref).first()
  if (!p) return
  p = await verifyQpay(env, p)
  if (p.status === 'paid') fail(409, 'Төлбөр төлөгдсөн байна. Админтай холбогдоно уу.')
  if (p.provider === 'qpay' && p.claimed_at && !p.invoice_id) fail(409, 'Нэхэмжлэл үүсэж байна. Түр хүлээгээд дахин оролдоно уу.')
  if (p.invoice_id) await qpay(env, '/v2/invoice/' + p.invoice_id, null, 'DELETE')
  await env.DB.prepare("DELETE FROM payments WHERE id=? AND status='pending'").bind(p.id).run()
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
