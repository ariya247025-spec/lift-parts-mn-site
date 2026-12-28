// Дэлгэцийн нийтлэг хэрэгслүүд
export const $ = s => document.querySelector(s)
export const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
export const money = n => Number(n || 0).toLocaleString('en-US') + '₮'
export const date = t => { const d = new Date(t + 8 * 36e5).toISOString(); return d.slice(0, 10).replaceAll('-', '.') + ' ' + d.slice(11, 16) }
export const short = id => '#' + String(id).slice(0, 8).toUpperCase()
export const pill = ([text, cl]) => `<span class="pill ${cl || ''}">${E(text)}</span>`
export const box = (title, body, side = '') => `<section class="box"><div class="row"><h2>${title}</h2>${side}</div>${body}</section>`
export const note = t => `<div class="note">${t}</div>`
export const empty = t => `<div class="listitem"><p style="margin:0">${t}</p></div>`
export const list = (items, fn, none) => items.length ? `<div class="list">${items.map(fn).join('')}</div>` : empty(none)

export async function api(path, method = 'GET', body, key) {
  let r
  try {
    r = await fetch('/api' + path, { method, headers: { ...(body && { 'content-type': 'application/json' }), ...(key && { 'idempotency-key': key }) }, body: body && JSON.stringify(body) })
  } catch { throw Object.assign(new Error('Сүлжээ тасарсан байна. Холболтоо шалгаад дахин оролдоно уу.'), { status: 0 }) }
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(data.error || 'Алдаа гарлаа.'), { status: r.status, fields: data.fields })
  return data
}
export function toast(text) {
  document.querySelectorAll('.toast').forEach(x => x.remove())
  const t = document.createElement('div')
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = text
  document.body.append(t); setTimeout(() => t.remove(), 3500)
}

let uid = 0
export function field(label, name, { value = '', type = 'text', ph = '', attrs = '', options, area, hint, req } = {}) {
  const id = 'f' + ++uid, a = `id="${id}" name="${name}" ${attrs} ${req ? 'required' : ''}`
  const input = options ? `<select ${a}>${options.map(([v, t]) => `<option value="${E(v)}" ${String(value ?? '') === String(v) ? 'selected' : ''}>${E(t)}</option>`).join('')}</select>`
    : area ? `<textarea ${a} placeholder="${E(ph)}">${E(value)}</textarea>` : `<input ${a} type="${type}" value="${E(value)}" placeholder="${E(ph)}">`
  return `<div class="field"><label for="${id}">${label}${req ? ' *' : ''}</label>${input}${hint ? `<div class="subtle">${hint}</div>` : ''}</div>`
}
export const photos = ids => ids.filter(Boolean).length ? `<div class="thumbs">${ids.filter(Boolean).map(i => `<a href="/api/files/${i}" target="_blank" rel="noopener"><img src="/api/files/${i}" alt="Хавсаргасан зураг" loading="lazy"></a>`).join('')}</div>` : ''
export const fileLink = (id, text) => id ? `<a class="linkbtn" href="/api/files/${id}" target="_blank" rel="noopener">📎 ${E(text)}</a>` : ''
export function upload(label, name, { value = '', multi, docs, statement, req } = {}) {
  const accept = statement ? '.pdf,.csv,.xlsx' : docs ? 'image/*,.pdf' : 'image/*'
  return `<div class="field"><label class="upload">📷 ${label}${req ? ' *' : ''}<br><span>${accept.startsWith('image') ? 'Зураг авах / сонгох' : 'Файл сонгох'}</span><input type="file" accept="${accept}" ${multi ? 'multiple' : ''} data-upload="${name}"></label><input type="hidden" name="${name}" value="${E(value || '')}" ${multi ? `data-multi="${multi}"` : ''}><div class="thumbs" data-preview="${name}">${value ? (docs || statement ? '<span class="pill ok">Файл хавсаргасан</span>' : `<img src="/api/files/${value}" alt="${E(label)}">`) : ''}</div></div>`
}
export const form = (name, body, button, { id = '', cl = '' } = {}) => `<form data-form="${name}" data-id="${E(id)}" novalidate>${body}<div class="formmsg" role="alert"></div><button class="${cl}">${button}</button></form>`

