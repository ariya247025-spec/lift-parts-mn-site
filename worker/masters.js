// Лифт засдаг хүмүүсийг олох. Утас баталгаажаагүй, ур чадвар шалгаагүй: зөвхөн залгах жагсаалт.
import { audit, fail, mustChange, newId, normPhone, now, rateLimit, settings, validate } from './lib.js'

const SOURCES = ['site', 'facebook', 'shop', 'card', 'friend', 'admin']
const SPEC = {
  name: { required: true, max: 80 }, phone: { required: true }, mode: { oneOf: ['self', 'company', 'both'] }, years: { type: 'int', min: 0, max: 60 },
  brands: { max: 200 }, area: { max: 60 }, referred_by: { max: 80 }
}
async function insert(env, body, source) {
  const v = validate(body, SPEC), phone = normPhone(v.phone) || fail(422, 'Утасны дугаар буруу байна.', { phone: '8 оронтой дугаар оруулна уу.' })
  return env.DB.prepare('INSERT INTO masters (id,phone,name,mode,years,brands,area,referred_by,source,created_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(phone) DO NOTHING')
    .bind(newId(), phone, v.name, v.mode, v.years, v.brands, v.area, v.referred_by, source, now())
}
// Давхар бүртгэл дээр ч ижил хариу өгнө: хэн бүртгэлтэйг гаднаас мэдэх боломжгүй.
export async function joinMaster({ env, req, body }) {
  await rateLimit(env, `master:${req.headers.get('cf-connecting-ip') || 'local'}`, 20, 36e5)
  await (await insert(env, body, SOURCES.includes(body.source) && body.source !== 'admin' ? body.source : 'site')).run()
  return { ok: true }
}
// Санал зөвхөн тухайн хүний өөрийн дэлгэцэд гарна; зөвшөөрснөөр туршилт эхэлнэ.
export async function answerOffer({ env, user, body }) {
  const { answer } = validate(body, { answer: { required: true, oneOf: ['yes', 'no'] } })
  await mustChange(env.DB.prepare("UPDATE masters SET status=?1,trial_at=CASE WHEN ?1='trial' THEN COALESCE(trial_at,?2) ELSE trial_at END WHERE phone=?3 AND status='offered'").bind(answer === 'yes' ? 'trial' : 'no', now(), user.phone))
  return { ok: true }
}
export async function addMaster({ env, user, body }) {
  await mustChange(await insert(env, body, 'admin'), 'Энэ утас жагсаалтад байна.')
  if (body.offer === '1') await env.DB.prepare("UPDATE masters SET status='offered' WHERE phone=? AND status='new'").bind(normPhone(body.phone)).run()
  await audit(env, user, 'master_add', null).run()
  return { ok: true }
}
const PAID = `SELECT user_id,total,created_at at FROM orders WHERE status IN ('preparing','shipping','delivered') UNION ALL SELECT user_id,total,created_at FROM stock_requests WHERE status='issued'`
// Зорилтод хүрсэн ч нэгдээгүй хүний тоо (админы самбарт).
export const REACHED = `(SELECT COUNT(*) FROM masters m WHERE m.status NOT IN ('joined','no') AND (SELECT COALESCE(SUM(p.total),0) FROM (${PAID}) p JOIN users u ON u.id=p.user_id WHERE u.phone=m.phone)>=(SELECT CAST(value AS INTEGER) FROM settings WHERE key='master_target'))`
// Мастерын эрх. Админ сонгосон (туршилт/нэгдсэн) хүнд л. Утас OTP-оор баталгаажсан хэрэглэгчээр шалгана.
export async function masterOf(env, phone) {
  const m = await env.DB.prepare(`SELECT status,(SELECT COALESCE(SUM(p.total),0) FROM (${PAID}) p JOIN users u ON u.id=p.user_id WHERE u.phone=m.phone) total FROM masters m WHERE phone=? AND status IN ('offered','trial','joined')`).bind(phone).first()
  if (!m) return null
  const s = await settings(env), target = Number(s.master_target), active = m.status === 'joined' || (m.status === 'trial' && m.total >= target)
  return { offer: m.status === 'offered', active, total: m.total, target, percent: Number(s.master_percent) }
}
export const percentOf = async (env, phone) => { const m = await masterOf(env, phone); return m?.active ? m.percent : 0 }
export const cut = (price, percent) => price && percent ? Math.max(1, Math.round(price * (100 - percent) / 100)) : price
export async function adminMasters({ env }) {
  const [items, bySource, likely] = (await env.DB.batch([
    // Бүртгүүлсэн бүх хүний төлөгдсөн худалдан авалт: нийт, сүүлийн 30 хоног, туршилтаас хойш.
    env.DB.prepare(`SELECT m.*,COALESCE(SUM(p.total),0) total,COUNT(p.total) purchases,MAX(p.at) last_at,COALESCE(SUM(CASE WHEN p.at>?1 THEN p.total END),0) month,
        COALESCE(SUM(CASE WHEN p.at>=m.trial_at THEN p.total END),0) sales
      FROM masters m LEFT JOIN users u ON u.phone=m.phone LEFT JOIN (${PAID}) p ON p.user_id=u.id
      GROUP BY m.id ORDER BY m.status='no',total DESC,m.status='new' DESC,m.created_at DESC LIMIT 500`).bind(now() - 30 * 864e5),
    env.DB.prepare("SELECT source,COUNT(*) count,SUM(status='joined') joined FROM masters GROUP BY source ORDER BY count DESC"),
    // Засварчин байж болох худалдан авагч: 2+ СӨХ, ХХК дээр баримт авсан эсвэл өөрөө мэргэжлийн гэж бүртгүүлсэн.
    env.DB.prepare(`SELECT u.name,u.phone,u.ctype,COUNT(DISTINCT p.regno) orgs,COUNT(p.user_id) purchases FROM users u LEFT JOIN (
        SELECT user_id,receipt_regno regno FROM orders WHERE status IN ('preparing','shipping','delivered') UNION ALL SELECT user_id,receipt_regno FROM stock_requests WHERE status IN ('reserved','issued')) p ON p.user_id=u.id
      WHERE u.role='customer' AND u.phone NOT IN (SELECT phone FROM masters) GROUP BY u.id HAVING orgs>=2 OR u.ctype='professional' ORDER BY orgs DESC,purchases DESC LIMIT 200`)
  ])).map(r => r.results)
  return { items, bySource, likely, target: Number((await settings(env)).master_target), percent: Number((await settings(env)).master_percent) }
}
export async function reviewMaster({ env, user, params, body }) {
  const v = validate(body, { status: { required: true, oneOf: ['new', 'called', 'interested', 'offered', 'trial', 'joined', 'no'] }, note: { max: 500 } })
  await mustChange(env.DB.prepare('UPDATE masters SET status=?1,note=?2,trial_at=CASE WHEN ?1=\'trial\' THEN COALESCE(trial_at,?4) ELSE trial_at END WHERE id=?3').bind(v.status, v.note, params[0], now()))
  await audit(env, user, 'master_' + v.status, params[0]).run()
  return { ok: true }
}
// Хүсэлтээр нь бүрмөсөн устгана.
export async function removeMaster({ env, user, params }) {
  await mustChange(env.DB.prepare('DELETE FROM masters WHERE id=?').bind(params[0])); await audit(env, user, 'master_remove', params[0]).run()
  return { ok: true }
}
