// Зах зээл, зан төлөвийн судалгаа. Зөвхөн нэгтгэсэн тоо буцаана.
import { now, rateLimit, validate } from './lib.js'

const EVENTS = ['page', 'search', 'search_empty', 'add', 'ask', 'diagnosis', 'diagnosis_empty']
export async function track({ env, req, user, body }) {
  if (user && user.role !== 'customer') return { ok: true } // ажилтны үйлдэл судалгааг гажуудуулна
  const v = validate(body, { sid: { required: true, pattern: /^[a-f0-9-]{36}$/ }, type: { required: true, oneOf: EVENTS }, value: { max: 120 } })
  await rateLimit(env, `event:${req.headers.get('cf-connecting-ip') || 'local'}`, 600, 36e5)
  // Хайлтад санамсаргүй бичсэн утас, регистр, мэйлийг арилгана.
  const value = (v.value || '').replace(/\S+@\S+/g, '…').replace(/[А-ЯЁӨҮа-яёөү]{2}\d{8}/g, '…').replace(/\d[\d\s-]{5,}\d/g, '…')
  await env.DB.prepare('INSERT INTO events (sid,type,value,ctype,created_at) VALUES (?,?,?,?,?)').bind(v.sid, v.type, value, user?.ctype ?? null, now()).run()
  return { ok: true }
}

export async function research({ env, url }) {
  const days = [30, 90, 365].includes(Number(url.searchParams.get('days'))) ? Number(url.searchParams.get('days')) : 30, since = now() - days * 864e5
  const q = (sql, ...a) => env.DB.prepare(sql).bind(...a)
  const top = type => q('SELECT value name,COUNT(DISTINCT sid) count FROM events WHERE type=? AND created_at>? AND value<>\'\' GROUP BY value ORDER BY count DESC,name LIMIT 15', type, since)
  const PAID = "status IN ('preparing','shipping','delivered')"
  const r = (await env.DB.batch([
    q(`SELECT COUNT(DISTINCT sid) visits, COUNT(DISTINCT CASE WHEN type='page' AND value='catalog' THEN sid END) catalog,
      COUNT(DISTINCT CASE WHEN type='add' THEN sid END) carted, COUNT(DISTINCT CASE WHEN type='page' AND value='cart' THEN sid END) cart FROM events WHERE created_at>?`, since),
    q(`SELECT COUNT(*) created, COALESCE(SUM(${PAID}),0) paid, COALESCE(AVG(CASE WHEN ${PAID} THEN total END),0) average FROM orders WHERE created_at>?`, since),
    q(`SELECT COUNT(*) buyers, COALESCE(SUM(n>1),0) repeat FROM (SELECT COUNT(*) n FROM orders WHERE ${PAID} GROUP BY user_id)`),
    top('search'), top('search_empty'), top('add'), top('ask'), top('diagnosis'), top('diagnosis_empty'),
    q(`SELECT strftime('%Y-%m',t/1000+28800,'unixepoch') month,SUM(paid) amount,SUM(paid>0) orders,SUM(req) requests FROM (
      SELECT created_at t,total paid,0 req FROM orders WHERE ${PAID} UNION ALL SELECT created_at,0,qty FROM stock_requests) WHERE t>? GROUP BY month ORDER BY month`, now() - 365 * 864e5),
    q(`SELECT COALESCE(u.ctype,'') name,COUNT(*) count,CAST(AVG(o.total) AS INTEGER) average FROM orders o JOIN users u ON u.id=o.user_id WHERE o.${PAID} AND o.created_at>? GROUP BY u.ctype ORDER BY count DESC`, since)
  ])).map(x => x.results)
  return { days, visits: r[0][0], orders: r[1][0], loyalty: r[2][0], search: r[3], missing: r[4], added: r[5], asked: r[6], codes: r[7], codesMissing: r[8], months: r[9], segments: r[10] }
}
