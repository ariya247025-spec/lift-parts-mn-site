// Өмнөх worker-ийн нөөцийн API. Замууд, хүснэгт, төлөвийн утга, x-admin-key хэвээр.
import { json } from './lib.js'

function decodeBase64(value) {
  const bin = atob(value), bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}
function encodeBase64(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}
async function adminReserves(env) {
  const result = await env.DB.prepare('SELECT * FROM reserve_requests ORDER BY created_at DESC').all()
  return Promise.all((result.results || []).map(async row => {
    const images = await Promise.all(JSON.parse(row.images || '[]').map(async key => {
      const object = await env.BUCKET.get(key)
      return object ? `data:${object.httpMetadata?.contentType || 'image/jpeg'};base64,${encodeBase64(new Uint8Array(await object.arrayBuffer()))}` : ''
    }))
    return { ...row, images: images.filter(Boolean) }
  }))
}
const statuses = ['Шинэ хүсэлт', 'Захиалахаар', 'Агуулахад бэлэн', 'Олгосон']

// isAdmin: шинэ порталд нэвтэрсэн админ. Хуучин түлхүүр мөн ажиллана.
export async function legacy(request, env, url, isAdmin) {
  const authorized = async () => Boolean(env.ADMIN_KEY && request.headers.get('x-admin-key') === env.ADMIN_KEY) || await isAdmin()
  if (url.pathname === '/api/reserves' && request.method === 'POST') {
    try {
      const body = await request.json()
      if (!body.customer || !body.phone || !body.lift || !body.part || !Number.isInteger(body.qty) || body.qty < 1 || !Array.isArray(body.photos) || body.photos.length !== 3) return json({ error: 'invalid_request' }, 400)
      const id = crypto.randomUUID(), keys = []
      for (let i = 0; i < body.photos.length; i++) {
        const match = /^data:image\/(jpeg|png|webp);base64,([a-zA-Z0-9+/=]+)$/.exec(body.photos[i])
        if (!match) return json({ error: 'invalid_image' }, 400)
        const key = `reserve/${id}/${i + 1}.${match[1] === 'jpeg' ? 'jpg' : match[1]}`
        await env.BUCKET.put(key, decodeBase64(match[2]), { httpMetadata: { contentType: `image/${match[1]}` } })
        keys.push(key)
      }
      await env.DB.prepare("INSERT INTO reserve_requests (id,customer,organization,phone,regno,lift,brand,part,code,qty,images,status,stock,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'Шинэ хүсэлт',0,?)")
        .bind(id, String(body.customer).slice(0, 120), String(body.organization || '').slice(0, 160), String(body.phone).slice(0, 32), String(body.regno || '').slice(0, 32), String(body.lift).slice(0, 160), String(body.brand || '').slice(0, 80), String(body.part).slice(0, 120), String(body.code || '').slice(0, 160), body.qty, JSON.stringify(keys), new Date().toISOString()).run()
      return json({ id, status: 'Шинэ хүсэлт' }, 201)
    } catch { return json({ error: 'save_failed' }, 500) }
  }
  if (url.pathname === '/api/admin/reserves' && request.method === 'GET') {
    if (!await authorized()) return json({ error: 'unauthorized' }, 401)
    try { return json(await adminReserves(env)) } catch { return json({ error: 'read_failed' }, 500) }
  }
  const update = /^\/api\/admin\/reserves\/([a-f0-9-]+)$/i.exec(url.pathname)
  if (update && request.method === 'PATCH') {
    if (!await authorized()) return json({ error: 'unauthorized' }, 401)
    try {
      const body = await request.json()
      if (!statuses.includes(body.status) || !Number.isInteger(body.stock) || body.stock < 0) return json({ error: 'invalid_update' }, 400)
      await env.DB.prepare('UPDATE reserve_requests SET status = ?, stock = ? WHERE id = ?').bind(body.status, body.stock, update[1]).run()
      return json({ ok: true })
    } catch { return json({ error: 'update_failed' }, 500) }
  }
  return null
}