async function shrink(file) {
  if (!file.type.startsWith('image/')) return file
  try {
    const im = await createImageBitmap(file), c = document.createElement('canvas'), s = Math.min(1, 1600 / Math.max(im.width, im.height))
    c.width = im.width * s; c.height = im.height * s
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); im.close()
    return await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.85))
  } catch { throw new Error('Зураг уншиж чадсангүй. JPG эсвэл PNG сонгоно уу.') }
}
export async function sendFile(file) {
  const blob = await shrink(file)
  let r
  try { r = await fetch('/api/files?name=' + encodeURIComponent(file.name || 'photo.jpg'), { method: 'POST', body: blob }) } catch { throw new Error('Сүлжээ тасарсан байна. Файлаа дахин сонгоно уу.') }
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || 'Файл оруулж чадсангүй.')
  return d
}
async function onUpload(input) {
  const f = input.form, name = input.dataset.upload, hidden = f.elements[name], out = f.querySelector(`[data-preview="${name}"]`), multi = Number(hidden.dataset.multi || 0)
  const files = [...input.files].slice(0, multi || 1), button = f.querySelector('button:not([type=button])')
  if (!files.length) return
  f.dataset.uploading = Number(f.dataset.uploading || 0) + 1; button.disabled = true
  out.innerHTML = '<span class="pill wait">Оруулж байна…</span>'
  try {
    const done = []
    for (const x of files) done.push(await sendFile(x))
    hidden.value = done.map(d => d.id).join(',')
    out.innerHTML = done.map(d => d.mime.startsWith('image/') ? `<img src="/api/files/${d.id}" alt="${E(d.name)}">` : `<span class="pill ok">✓ ${E(d.name)}</span>`).join('')
  } catch (e) { hidden.value = ''; out.innerHTML = `<div class="err">${E(e.message)}</div>` }
  finally { f.dataset.uploading = Number(f.dataset.uploading) - 1; if (f.dataset.uploading === '0') button.disabled = false; delete f.dataset.key }
}

export const values = f => {
  const v = Object.fromEntries(new FormData(f))
  f.querySelectorAll('[data-multi]').forEach(i => { v[i.name] = i.value ? i.value.split(',') : [] })
  return v
}
async function onSubmit(f, handlers, after) {
  const button = f.querySelector('button:not([type=button])'), msg = f.querySelector('.formmsg')
  if (button.disabled) return
  const text = button.textContent
  f.querySelectorAll('.err').forEach(x => x.remove()); msg.innerHTML = ''
  button.disabled = true; button.textContent = 'Түр хүлээнэ үү…'
  f.dataset.key ||= crypto.randomUUID()
  try {
    const out = await handlers[f.dataset.form](values(f), f.dataset.key, f.dataset.id, f)
    delete f.dataset.key
    if (typeof out === 'string') toast(out)
    await after(out)
  } catch (e) {
    for (const [k, m] of Object.entries(e.fields || {})) {
      const el = f.elements[k]
      ;(el?.closest?.('.field') || msg).insertAdjacentHTML('beforeend', `<div class="err">${E(m)}</div>`)
    }
    msg.insertAdjacentHTML('afterbegin', `<div class="formerr">${E(e.message)}</div>`)
    ;(f.querySelector('.field .err') || msg).scrollIntoView({ block: 'center' })
  } finally { button.disabled = false; button.textContent = text }
}
export function bind(forms, acts, go, after) {
  document.addEventListener('submit', e => { const f = e.target.closest('[data-form]'); if (f) { e.preventDefault(); onSubmit(f, forms, after) } })
  document.addEventListener('input', e => { const f = e.target.closest('[data-form]'); if (f) delete f.dataset.key })
  document.addEventListener('change', e => { if (e.target.matches('[data-upload]')) onUpload(e.target); if (e.target.matches('[data-change]')) acts[e.target.dataset.change](e.target) })
  document.addEventListener('click', async e => {
    const p = e.target.closest('[data-page]'), a = e.target.closest('[data-act]')
    if (p) return go(p.dataset.page, p.dataset.arg)
    if (!a || a.disabled) return
    a.disabled = true
    try { await acts[a.dataset.act](a) } catch (err) { toast(err.message) } finally { a.disabled = false }
  })
}
export function modal(html) { $('#modalbody').innerHTML = html; $('#modal').classList.toggle('show', !!html) }
export const mapLink = (lat, lng, text) => `<a class="linkbtn" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${Number(lat)},${Number(lng)}">🗺️ ${E(text)}</a>`
export const locate = () => new Promise((ok, no) => {
  if (!navigator.geolocation) return no(new Error('Энэ төхөөрөмж байршил тогтоохыг дэмжихгүй байна.'))
  navigator.geolocation.getCurrentPosition(p => ok(p.coords), () => no(new Error('Байршил тогтоож чадсангүй. Хөтчийн байршлын зөвшөөрлийг шалгана уу.')), { enableHighAccuracy: true, timeout: 15000 })
})

