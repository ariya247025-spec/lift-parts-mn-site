// Лифтний нэгдсэн сан: харилцагчийн бүртгэл + ажилтны судалгаа.
import { audit, fail, mustChange, newId, now, settings, validate } from './lib.js'

export const TYPES = ['passenger', 'freight', 'hospital', 'panoramic', 'service', 'escalator', 'other']
const spec = {
  district: { required: true, max: 80 }, address: { required: true, max: 240 }, label: { max: 80 }, brand: { required: true, max: 80 }, model: { max: 80 },
  lift_type: { required: true, oneOf: TYPES }, made_year: { type: 'int', min: 1950, max: 2100 }, floors: { type: 'int', min: 1, max: 200 }, capacity_kg: { type: 'int', min: 50, max: 20000 }, source: { required: true, max: 200 }
}
const COLS = Object.keys(spec)
const insert = (env, user, v) => env.DB.prepare(`INSERT INTO survey_lifts (id,${COLS},created_by,created_at) VALUES (?,${COLS.map(() => '?')},?,?) ON CONFLICT(district,address,label) DO NOTHING`)
  .bind(newId(), ...COLS.map(k => k === 'label' ? v[k] || '' : v[k]), user.id, now())

export async function addSurvey({ env, user, body }) {
  await mustChange(insert(env, user, validate(body, spec)), 'Энэ хаяг, дугаартай лифт санд байна.')
  return { ok: true }
}
// Excel-ээс хуулсан мөрүүд. Нэг ч алдаатай бол юу ч хадгалахгүй.
export async function importSurvey({ env, user, body }) {
  const rows = body.rows
  if (!Array.isArray(rows) || !rows.length || rows.length > 500) fail(422, 'Нэг удаад 1–500 мөр оруулна.')
  const valid = rows.map((r, i) => { try { return validate(r, spec) } catch (e) { return fail(422, `${i + 1}-р мөр: ${Object.entries(e.fields || {}).map(([k, m]) => `${k} — ${m}`).join('; ')}`) } })
  const done = await env.DB.batch(valid.map(v => insert(env, user, v))), added = done.filter(r => r.meta.changes).length
  await audit(env, user, 'survey_import', String(added)).run()
  return { added, skipped: rows.length - added }
}

const UNION = `SELECT 'customer' origin,COALESCE(district,'') district,COALESCE(brand,'') brand,COALESCE(model,'') model,COALESCE(lift_type,'') lift_type,made_year,floors,capacity_kg,status FROM lifts
  UNION ALL SELECT 'survey',district,brand,COALESCE(model,''),lift_type,made_year,floors,capacity_kg,'survey' FROM survey_lifts`
export async function registry({ env }) {
  const group = (col, n) => env.DB.prepare(`SELECT ${col} name,COUNT(*) count FROM (${UNION}) GROUP BY lower(${col}) ORDER BY count DESC LIMIT ${n}`)
  const r = (await env.DB.batch([
    env.DB.prepare(`SELECT COUNT(*) total,COALESCE(SUM(origin='survey'),0) survey,COALESCE(SUM(status='approved'),0) approved FROM (${UNION})`),
    group('brand', 30), group('lift_type', 10), group('district', 40),
    env.DB.prepare(`SELECT CASE WHEN made_year IS NULL THEN '' WHEN made_year<2000 THEN '2000 оноос өмнө' WHEN made_year<2010 THEN '2000–2009' WHEN made_year<2020 THEN '2010–2019' ELSE '2020 оноос хойш' END name,COUNT(*) count FROM (${UNION}) GROUP BY 1 ORDER BY 1`),
    // Аль брэндэд ямар сэлбэг хэрэгтэй байна: худалдан авалт ба үнийн хүсэлт
    env.DB.prepare(`SELECT brand,part,SUM(bought) bought,SUM(asked) asked FROM (
      SELECT COALESCE(l.brand,'') brand,i.name part,i.qty bought,0 asked FROM order_items i JOIN orders o ON o.id=i.order_id LEFT JOIN lifts l ON l.id=o.lift_id WHERE o.status IN ('preparing','shipping','delivered')
      UNION ALL SELECT COALESCE(l.brand,''),s.part,0,s.qty FROM stock_requests s LEFT JOIN lifts l ON l.id=s.lift_id WHERE s.status<>'rejected')
      GROUP BY lower(brand),lower(part) ORDER BY bought+asked DESC LIMIT 50`)
    , env.DB.prepare("SELECT COALESCE(l.brand,'') name,COUNT(*) count FROM breakdowns b JOIN lifts l ON l.id=b.lift_id GROUP BY lower(name) ORDER BY count DESC LIMIT 15")
  ])).map(x => x.results)
  return { broken: r[6], ...r[0][0], target: Number((await settings(env)).registry_target), brands: r[1], types: r[2], districts: r[3], years: r[4], parts: r[5] }
}
export async function exportCsv({ env, user }) {
  const { results } = await env.DB.prepare(UNION).all(), cols = ['origin', 'district', 'brand', 'model', 'lift_type', 'made_year', 'floors', 'capacity_kg', 'status']
  // Excel томьёо болж ажиллахаас сэргийлнэ. Утас, нэр, хаяг оруулахгүй.
  const cell = v => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replaceAll('"', '""')}"` }
  await audit(env, user, 'registry_export', String(results.length)).run()
  return new Response('\ufeff' + [cols, ...results.map(r => cols.map(c => r[c]))].map(r => r.map(cell).join(',')).join('\r\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="lift-san.csv"', 'cache-control': 'no-store' } })
}
