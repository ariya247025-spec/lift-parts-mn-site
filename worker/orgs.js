// Баримт авсан СӨХ-өөр хэрэглэгчийн хамаарлыг бүртгэнэ. Регистр бичсэнээр тухайн СӨХ-ны мэдээлэлд хандах эрх НЭЭГДЭХГҮЙ.
import { mustChange, settings, validate } from './lib.js'

const PAID = `SELECT receipt_regno regno,receipt_org org,user_id,total amount,created_at FROM orders WHERE status IN ('preparing','shipping','delivered') AND receipt_regno IS NOT NULL
  UNION ALL SELECT receipt_regno,receipt_org,user_id,total,created_at FROM stock_requests WHERE status IN ('reserved','issued') AND receipt_regno IS NOT NULL`
const all = async stmt => (await stmt.all()).results

export function receiptOf(body) {
  const v = validate(body, { receipt_org: { max: 160 }, receipt_regno: { max: 20, required: !!body.receipt_org, pattern: /^\d{7}$/, message: 'Байгууллагын РД 7 оронтой тоо байна.' } })
  return [v.receipt_regno, v.receipt_org]
}
// Сүүлд ашигласан нь эхэнд; байхгүй бол профайлын байгууллага.
export async function known(env, user) {
  const used = await all(env.DB.prepare(`SELECT regno,MAX(org) org,MAX(created_at) at FROM (SELECT receipt_regno regno,receipt_org org,created_at FROM orders WHERE user_id=?1 UNION ALL SELECT receipt_regno,receipt_org,created_at FROM stock_requests WHERE user_id=?1)
    WHERE regno IS NOT NULL GROUP BY regno ORDER BY at DESC LIMIT 20`).bind(user.id))
  if (/^\d{7}$/.test(user.regno || '') && !used.some(o => o.regno === user.regno)) used.push({ regno: user.regno, org: user.org })
  // РД-ээр холбоно; нэр заавал биш.
  return used.map(({ regno, org }) => ({ regno, org }))
}
const over = async env => Number((await settings(env)).fixer_orgs)
export async function myOrgs({ env, user }) {
  return { known: await known(env, user), fixer_over: await over(env), linked: await all(env.DB.prepare(`SELECT regno,MAX(org) org,COUNT(*) purchases,SUM(amount) amount,MAX(created_at) last_at FROM (${PAID}) WHERE user_id=? GROUP BY regno ORDER BY last_at DESC`).bind(user.id)) }
}
export async function stockReceipt({ env, user, params, body }) {
  const [regno, org] = receiptOf(body)
  await mustChange(env.DB.prepare("UPDATE stock_requests SET receipt_regno=?,receipt_org=? WHERE id=? AND user_id=? AND status IN ('waiting_quote','quoted')").bind(regno, org, params[0], user.id))
  return { ok: true }
}
export async function adminOrgs({ env }) {
  const [orgs, buyers] = (await env.DB.batch([
    env.DB.prepare(`SELECT regno,MAX(org) org,COUNT(*) purchases,SUM(amount) amount,MAX(created_at) last_at FROM (${PAID}) GROUP BY regno ORDER BY amount DESC LIMIT 300`),
    env.DB.prepare(`SELECT p.regno,COALESCE(u.name,'Нэргүй') name,u.phone,COUNT(*) purchases,SUM(p.amount) amount FROM (${PAID}) p JOIN users u ON u.id=p.user_id GROUP BY p.regno,p.user_id ORDER BY amount DESC LIMIT 5000`)
  ])).map(r => r.results)
  // Олон өөр СӨХ, ХХК дээр баримт авдаг хүн = хувиараа засвар хийдэг.
  const limit = await over(env), count = {}, people = {}
  for (const b of buyers) { count[b.phone] = (count[b.phone] || 0) + 1; const x = people[b.phone] ??= { name: b.name, phone: b.phone, purchases: 0, amount: 0 }; x.purchases += b.purchases; x.amount += b.amount }
  return { over: limit, fixers: Object.values(people).map(x => ({ ...x, orgs: count[x.phone] })).filter(x => x.orgs > limit), orgs: orgs.map(o => ({ ...o, buyers: buyers.filter(b => b.regno === o.regno).map(b => ({ ...b, fixer: count[b.phone] > limit })) })) }
}
