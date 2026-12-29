// Байрны баг. Апп хүний мэргэжлийг баталж чадахгүй тул үүргээр ялгахгүй: СӨХ хэнийг нэмснийг л мэднэ.
// Бүх гишүүн дуудлага, сэлбэгийн хүсэлт илгээж, үнэ харж, таарахыг баталж болно; хэн хийснийг нэр, утсаар нь хадгална. Төлбөрийг СӨХ хийнэ.
import { known } from './orgs.js'
import { catalogName } from './customer.js'
import { fail, mustChange, newId, normPhone, now, ownFiles, rateLimit, validate } from './lib.js'

const all = async stmt => (await stmt.all()).results
const parse = r => ({ ...r, photos: JSON.parse(r.photos || '[]') })
const phoneOr422 = (v, key) => normPhone(v) || fail(422, 'Утасны дугаар буруу байна.', { [key]: '8 оронтой дугаар оруулна уу.' })
const breakdowns = (env, owner) => all(env.DB.prepare('SELECT b.*,l.name lift FROM breakdowns b JOIN lifts l ON l.id=b.lift_id WHERE b.owner_id=? ORDER BY b.status,b.created_at DESC LIMIT 50').bind(owner)).then(r => r.map(parse))

// ---- СӨХ
export async function getTeam({ env, user }) {
  const own = await env.DB.prepare('SELECT service_org,service_phone FROM users WHERE id=?').bind(user.id).first()
  return { ...own, members: await all(env.DB.prepare('SELECT id,phone,name,rescue FROM team WHERE owner_id=? ORDER BY rescue DESC,created_at').bind(user.id)), breakdowns: await breakdowns(env, user.id) }
}
export async function addMember({ env, user, body }) {
  const v = validate(body, { name: { required: true, max: 80 }, phone: { required: true }, rescue: { oneOf: ['1', '0'] } }), id = newId()
  await mustChange(env.DB.prepare(`INSERT INTO team (id,owner_id,phone,name,created_at) SELECT ?1,?2,?3,?4,?5 WHERE (SELECT COUNT(*) FROM team WHERE owner_id=?2)<20
    AND NOT EXISTS (SELECT 1 FROM team WHERE owner_id=?2 AND phone=?3)`).bind(id, user.id, phoneOr422(v.phone, 'phone'), v.name, now()), 'Энэ дугаар бүртгэлтэй эсвэл 20 хүний хязгаарт хүрсэн байна.')
  if (v.rescue === '1') await rescue(env, user, id)
  return { ok: true }
}
const rescue = (env, user, id) => mustChange(env.DB.prepare('UPDATE team SET rescue=(id=?1) WHERE owner_id=?2 AND EXISTS (SELECT 1 FROM team WHERE id=?1 AND owner_id=?2)').bind(id, user.id))
export async function setRescue({ env, user, params }) { await rescue(env, user, params[0]); return { ok: true } }
export async function removeMember({ env, user, params }) {
  await mustChange(env.DB.prepare('DELETE FROM team WHERE id=? AND owner_id=?').bind(params[0], user.id))
  return { ok: true }
}
export async function saveService({ env, user, body }) {
  const v = validate(body, { service_org: { required: true, max: 120 }, service_phone: { required: true } })
  await env.DB.prepare('UPDATE users SET service_org=?,service_phone=? WHERE id=?').bind(v.service_org, phoneOr422(v.service_phone, 'service_phone'), user.id).run()
  return { ok: true }
}

// ---- Багийн гишүүн
export async function work({ env, user }) {
  const mine = await all(env.DB.prepare('SELECT t.owner_id id,COALESCE(u.org,u.name,\'Байр\') org,u.service_org,u.service_phone FROM team t JOIN users u ON u.id=t.owner_id WHERE t.phone=? ORDER BY t.created_at').bind(user.phone))
  return Promise.all(mine.map(async b => ({
    ...b,
    lifts: await all(env.DB.prepare('SELECT id,name,address,brand,model FROM lifts WHERE user_id=? ORDER BY created_at').bind(b.id)),
    breakdowns: await breakdowns(env, b.id),
    parts: (await all(env.DB.prepare(`SELECT s.id,s.part,s.description,s.qty,s.photos,s.status,s.requested_by,s.fit,s.fit_by,s.fit_note,s.created_at,s.total,s.discount,s.admin_note,l.name lift FROM stock_requests s JOIN lifts l ON l.id=s.lift_id WHERE s.user_id=? ORDER BY s.created_at DESC LIMIT 30`).bind(b.id))).map(parse)
  })))
}
// Лифтээр нь дамжуулан гишүүнчлэлийг шалгана.
async function member(env, user, liftId) {
  const m = await env.DB.prepare('SELECT t.owner_id,t.name FROM lifts l JOIN team t ON t.owner_id=l.user_id WHERE l.id=? AND t.phone=?').bind(liftId, user.phone).first()
  if (!m) fail(403, 'Та энэ лифтийн жагсаалтад алга. СӨХ-доо утсаа нэмүүлнэ үү.')
  await rateLimit(env, `work:${user.id}`, 60, 36e5)
  return { owner: m.owner_id, label: `${m.name} · ${user.phone}` }
}
const share = (env, user, owner, ids) => env.DB.prepare('UPDATE files SET shared_with=? WHERE owner_id=? AND id IN (SELECT value FROM json_each(?))').bind(owner, user.id, JSON.stringify(ids))

