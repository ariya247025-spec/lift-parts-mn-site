export class HttpError extends Error {
  constructor(status, message, fields) { super(message); this.status = status; this.fields = fields }
}
export const fail = (status, message, fields) => { throw new HttpError(status, message, fields) }
export const now = () => Date.now()
export const newId = () => crypto.randomUUID()
export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } })

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
const enc = new TextEncoder()
export const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)))
export async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)))
}
export const isDemo = env => env.DEMO_MODE === 'true'
export const hasSms = env => !!(env.SMS_API_URL && env.SMS_API_KEY)
export const hasQpay = env => !!(env.QPAY_USERNAME && env.QPAY_PASSWORD && env.QPAY_INVOICE_CODE && env.PUBLIC_URL)

export function normPhone(v) {
  const d = String(v ?? '').replace(/\D/g, '').replace(/^976(?=\d{8}$)/, '')
  return /^[5-9]\d{7}$/.test(d) ? d : null
}
export const normBrand = s => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
export const normCode = s => String(s ?? '').toUpperCase().replace(/\s+/g, '')

// Талбарын шалгалт. Бүх алдааг нэг дор цуглуулж буцаана.
export function validate(body, spec) {
  const out = {}, errors = {}
  for (const [key, r] of Object.entries(spec)) {
    let v = body?.[key]
    if (typeof v === 'string') v = v.trim()
    if (v === undefined || v === null || v === '') {
      if (r.required) errors[key] = r.message || 'Энэ талбарыг бөглөнө үү.'
      else out[key] = null
      continue
    }
    if (r.type === 'int' || r.type === 'number') {
      v = Number(v)
      if (!Number.isFinite(v) || (r.type === 'int' && !Number.isInteger(v)) || v < (r.min ?? -Infinity) || v > (r.max ?? Infinity))
        errors[key] = r.message || `Утга буруу байна${r.min !== undefined ? ` (${r.min}–${r.max ?? '…'})` : ''}.`
    } else if (r.type === 'files') {
      if (!Array.isArray(v) || v.length > r.max || v.some(x => typeof x !== 'string') || (r.required && !v.length)) errors[key] = r.message || `1–${r.max} зураг оруулна уу.`
      else v = [...new Set(v)]
    } else {
      if (typeof v !== 'string') { errors[key] = 'Утга буруу байна.'; continue }
      if (v.length > (r.max ?? 200)) errors[key] = `Хэт урт байна (дээд тал нь ${r.max ?? 200} тэмдэгт).`
      else if (r.oneOf && !r.oneOf.includes(v)) errors[key] = 'Жагсаалтаас сонгоно уу.'
      else if (r.pattern && !r.pattern.test(v)) errors[key] = r.message || 'Хэлбэр буруу байна.'
    }
    out[key] = v
  }
  if (Object.keys(errors).length) fail(422, 'Талбаруудыг шалгана уу.', errors)
  return out
}

export async function rateLimit(env, key, max, ms) {
  const t = now()
  const row = await env.DB.prepare(`INSERT INTO rate_limits (key,count,expires_at) VALUES (?1,1,?2)
    ON CONFLICT(key) DO UPDATE SET count = CASE WHEN expires_at < ?3 THEN 1 ELSE count + 1 END,
    expires_at = CASE WHEN expires_at < ?3 THEN ?2 ELSE expires_at END RETURNING count`).bind(key, t + ms, t).first()
  if (row.count > max) fail(429, 'Хэт олон оролдлого хийлээ. Түр хүлээгээд дахин оролдоно уу.')
}
export async function settings(env) {
  const { results } = await env.DB.prepare('SELECT key,value FROM settings').all()
  return Object.fromEntries(results.map(r => [r.key, r.value]))
}
export const audit = (env, actor, action, ref) =>
  env.DB.prepare('INSERT INTO audit (actor_id,action,ref,created_at) VALUES (?,?,?,?)').bind(actor.id, action, ref ?? null, now())

// Файлыг зөвхөн өөрийн оруулсан хүн хавсаргаж чадна.
export async function ownFiles(env, user, ids, imagesOnly = false) {
  const list = ids.filter(Boolean)
  if (!list.length) return
  const { results } = await env.DB.prepare(`SELECT id,mime FROM files WHERE owner_id=? AND id IN (${list.map(() => '?').join(',')})`).bind(user.id, ...list).all()
  if (results.length !== new Set(list).size) fail(422, 'Хавсаргасан файл олдсонгүй. Дахин оруулна уу.')
  if (imagesOnly && results.some(f => !f.mime.startsWith('image/'))) fail(422, 'Зөвхөн зураг оруулна уу.')
}
// Төлөвийн шилжилт: нөхцөл биелээгүй бол 409.
export async function mustChange(stmt, message = 'Төлөв өөрчлөгдсөн байна. Хуудсаа шинэчилнэ үү.') {
  const r = await stmt.run()
  if (!r.meta.changes) fail(409, message)
}
