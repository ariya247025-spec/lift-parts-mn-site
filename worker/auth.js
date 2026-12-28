import { fail, hasSms, hmac, isDemo, json, newId, normPhone, now, rateLimit, sha256 } from './lib.js'

const SESSION_MS = 30 * 864e5, OTP_MS = 5 * 6e4
const adminPhones = env => String(env.ADMIN_PHONES || '').split(',').map(normPhone).filter(Boolean)
const secret = env => env.OTP_SECRET || (isDemo(env) ? 'local-demo-only' : fail(503, 'OTP_SECRET тохируулаагүй байна.'))
const cookie = (url, value, age) => `lp_session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${url.protocol === 'https:' ? '; Secure' : ''}`

export async function currentUser(req, env) {
  const token = /(?:^|;\s*)lp_session=([a-f0-9]{64})/.exec(req.headers.get('cookie') || '')?.[1]
  if (!token) return null
  return env.DB.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?').bind(await sha256(token), now()).first()
}

async function sendSms(env, phone, text) {
  const r = await fetch(env.SMS_API_URL, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${env.SMS_API_KEY}` },
    body: JSON.stringify({ to: phone, text })
  })
  if (!r.ok) { console.error('SMS алдаа', r.status); fail(502, 'SMS илгээж чадсангүй. Дахин оролдоно уу.') }
}

export async function requestOtp({ env, body, req, url }) {
  const phone = normPhone(body.phone) || fail(422, 'Утасны дугаараа шалгана уу.', { phone: '8 оронтой дугаар оруулна уу.' })
  if (!hasSms(env) && !isDemo(env)) fail(503, 'SMS үйлчилгээ холбогдоогүй тул одоогоор нэвтрэх боломжгүй байна.')
  const key = secret(env)
  await rateLimit(env, `otp-ip:${req.headers.get('cf-connecting-ip') || 'local'}`, 30, 36e5)
  await rateLimit(env, `otp-minute:${phone}`, isDemo(env) ? 20 : 1, 6e4)
  await rateLimit(env, `otp-hour:${phone}`, isDemo(env) ? 100 : 5, 36e5)
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0')
  await env.DB.prepare(`INSERT INTO otps (phone,code_hash,expires_at,attempts) VALUES (?1,?2,?3,0)
    ON CONFLICT(phone) DO UPDATE SET code_hash=?2, expires_at=?3, attempts=0`).bind(phone, await hmac(key, phone + code), now() + OTP_MS).run()
  if (hasSms(env)) { await sendSms(env, phone, `LIFT PARTS MN нэвтрэх код: ${code}`); return { sent: true } }
  // Демо: ажилтны кодыг зөвхөн локал компьютерт харуулна, эс бөгөөс хэн ч админ болно.
  const local = ['localhost', '127.0.0.1'].includes(url.hostname)
  const known = await env.DB.prepare('SELECT role FROM users WHERE phone=?').bind(phone).first()
  if (!local && (adminPhones(env).includes(phone) || (known && known.role !== 'customer'))) fail(403, 'Ажилтны нэвтрэлт нийтийн демо дээр хаалттай.')
  return { sent: false, demo_code: code }
}

export async function login({ env, body, url }) {
  const phone = normPhone(body.phone) || fail(422, 'Утасны дугаараа шалгана уу.', { phone: '8 оронтой дугаар оруулна уу.' })
  const code = String(body.code ?? '').trim()
  if (!/^\d{6}$/.test(code)) fail(422, '6 оронтой код оруулна уу.', { code: '6 оронтой код оруулна уу.' })
  const row = await env.DB.prepare('UPDATE otps SET attempts=attempts+1 WHERE phone=? AND attempts<5 AND expires_at>? RETURNING code_hash').bind(phone, now()).first()
  if (!row) fail(401, 'Кодын хугацаа дууссан эсвэл олон удаа буруу оруулсан. Шинэ код авна уу.')
  if (row.code_hash !== await hmac(secret(env), phone + code)) fail(401, 'Код буруу байна.')
  const used = await env.DB.prepare('DELETE FROM otps WHERE phone=? AND code_hash=?').bind(phone, row.code_hash).run()
  if (!used.meta.changes) fail(401, 'Код аль хэдийн ашиглагдсан байна.')

  await env.DB.prepare('INSERT INTO users (id,phone,created_at) VALUES (?,?,?) ON CONFLICT(phone) DO NOTHING').bind(newId(), phone, now()).run()
  if (adminPhones(env).includes(phone)) await env.DB.prepare("UPDATE users SET role='admin' WHERE phone=?").bind(phone).run()
  const user = await env.DB.prepare('SELECT id FROM users WHERE phone=?').bind(phone).first()
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('')
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at<?').bind(now()),
    env.DB.prepare('DELETE FROM rate_limits WHERE expires_at<?').bind(now()),
    env.DB.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').bind(await sha256(token), user.id, now() + SESSION_MS)
  ])
  return json({ ok: true }, 200, { 'set-cookie': cookie(url, token, SESSION_MS / 1000) })
}

export async function logout({ req, env, url }) {
  const token = /lp_session=([a-f0-9]{64})/.exec(req.headers.get('cookie') || '')?.[1]
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(token)).run()
  return json({ ok: true }, 200, { 'set-cookie': cookie(url, '', 0) })
}