export async function report({ env, user, body }) {
  const v = validate(body, { lift_id: { required: true, max: 64 }, description: { required: true, max: 1000 }, code: { max: 40 }, photos: { type: 'files', max: 5 } })
  const m = await member(env, user, v.lift_id), files = v.photos || [], id = newId()
  await ownFiles(env, user, files, true)
  await env.DB.batch([
    env.DB.prepare('INSERT INTO breakdowns (id,owner_id,lift_id,reporter,description,code,photos,created_at) VALUES (?,?,?,?,?,?,?,?)').bind(id, m.owner, v.lift_id, m.label, v.description, v.code, JSON.stringify(files), now()),
    share(env, user, m.owner, files)
  ])
  return { id }
}
export async function closeReport({ env, user, params, body }) {
  const v = validate(body, { fix_note: { required: true, max: 1000 } })
  const b = await env.DB.prepare('SELECT lift_id FROM breakdowns WHERE id=?').bind(params[0]).first() || fail(404, 'Дуудлага олдсонгүй.')
  const m = await member(env, user, b.lift_id)
  await mustChange(env.DB.prepare("UPDATE breakdowns SET status='done',fix_note=?,fixed_by=?,done_at=? WHERE id=? AND status='open'").bind(v.fix_note, m.label, now(), params[0]))
  return { ok: true }
}
// Хүсэлт СӨХ-ны нэр дээр үүснэ: үнийг СӨХ хараад төлнө.
export async function requestPart({ env, user, body }) {
  const v = validate(body, { lift_id: { required: true, max: 64 }, part: { max: 120 }, description: { max: 1000 }, qty: { type: 'int', min: 1, max: 9999 }, photos: { required: !body.product_id, type: 'files', max: 5, message: 'Сэлбэгийн зургийг оруулна уу.' }, product_id: {} })
  v.photos ||= []; v.part = await catalogName(env, v.product_id) || v.part
  const m = await member(env, user, v.lift_id), id = newId()
  await ownFiles(env, user, v.photos, true)
  const [org] = await known(env, await env.DB.prepare('SELECT id,org,regno FROM users WHERE id=?').bind(m.owner).first())
  await env.DB.batch([
    env.DB.prepare('INSERT INTO stock_requests (id,user_id,part,description,qty,photos,lift_id,requested_by,created_at,receipt_regno,receipt_org) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(id, m.owner, v.part || 'Нэр тодорхойгүй сэлбэг', v.description || '', v.qty || 1, JSON.stringify(v.photos), v.lift_id, m.label, now(), org?.regno ?? null, org?.org ?? null),
    share(env, user, m.owner, v.photos)
  ])
  return { id }
}
export async function confirmFit({ env, user, params, body }) {
  const v = validate(body, { fit: { required: true, oneOf: ['yes', 'no'] }, fit_note: { max: 500, required: body.fit === 'no' } })
  const s = await env.DB.prepare('SELECT lift_id FROM stock_requests WHERE id=?').bind(params[0]).first() || fail(404, 'Хүсэлт олдсонгүй.')
  const m = await member(env, user, s.lift_id)
  await mustChange(env.DB.prepare("UPDATE stock_requests SET fit=?,fit_by=?,fit_note=? WHERE id=? AND status IN ('waiting_quote','quoted')").bind(v.fit, m.label, v.fit_note, params[0]))
  return { ok: true }
}
// Багийн гишүүн тухайн байрны дуудлага, сэлбэгийн зургийг үзэж болно.
export const teamFile = (env, user, id) => env.DB.prepare(`SELECT 1 FROM team t WHERE t.phone=?1 AND (EXISTS (SELECT 1 FROM stock_requests s WHERE s.user_id=t.owner_id AND s.lift_id IS NOT NULL AND instr(s.photos,?2)>0)
  OR EXISTS (SELECT 1 FROM breakdowns b WHERE b.owner_id=t.owner_id AND instr(b.photos,?2)>0)) LIMIT 1`).bind(user.phone, id).first()
