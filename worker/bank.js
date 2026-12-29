// Дансаар, нэхэмжлэлээр төлөх. Банкны хуулга автоматаар уншихгүй: мөнгө орсныг зөвхөн админ баталгаажуулна.
import { audit, fail, mustChange, newId, now, settings, validate } from './lib.js'
import { closeInvoice, settle, SOURCES } from './payments.js'

const all = async stmt => (await stmt.all()).results
const TABLE = { order: 'orders', stock: 'stock_requests', emergency: 'emergencies', emergency_final: 'emergencies', consult: 'consults' }

export const listBills = ({ env, user }) => all(env.DB.prepare("SELECT id,kind,ref_id,amount,transfer_at,created_at FROM payments WHERE user_id=? AND provider='bank' AND status='pending' ORDER BY created_at DESC LIMIT 100").bind(user.id))
export async function transferred({ env, user, params }) {
  await mustChange(env.DB.prepare("UPDATE payments SET transfer_at=COALESCE(transfer_at,?) WHERE id=? AND user_id=? AND provider='bank' AND status='pending'").bind(now(), params[0], user.id))
  return { ok: true }
}
export async function invoice({ env, user, params }) {
  const p = await env.DB.prepare("SELECT p.*,u.name customer,u.phone,u.org,u.regno FROM payments p JOIN users u ON u.id=p.user_id WHERE p.id=? AND p.provider='bank'").bind(params[0]).first()
  if (!p || (user.role !== 'admin' && p.user_id !== user.id)) fail(404, 'Нэхэмжлэх олдсонгүй.')
  const s = await settings(env), ref = await env.DB.prepare(`SELECT * FROM ${TABLE[p.kind]} WHERE id=?`).bind(p.ref_id).first()
  const items = p.kind === 'order' ? await all(env.DB.prepare('SELECT name,price,qty FROM order_items WHERE order_id=?').bind(p.ref_id))
    : p.kind === 'stock' ? [{ name: ref.part, price: ref.unit_price, qty: ref.qty }] : [{ name: { emergency: 'Яаралтай дуудлагын урьдчилгаа', emergency_final: 'Засварын үлдэгдэл төлбөр', consult: 'Инженерийн зөвлөгөө' }[p.kind], price: p.amount, qty: 1 }]
  return {
    id: p.id, kind: p.kind, code: code(p), amount: p.amount, status: p.status, transfer_at: p.transfer_at, created_at: p.created_at, items, total: p.kind === 'stock' ? ref.total : p.amount, discount: ref.discount || 0,
    seller: { name: s.seller_name || s.bank_holder, regno: s.seller_regno, phone: s.contact_phone, bank: s.bank_name, account: s.bank_account, holder: s.bank_holder },
    buyer: { name: ref.receipt_org || (ref.receipt_regno ? null : p.customer), regno: ref.receipt_regno || null, phone: p.phone }
  }
}
export const code = p => 'LP' + p.id.replace(/-/g, '').slice(0, 8).toUpperCase()

export const adminBank = async ({ env }) => (await all(env.DB.prepare(`SELECT p.id,p.kind,p.ref_id,p.amount,p.transfer_at,p.created_at,u.name customer,u.phone FROM payments p JOIN users u ON u.id=p.user_id
  WHERE p.provider='bank' AND p.status='pending' ORDER BY p.transfer_at IS NULL,COALESCE(p.transfer_at,p.created_at) LIMIT 200`))).map(p => ({ ...p, code: code(p) }))
// Мөнгө дансанд орсон (эсвэл бэлнээр авсан). Утсаар авсан, харилцагч нь огт нэвтрээгүй захиалгад ч ажиллана.
export async function markPaid({ env, user, body }) {
  const { kind, ref_id, action } = validate(body, { kind: { required: true, oneOf: Object.keys(TABLE) }, ref_id: { required: true, max: 60 }, action: { required: true, oneOf: ['paid', 'missing'] } })
  if (action === 'missing') {
    await mustChange(env.DB.prepare("UPDATE payments SET transfer_at=NULL WHERE kind=? AND ref_id=? AND provider='bank' AND status='pending' AND transfer_at IS NOT NULL").bind(kind, ref_id))
    await audit(env, user, 'bank_missing', ref_id).run(); return { ok: true }
  }
  const owner = await env.DB.prepare(`SELECT user_id FROM ${TABLE[kind]} WHERE id=?`).bind(ref_id).first(), src = owner && await env.DB.prepare(SOURCES[kind]).bind(ref_id, owner.user_id).first()
  if (!src) fail(409, 'Энэ хүсэлтэд төлөх төлбөр алга. Хуудсаа шинэчилнэ үү.')
  const old = await env.DB.prepare('SELECT provider FROM payments WHERE kind=? AND ref_id=?').bind(kind, ref_id).first()
  if (old?.provider === 'qpay') await closeInvoice(env, kind, ref_id) // QPay-ээр давхар төлөгдөхөөс сэргийлнэ
  await env.DB.prepare("INSERT INTO payments (id,user_id,kind,ref_id,amount,provider,created_at) VALUES (?,?,?,?,?,'bank',?) ON CONFLICT(kind,ref_id) DO UPDATE SET provider='bank' WHERE status='pending'").bind(newId(), owner.user_id, kind, ref_id, src.amount, now()).run()
  await settle(env, await env.DB.prepare('SELECT * FROM payments WHERE kind=? AND ref_id=?').bind(kind, ref_id).first())
  await audit(env, user, 'bank_paid', ref_id).run()
  return { ok: true }
}
