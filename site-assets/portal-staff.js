// Админ болон инженерийн харагдац. Эрхийг сервер шалгана; энд зөвхөн дэлгэц.
import { api, box, bubbles, CONSULT, CONTRACT, CTYPE, date, E, EMERGENCY, field, fileLink, form, LIFT, list, locate, mapLink, money, note, ORDER, photos, pill, RECEIPT, short, STOCK, upload } from './portal-ui.js'

const LEVEL = { none: 'Заагаагүй', professional: 'Мэргэшсэн инженер', consulting: 'Зөвлөх инженер' }
const who = r => `<p>👤 <b>${E(r.customer || 'Нэргүй')}</b>${r.org ? ' · ' + E(r.org) : ''} · <a href="tel:${E(r.phone)}">${E(r.phone)}</a></p>`
const more = (title, body) => `<details><summary>${title}</summary>${body}</details>`
const yesNo = (name, id) => form(name, field('Шийдвэр', 'approve', { options: [['yes', 'Батлах'], ['no', 'Буцаах']] }) + field('Тайлбар (буцаах бол заавал)', 'note', { area: true }), 'Хадгалах', { id })
const engineers = async () => (await api('/admin/staff')).filter(x => x.role === 'engineer')
const pick = items => field('Инженер', 'engineer_id', { options: [['', items.length ? 'Сонгоно уу' : 'Эхлээд инженер бүртгэнэ үү'], ...items.map(e => [e.id, `${e.name} · ${LEVEL[e.cert_level]}`])], req: true })
const KIND = { order: 'Сэлбэг', stock: 'Нөөцийн урьдчилгаа', emergency: 'Дуудлагын урьдчилгаа', emergency_final: 'Дуудлагын үлдэгдэл', consult: 'Зөвлөгөө' }