export const TYPE = { passenger: 'Зорчигчийн', freight: 'Ачааны', hospital: 'Эмнэлгийн', panoramic: 'Панорам', service: 'Үйлчилгээний (жижиг)', escalator: 'Эскалатор', other: 'Бусад' }
export const BRANDS = ['Hyundai', 'Sigma', 'Otis', 'KONE', 'Mitsubishi', 'Schindler', 'TK Elevator / ThyssenKrupp', 'Fuji', 'FUJISJ', 'Hitachi', 'Toshiba']
export const PLACES = ['Багануур', 'Багахангай', 'Баянгол', 'Баянзүрх', 'Налайх', 'Сонгинохайрхан', 'Сүхбаатар дүүрэг', 'Хан-Уул', 'Чингэлтэй', 'Архангай', 'Баян-Өлгий', 'Баянхонгор', 'Булган', 'Говь-Алтай', 'Говьсүмбэр', 'Дархан-Уул', 'Дорноговь', 'Дорнод', 'Дундговь', 'Завхан', 'Орхон', 'Өвөрхангай', 'Өмнөговь', 'Сүхбаатар аймаг', 'Сэлэнгэ', 'Төв', 'Увс', 'Ховд', 'Хөвсгөл', 'Хэнтий']
export const pickType = v => field('Лифтний төрөл', 'lift_type', { value: v, options: [['', 'Сонгоно уу'], ...Object.entries(TYPE)] })
export const pickPlace = v => field('Дүүрэг / аймаг', 'district', { value: v, options: [['', 'Сонгоно уу'], ...PLACES.map(p => [p, p])] })
export const pickBrand = v => field('Брэнд', 'brand', { value: v, attrs: 'list="brands"', ph: 'Сонгох эсвэл бичих' }) + `<datalist id="brands">${BRANDS.map(b => `<option value="${b}">`).join('')}</datalist>`
export const extras = l => field('Үйлдвэрлэсэн он', 'made_year', { type: 'number', value: l.made_year }) + field('Давхрын тоо', 'floors', { type: 'number', value: l.floors }) + field('Даац (кг)', 'capacity_kg', { type: 'number', value: l.capacity_kg })
export const LIFT = { draft: ['Бүртгэл дутуу / илгээгээгүй', ''], pending: ['Админ шалгаж байна', 'wait'], approved: ['Баталгаажсан', 'ok'], rejected: ['Засвар шаардлагатай', 'bad'] }
export const ORDER = { awaiting_payment: ['Төлбөр хүлээж байна', 'wait'], preparing: ['Бэлтгэж байна', 'wait'], shipping: ['Хүргэлтэд гарсан', 'wait'], delivered: ['Хүргэгдсэн', 'ok'], cancelled: ['Цуцлагдсан', 'bad'] }
export const STOCK = { waiting_quote: ['Үнийн санал хүлээж байна', 'wait'], quoted: ['Төлбөр төлж баталгаажуулах', 'wait'], reserved: ['Агуулахад нөөцөлсөн', 'ok'], issued: ['Олгосон', 'ok'], rejected: ['Боломжгүй', 'bad'] }
export const EMERGENCY = { awaiting_payment: ['Төлбөр хүлээж байна', 'wait'], new: ['Админ хүлээн авсан', 'wait'], confirmed: ['Инженер хуваарилж байна', 'wait'], assigned: ['Инженер хуваарилсан', 'wait'], enroute: ['Инженер замд яваа', 'wait'], working: ['Засвар хийж байна', 'wait'], reported: ['Ажил дууссан · үнэлгээ өгнө үү', 'wait'], closed: ['Бүрэн хаагдсан', 'ok'], cancelled: ['Цуцлагдсан', 'bad'] }
export const CONSULT = { new: ['Инженер хуваарилахыг хүлээж байна', 'wait'], assigned: ['Инженер судалж байна', 'wait'], quoted: ['Үнийн санал ирсэн', 'wait'], in_progress: ['Зөвлөгөө эхэлсэн', 'ok'], done: ['Дууссан', 'ok'], cancelled: ['Цуцлагдсан', 'bad'] }
export const CTYPE = { order: 'Шинэ лифт захиалах', handover: 'Шинэ лифт хүлээлцэх', technical: 'Техникийн асуудал' }
export const CONTRACT = { collecting: ['Материал бүрдүүлж байна', 'wait'], signed_uploaded: ['Админ шалгаж байна', 'wait'], valid: ['Хүчин төгөлдөр', 'ok'], rejected: ['Засвар шаардлагатай', 'bad'] }
export const RECEIPT = { submitted: ['Гүйлгээ шалгаж байна', 'wait'], matched: ['Гүйлгээ баталгаажсан · eBarimt хүлээж байна', 'wait'], issued: ['eBarimt олгосон', 'ok'], rejected: ['Татгалзсан', 'bad'] }
export const visual = p => p.photo_file ? `<div class="visual"><img src="/api/files/${p.photo_file}" alt="${E(p.name)}" loading="lazy"></div>`
  : p.sprite ? `<div class="visual"><div class="sprite" role="img" aria-label="${E(p.name)}" style="background-position:${E(p.sprite)}"></div></div>` : '<div class="visual" aria-hidden="true">🧰</div>'
export const bubbles = (m, mineStaff) => m.map(x => `<div class="bubble ${!!x.from_staff === mineStaff ? 'mine' : ''}"><div class="pre">${E(x.text)}</div><div class="subtle">${date(x.created_at)}</div></div>`).join('')