export const staffMenu = {
  admin: [['overview', '📊', 'Самбар'], ['a-emergency', '🚨', 'Яаралтай дуудлага'], ['a-orders', '🚚', 'Захиалга'], ['a-stock', '📦', 'Нөөцийн хүсэлт'], ['a-lifts', '🛗', 'Лифт баталгаажуулах'], ['a-chats', '💬', 'Асуулт, чат'], ['a-consults', '🎓', 'Зөвлөгөө'], ['a-contracts', '📄', 'Гэрээ'], ['a-receipts', '🧾', 'Баримт'], ['a-products', '🧰', 'Каталог'], ['a-faults', '🔎', 'Алдааны код'], ['a-legacy', '🗄️', 'Хуучин хүсэлт'], ['a-staff', '👷', 'Инженерүүд'], ['a-settings', '⚙️', 'Тохиргоо']],
  engineer: [['jobs', '📍', 'Миний ажлууд']]
}
export const staffPages = {
  admin: {
    async overview() {
      const [o, s] = await Promise.all([api('/admin/overview'), api('/admin/sales')])
      const real = s.byKind.filter(k => k.provider === 'qpay'), demo = s.byKind.filter(k => k.provider === 'demo'), sum = a => a.reduce((t, k) => t + k.amount, 0)
      const m = [['a-emergency', 'Яаралтай дуудлага', o.emergencies], ['a-orders', 'Хүргэх захиалга', o.orders], ['a-stock', 'Нөөцийн хүсэлт', o.stock], ['a-chats', 'Хариулаагүй асуулт', o.chats], ['a-lifts', 'Батлах лифт', o.lifts], ['a-consults', 'Шинэ зөвлөгөө', o.consults], ['a-contracts', 'Шалгах гэрээ', o.contracts], ['a-receipts', 'Баримтын хүсэлт', o.receipts]]
      return box('Хийх ажил', `<div class="cards">${m.map(([p, t, n]) => `<button class="metric secondary" style="text-align:left;background:${n ? '#fff4bf' : '#fff'}" data-page="${p}"><span>${t}</span><strong>${n}</strong></button>`).join('')}</div>`)
        + box('Сүүлийн 30 хоногийн орлого', `<div class="price">${money(sum(real))}</div>${real.map(k => `<div class="split"><span>${KIND[k.kind]} (${k.count})</span><b>${money(k.amount)}</b></div>`).join('')}${demo.length ? note(`Демо төлбөр (орлогод ороогүй): ${money(sum(demo))}`) : ''}`)
        + box('Төлбөрөө дуусгаагүй захиалга', '<p>Холбогдож тусалбал борлуулалт болох боломжтой захиалгууд.</p>' + list(s.unpaid, r => `<div class="listitem"><div class="row"><strong>${money(r.total)}</strong><span class="subtle">${date(r.created_at)}</span></div>${who(r)}<p>${E(r.items)}</p></div>`, 'Алга.'))
        + box('Хамгийн их зарагдсан', list(s.top, r => `<div class="listitem split"><span>${E(r.name)} × ${r.qty}</span><b>${money(r.amount)}</b></div>`, 'Борлуулалт алга.'))
    },
    async 'a-lifts'() {
      return box('Лифт баталгаажуулах', list(await api('/admin/lifts'), l => `<div class="listitem"><div class="row"><strong>${E(l.name)}</strong>${pill(LIFT[l.status])}</div>${who(l)}<p>${E(l.address)}<br>${E(l.brand)} ${E(l.model)} · Тросс ${l.rope_diameter} мм × ${l.rope_length} м</p>${photos([l.cabinet_file, l.door_file, l.cabin_file])}${l.status === 'pending' ? yesNo('aLift', l.id) : ''}</div>`, 'Хүсэлт алга.'))
    },
    async 'a-orders'() {
      return box('Захиалга, хүргэлт', list(await api('/admin/orders'), o => `<div class="listitem"><div class="row"><strong>${short(o.id)} · ${money(o.total)}</strong>${pill(ORDER[o.status])}</div>${who(o)}<p>${o.items.map(i => `${E(i.name)} × ${i.qty}`).join(', ')}<br>📍 ${E(o.address)}</p>${['preparing', 'shipping'].includes(o.status) ? form('aOrder', field('Төлөв', 'status', { value: o.status, options: Object.entries(ORDER).filter(([k]) => k !== 'awaiting_payment').map(([k, v]) => [k, v[0]]) }) + field('Харилцагчид харагдах тайлбар', 'delivery_note', { value: o.delivery_note }), 'Шинэчлэх', { id: o.id }) : ''}</div>`, 'Төлөгдсөн захиалга алга.') + note('Цуцалсан захиалгын буцаан олголтыг QPay/банкаар тусад нь хийнэ.'))
    },
    async 'a-stock'() {
      const d = await api('/admin/stock')
      return box('Эрэлт (төлбөргүй хүсэлт)', '<p>Зөвхөн админд харагдана.</p>' + list(d.demand, r => `<div class="listitem split"><span>${E(r.part)}</span><b>${r.requests} хүсэлт · ${r.qty} ш</b></div>`, 'Өгөгдөл алга.'))
        + box('Нөөцийн хүсэлт', list(d.items, r => `<div class="listitem"><div class="row"><strong>${E(r.part)} × ${r.qty}</strong>${pill(STOCK[r.status])}</div>${who(r)}<p>${E(r.description)}</p>${photos(r.photos)}${r.total ? `<p>Нийт ${money(r.total)} · 50%: ${money(r.deposit)}</p>` : ''}${r.status === 'waiting_quote' ? form('aStock', field('Үйлдэл', 'action', { options: [['quote', 'Үнэ баталж илгээх'], ['reject', 'Боломжгүй гэж хариулах']] }) + field('Нэгжийн үнэ (₮)', 'unit_price', { type: 'number' }) + field('Тайлбар', 'note'), 'Илгээх', { id: r.id }) : ''}${r.status === 'reserved' ? form('aStock', '<input type="hidden" name="action" value="issue">', 'Үлдэгдлийг авч олгосон', { id: r.id }) : ''}</div>`, 'Хүсэлт алга.'))
    },
    async 'a-emergency'() {
      const [items, eng] = await Promise.all([api('/admin/emergencies'), engineers()])
      const act = (r, a, body, btn, cl) => form('aEmergency', `<input type="hidden" name="action" value="${a}">${body}`, btn, { id: r.id, cl })
      return box('Яаралтай дуудлага', list(items, r => `<div class="listitem"><div class="row"><strong>${short(r.id)} · ${E(r.brand)} ${E(r.code)}</strong>${pill(EMERGENCY[r.status])}</div>${who(r)}<p>${E(r.description)}<br>📍 ${E(r.address)}</p>${mapLink(r.lat, r.lng, 'Дуудлагын байршил')}
        ${r.engineer ? `<p>👷 <b>${E(r.engineer)}</b>${r.eng_loc_at ? ` · Очих хугацаа: <b>${r.eta_minutes} мин</b> (${date(r.eng_loc_at)}) ${mapLink(r.eng_lat, r.eng_lng, 'Инженерийн байршил')}` : ' · Байршил ирээгүй'}</p>` : ''}${r.customer_note ? `<p class="subtle">Харилцагчид: ${E(r.customer_note)}</p>` : ''}
        ${r.report ? `<h3>Тайлан</h3><p class="pre">${E(r.report)}</p>${photos(r.report_files)}` : ''}${r.rating ? `<p>Үнэлгээ: ${'★'.repeat(r.rating)} ${E(r.rating_comment)}</p>` : ''}${r.final_total !== null ? `<p>Эцсийн дүн: ${money(r.final_total)}${r.final_total > r.deposit ? (r.final_paid ? ' · үлдэгдэл төлсөн' : ' · үлдэгдэл хүлээж байна') : ''}</p>` : ''}
        ${r.status === 'new' ? act(r, 'confirm', '', 'Холбогдож баталгаажуулсан') : ''}${['confirmed', 'assigned'].includes(r.status) ? act(r, 'assign', pick(eng), r.engineer ? 'Инженер солих' : 'Хуваарилах') : ''}${['reported', 'closed'].includes(r.status) && r.final_total === null ? act(r, 'final', field('Эцсийн нийт дүн (₮), урьдчилгаа орсон', 'final_total', { type: 'number', req: true }), 'Эцсийн төлбөр тооцох') : ''}
        ${r.status !== 'cancelled' ? more('Харилцагчид харагдах мэдээлэл', act(r, 'note', field('Тайлбар', 'note', { value: r.customer_note, ph: 'Жишээ: Инженер 20 минутын дараа очно' }), 'Шинэчлэх')) : ''}${['new', 'confirmed', 'assigned'].includes(r.status) ? more('Цуцлах', act(r, 'cancel', field('Шалтгаан', 'note', { req: true }), 'Дуудлага цуцлах', 'secondary') + '<p class="subtle">Буцаан олголтыг тусад нь хийнэ.</p>') : ''}</div>`, 'Төлөгдсөн дуудлага алга.'))
    },
    async 'a-consults'() {
      const [items, eng] = await Promise.all([api('/admin/consults'), engineers()])
      return box('Төлбөртэй зөвлөгөө', list(items, r => `<div class="listitem"><div class="row"><strong>${CTYPE[r.type]}</strong>${pill(CONSULT[r.status])}</div>${who(r)}<p class="pre">${E(r.description)}</p>${r.engineer ? `<p>👷 ${E(r.engineer)}${r.total ? ` · ${r.hours} цаг · ${money(r.total)}` : ''}</p>` : ''}${r.conclusion ? `<p class="pre">${E(r.conclusion)}</p>` : ''}${['new', 'assigned'].includes(r.status) ? form('aConsult', pick(eng), 'Хуваарилах', { id: r.id }) : ''}</div>`, 'Хүсэлт алга.'))
    },
    async 'a-chats'(id) {
      if (id) return box('Харилцагчийн асуулт', `<button class="secondary small" data-page="a-chats">← Буцах</button><div class="chat" id="chat" style="margin-top:12px">${bubbles(await api('/admin/chats/' + id), true)}</div>` + form('aReply', field('Хариулт', 'text', { area: true, req: true }), 'Хариулах', { id }))
      return box('Асуулт, чат', list(await api('/admin/chats'), r => `<div class="listitem"><div class="row"><div>${who(r)}</div>${r.from_staff ? pill(['Хариулсан', 'ok']) : pill(['Хариу хүлээж байна', 'wait'])}</div><p>${E(r.last.slice(0, 200))}</p><button class="small" data-page="a-chats" data-arg="${r.user_id}">Нээх</button></div>`, 'Асуулт алга.'))
    },
    async 'a-contracts'() {
      return box('Гэрээ', list(await api('/admin/contracts'), r => `<div class="listitem"><div class="row"><strong>${date(r.updated_at)}</strong>${pill(CONTRACT[r.status])}</div>${who(r)}<div class="thumbs">${fileLink(r.appoint_file, 'Лифтчин томилсон')}${fileLink(r.license_file, 'Үнэмлэх')}${fileLink(r.hoa_file, 'СӨХ гэрчилгээ')}${fileLink(r.director_file, 'Захирал томилсон')}${fileLink(r.signed_file, 'Гарын үсэгтэй скан')}</div>${r.status === 'signed_uploaded' ? yesNo('aContract', r.user_id) : ''}</div>`, 'Гэрээ алга.'))
    },
    async 'a-receipts'() {
      return box('Баримтын хүсэлт', note('eBarimt API холбогдоогүй. Баримтыг өөрийн eBarimt системээс олгоод, гарсан ДДТД-г энд бүртгэнэ.') + list(await api('/admin/receipts'), r => `<div class="listitem"><div class="row"><strong>${money(r.amount)} · ${E(r.paid_on)}</strong>${pill(RECEIPT[r.status])}</div>${who(r)}<p>РД ${E(r.regno)} · Гүйлгээ ${E(r.txn)}${r.ebarimt_no ? ' · ДДТД ' + E(r.ebarimt_no) : ''}</p>${fileLink(r.statement_file, 'Дансны хуулга')}${r.status === 'submitted' ? form('aReceipt', field('Шийдвэр', 'action', { options: [['match', 'Гүйлгээ таарсан'], ['reject', 'Татгалзах']] }) + field('Тайлбар (татгалзвал заавал)', 'note'), 'Хадгалах', { id: r.id }) : ''}${r.status === 'matched' ? form('aReceipt', '<input type="hidden" name="action" value="issue">' + field('eBarimt ДДТД', 'ebarimt_no', { attrs: 'inputmode="numeric"', req: true }), 'Олгосон гэж бүртгэх', { id: r.id }) : ''}</div>`, 'Хүсэлт алга.'))
    },
    async 'a-products'() {
      const f = p => form('aProduct', `<input type="hidden" name="id" value="${E(p.id)}">${field('Нэр', 'name', { value: p.name, req: true })}${field('Тайлбар', 'description', { value: p.description, area: true })}${field('Тохирох брэнд, загвар (таслалаар)', 'brands', { value: p.brands, hint: 'Үүгээр харилцагчийн лифтэд тохирох санал гарна' })}${field('Үнэ (₮)', 'price', { type: 'number', value: p.price, hint: 'Хоосон бол “Үнийн санал”' })}${field('Харагдах', 'active', { value: p.active ?? 1, options: [['1', 'Тийм'], ['0', 'Нуух']] })}${upload('Зураг', 'photo_file')}`, 'Хадгалах')
      return box('Каталог', more('+ Шинэ бараа', f({})) + list(await api('/admin/products'), p => more(`${p.active ? '' : '🚫 '}${E(p.name)} · ${p.price ? money(p.price) : 'Үнийн санал'}`, f(p)), 'Бараа алга.'))
    },
    async 'a-faults'() {
      return box('Алдааны кодын сан', note('Зөвхөн үйлдвэрлэгчийн гарын авлагаас шалгасан мэдээлэл оруулна. Ижил брэнд, код байвал шинэчилнэ.') + form('aFault', `<div class="grid2">${field('Брэнд / контроллер', 'brand', { req: true })}${field('Код', 'code', { req: true })}</div>${field('Кодын тайлбар', 'description', { area: true, req: true })}${field('Гарын авлага дахь арга хэмжээ', 'action', { area: true, req: true })}${field('Эх сурвалж (гарын авлага, хуудас)', 'source', { req: true })}`, 'Хадгалах'))
        + box('Бүртгэлтэй код', list(await api('/admin/faults'), r => more(`${E(r.brand)} · ${E(r.code)}`, `<p class="pre">${E(r.description)}</p><p class="pre">${E(r.action)}</p><p class="subtle">${E(r.source)}</p>`), 'Код оруулаагүй байна.'))
    },
    async 'a-legacy'() {
      return box('Хуучин аппын нөөцийн хүсэлт', list(await api('/admin/reserves'), r => `<div class="listitem"><strong>${E(r.part)} ${E(r.code)} × ${r.qty}</strong>${who({ customer: r.customer, org: r.organization, phone: r.phone })}<p>${E(r.lift)} · ${E(r.brand)} · ${E(r.created_at.slice(0, 10))}</p><div class="thumbs">${r.images.map(s => `<img src="${E(s)}" alt="Сэлбэгийн зураг">`).join('')}</div>${form('aLegacy', `<div class="grid2">${field('Төлөв', 'status', { value: r.status, options: ['Шинэ хүсэлт', 'Захиалахаар', 'Агуулахад бэлэн', 'Олгосон'].map(s => [s, s]) })}${field('Агуулахын үлдэгдэл', 'stock', { type: 'number', value: r.stock })}</div>`, 'Шинэчлэх', { id: r.id })}</div>`, 'Хуучин хүсэлт алга.'))
    },
    async 'a-staff'() {
      return box('Инженер нэмэх, засах', form('aStaff', `<div class="grid2">${field('Утас', 'phone', { type: 'tel', req: true })}${field('Нэр', 'name', { req: true })}${field('Эрхийн зэрэг', 'cert_level', { options: Object.entries(LEVEL) })}${field('Гэрчилгээний дугаар', 'cert_no')}</div>`, 'Хадгалах') + '<p class="subtle">Энэ дугаараар OTP авч нэвтрэхэд инженерийн харагдац нээгдэнэ. Эрхийн бодит баталгааг компани өөрөө шалгана.</p>')
        + box('Ажилтнууд', list(await api('/admin/staff'), s => `<div class="listitem split"><span><b>${E(s.name || 'Админ')}</b> · ${E(s.phone)}</span><span class="pill">${s.role === 'admin' ? 'Админ' : LEVEL[s.cert_level]}</span></div>`, 'Алга.'))
    },
    async 'a-settings'() {
      const s = await api('/admin/settings')
      return box('Тохиргоо', form('aSettings', `<div class="grid2">${field('Дуудлагын урьдчилгаа (₮)', 'emergency_deposit', { type: 'number', value: s.emergency_deposit, req: true })}${field('Зөвлөгөөний тариф (₮/цаг)', 'consult_rate', { type: 'number', value: s.consult_rate, req: true })}${field('Лифт бүртгэлийн бонус (₮)', 'lift_bonus', { type: 'number', value: s.lift_bonus, req: true })}${field('Зөвлөгөө өгөх доод эрх', 'consult_min_level', { value: s.consult_min_level, options: Object.entries(LEVEL) })}</div>${field('Зөвлөгөөний эрх зүйн анхааруулга', 'consult_notice', { area: true, value: s.consult_notice, req: true })}${field('Гэрээнд шаардах талбар', 'contract_required_fields', { value: s.contract_required_fields, hint: 'name, phone, email, org, regno', req: true })}${field('Гэрээний эх загвар', 'contract_template', { area: true, value: s.contract_template, attrs: 'style="min-height:320px"', hint: '{{name}} {{phone}} {{email}} {{org}} {{regno}} {{date}} {{lifts}}', req: true })}`, 'Хадгалах'))
    }
  },
  engineer: {
    async jobs() {
      const d = await api('/engineer/jobs')
      return box('Дуудлага', list(d.emergencies, r => `<div class="listitem"><div class="row"><strong>${short(r.id)} · ${E(r.brand)} ${E(r.code)}</strong>${pill(EMERGENCY[r.status])}</div>${who(r)}<p>${E(r.description)}<br>📍 ${E(r.address)}</p>${mapLink(r.lat, r.lng, 'Газрын зураг')}
        ${['assigned', 'enroute'].includes(r.status) ? form('eLocation', field('Очих хугацаа (минут)', 'eta_minutes', { type: 'number', value: r.eta_minutes, req: true }), '📍 Байршил, хугацаа илгээх', { id: r.id }) + '<br>' + form('eArrive', '', 'Газар дээр ирсэн', { id: r.id, cl: 'secondary' }) : ''}
        ${r.status === 'working' ? form('eReport', field('Ажлын тайлан', 'report', { area: true, ph: 'Шалтгаан, хийсэн ажил, зөвлөмж', req: true }) + upload('Тайлангийн зураг (10 хүртэл)', 'files', { multi: 10, req: true }), 'Тайлан илгээх', { id: r.id }) : ''}${r.report ? `<p class="pre">${E(r.report)}</p>${photos(r.report_files)}` : ''}${r.rating ? `<p>Үнэлгээ: ${'★'.repeat(r.rating)}</p>` : ''}</div>`, 'Хуваарилсан дуудлага алга.'))
        + box('Зөвлөгөө', list(d.consults, r => `<div class="listitem"><div class="row"><strong>${CTYPE[r.type]}</strong>${pill(CONSULT[r.status])}</div>${who(r)}<p class="pre">${E(r.description)}</p>${r.total ? `<p>${r.hours} цаг · ${money(r.total)}</p>` : ''}${r.status === 'assigned' ? form('eConsult', '<input type="hidden" name="action" value="quote">' + field('Шаардлагатай цаг', 'hours', { type: 'number', attrs: 'step="0.5" min="0.5"', hint: `Тариф: ${money(d.rate)}/цаг`, req: true }) + field('Тайлбар', 'note', { area: true }), 'Үнийн санал илгээх', { id: r.id }) : ''}${r.status === 'in_progress' ? form('eConsult', '<input type="hidden" name="action" value="finish">' + field('Дүгнэлт', 'conclusion', { area: true, req: true }), 'Зөвлөгөө дуусгах', { id: r.id }) : ''}</div>`, 'Хуваарилсан зөвлөгөө алга.'))
    }
  }
}

const post = (path, msg = 'Хадгаллаа.') => async (v, key, id) => { await api(path + (id ? '/' + id : ''), 'POST', v, key); return msg }
export const staffForms = {
  aLift: post('/admin/lifts'), aOrder: post('/admin/orders'), aStock: post('/admin/stock'), aEmergency: post('/admin/emergencies'), aConsult: post('/admin/consults', 'Хуваариллаа.'),
  aReply: post('/admin/chats', 'Хариулт илгээлээ.'), aContract: post('/admin/contracts'), aReceipt: post('/admin/receipts'), aProduct: post('/admin/products'), aFault: post('/admin/faults'), aStaff: post('/admin/staff'),
  async aSettings(v) { await api('/admin/settings', 'PUT', v); return 'Хадгаллаа.' },
  async aLegacy(v, _k, id) { await api('/admin/reserves/' + id, 'PATCH', { status: v.status, stock: Number(v.stock) }); return 'Хадгаллаа.' },
  async eLocation(v, key, id) { const c = await locate(); await api('/engineer/emergencies/' + id, 'POST', { action: 'location', lat: c.latitude, lng: c.longitude, eta_minutes: v.eta_minutes }, key); return 'Байршил илгээлээ.' },
  async eArrive(_v, key, id) { await api('/engineer/emergencies/' + id, 'POST', { action: 'arrive' }, key); return 'Төлөв шинэчлэгдлээ.' },
  async eReport(v, key, id) { await api('/engineer/emergencies/' + id, 'POST', { ...v, action: 'report' }, key); return 'Тайлан илгээлээ.' },
  eConsult: post('/engineer/consults')
}
