// Байрны баг: СӨХ-ны тохиргоо ба багийн гишүүний дэлгэц
import { api, box, date, E, field, form, list, money, note, photos, pill, STOCK, toast, upload } from './portal-ui.js'

const more = (title, body, open) => `<details ${open ? 'open' : ''}><summary>${title}</summary>${body}</details>`
export const fitPill = r => r.fit ? pill(r.fit === 'yes' ? ['Таарна', 'ok'] : ['Таарахгүй', 'bad']) + `<span class="subtle"> ${E(r.fit_by)}${r.fit_note ? ': ' + E(r.fit_note) : ''}</span>` : ''
const broken = (r, extra = '') => `<div class="listitem"><div class="row"><strong>${E(r.lift)}${r.code ? ' · ' + E(r.code) : ''}</strong>${pill(r.status === 'open' ? ['Засвар хүлээж байна', 'wait'] : ['Засагдсан', 'ok'])}</div><p>${E(r.description)}</p>${photos(r.photos)}<p class="subtle">${date(r.created_at)} · ${E(r.reporter)}</p>${r.fix_note ? note(`<b>Хийсэн ажил:</b> ${E(r.fix_note)}<br>${date(r.done_at)} · ${E(r.fixed_by)}`) : ''}${extra}</div>`

export const teamPages = (state, sos) => ({
  // СӨХ
  async team() {
    const [t, lifts] = await Promise.all([api('/team'), api('/lifts')])
    return box('Гэрээт засварын компани', '<p>Лифт эвдрэхэд лифтчин энэ дугаарт шууд залгана.</p>' + form('service', `<div class="grid2">${field('ХХК-ийн нэр', 'service_org', { value: t.service_org, req: true })}${field('Дуудлагын утас', 'service_phone', { type: 'tel', value: t.service_phone, req: true })}</div>`, 'Хадгалах'))
      + box('Манай баг', '<p>Лифтчин, механик, инженер хэнийг ч нэмж болно. Нэмсэн хүн өөрийн утсаар нэвтэрч дуудлага, сэлбэгийн хүсэлт илгээж, үнийг харна. <b>Төлбөрийг зөвхөн та хийнэ.</b></p>' + list(t.members, m => `<div class="listitem"><div class="row"><span><b>${E(m.name)}</b><br><span class="subtle">${E(m.phone)}</span></span><button class="secondary small" data-act="removeMember" data-id="${m.id}">Хасах</button></div>${m.rescue ? pill(['🆘 Хүн гацвал залгах хүн', 'ok']) : `<button class="linkbtn" data-act="setRescue" data-id="${m.id}">Хүн гацвал энэ хүн рүү залгах</button>`}</div>`, 'Хүн нэмээгүй байна.')
        + more('+ Хүн нэмэх', form('member', `<div class="grid2">${field('Нэр', 'name', { req: true, ph: 'Жишээ: Бат, лифтчин' })}${field('Утас', 'phone', { type: 'tel', req: true })}</div>${field('Хүн гацвал энэ хүн рүү залгах уу?', 'rescue', { value: t.members.some(m => m.rescue) ? '0' : '1', options: [['1', 'Тийм'], ['0', 'Үгүй']] })}`, 'Нэмэх'), !t.members.length))
      + box('Лифтний QR наалт', '<p>Хэвлээд лифтэндээ наана. Багийн гишүүн уншуулахад тухайн лифтийн хуудас нээгдэнэ.</p>' + (lifts.length ? `<div class="links">${lifts.map(l => `<button data-page="qr" data-arg="${l.id}">🔳 ${E(l.name)}</button>`).join('')}</div>` : '<button data-page="profile" data-arg="new">+ Эхлээд лифтээ нэмэх</button>'))
      + box('Эвдрэлийн түүх', list(t.breakdowns, r => broken(r), 'Эвдрэл бүртгэгдээгүй байна.'))
  },
  async qr() {
    const l = (await api('/lifts')).find(x => x.id === state.arg)
    if (!l) return box('Лифт олдсонгүй', '<button data-page="team">Буцах</button>')
    const q = (await import('./qr.js')).default(0, 'M')
    q.addData(location.href.split('#')[0] + '#work/' + l.id); q.make()
    return `<section class="box" style="text-align:center"><h2>${E(l.name)}</h2><p>${E(l.address || '')}</p><div style="max-width:300px;margin:auto">${q.createSvgTag({ scalable: true })}</div><h3>Лифт эвдэрсэн үү? QR-ыг уншуулна уу</h3><p>Хүн гацсан бол шууд лифтчинд эсвэл 101-д залгана уу.<br>Хаалгыг хүчээр бүү онгойлгоорой.</p><button class="noprint" data-act="print">🖨️ Хэвлэх</button> <button class="secondary noprint" data-page="team">Буцах</button></section>`
  },
  // Багийн гишүүн
  async work() {
    const pre = state.prefill, all = await api('/work'), here = state.arg && all.find(b => b.lifts.some(l => l.id === state.arg))
    if (!all.length || (state.arg && !here)) return sos() + box('Та энэ байрны жагсаалтад алга', '<p>СӨХ-ны удирдлагадаа хэлж, утасны дугаараа “Манай баг” хэсэгт нэмүүлнэ үү.</p>')
    return (here ? [here] : all).map(b => {
      const lift = field('Аль лифт', 'lift_id', { value: state.arg || (b.lifts.length === 1 ? b.lifts[0].id : ''), options: [['', 'Сонгоно уу'], ...b.lifts.map(l => [l.id, `${l.name}${l.brand ? ' · ' + l.brand : ''}`])], req: true })
      const act = (r, body) => {
        const l = b.lifts.find(x => x.id === r.lift_id), text = `Лифт эвдэрлээ. ${b.org}, ${[l?.address, r.lift].filter(Boolean).join(', ')}. ${r.description}${r.code ? '. Код: ' + r.code : ''}`
        return r.status === 'open' ? `${b.service_phone ? `<div class="row" style="justify-content:flex-start;margin:8px 0"><a class="linkbtn" href="tel:${b.service_phone}">📞 ${E(b.service_org)}</a><a class="linkbtn" href="sms:${b.service_phone}?body=${encodeURIComponent(text)}">✉️ Мессежээр илгээх</a></div>` : note('СӨХ гэрээт ХХК-ийн утсаа оруулаагүй байна.')}${body}` : ''
      }
      return box(E(b.org), `<p>${b.service_org ? `Гэрээт компани: <b>${E(b.service_org)}</b>` : ''}</p>`, pill(['Манай баг', 'ok'])) + sos(b)
        + box('🔧 Лифт эвдэрсэн', b.lifts.length ? more('Эвдрэл бүртгэх', form('report', `${lift}${field('Юу болсон бэ?', 'description', { area: true, ph: 'Жишээ: 5-р давхарт зогссон, хаалга хаагдахгүй', req: true })}${field('Алдааны код (байвал)', 'code')}${upload('Зураг (заавал биш)', 'photos', { multi: 5 })}`, 'Бүртгэх'), !!state.arg) : '<p>СӨХ лифтээ бүртгээгүй байна.</p>')
        + box('📷 Сэлбэг хэрэгтэй', b.lifts.length ? '<p>Үнэ гармагц та болон СӨХ хоёулаа харна. Төлбөрийг СӨХ хийнэ.</p>' + more('Сэлбэг хүсэх', form('part', `<input type="hidden" name="product_id" value="${E(pre.product_id)}">${lift}${upload('Сэлбэгийн зураг (5 хүртэл)', 'photos', { multi: 5, req: !pre.product_id })}${field('Сэлбэгийн нэр, загвар (мэдвэл)', 'part', { value: pre.part })}${field('Тоо', 'qty', { type: 'number', value: 1, attrs: 'min="1"' })}${field('Тайлбар', 'description')}`, 'Илгээх'), !!pre.part) : '<p>СӨХ лифтээ бүртгээгүй байна.</p>')
        + box('Дуудлага', list(b.breakdowns, r => broken(r, act(r, more('Засагдсан гэж тэмдэглэх', form('closeReport', field('Хийсэн ажил', 'fix_note', { area: true, req: true }), 'Хаах', { id: r.id })))), 'Дуудлага алга.'))
        + box('Сэлбэгийн хүсэлт', list(b.parts, r => `<div class="listitem"><div class="row"><strong>${E(r.part)} × ${r.qty}</strong>${pill(r.status === 'quoted' ? ['СӨХ шийдвэрлэж байна', 'wait'] : STOCK[r.status])}</div><p>${E(r.lift)}${r.description ? ' · ' + E(r.description) : ''}</p>${r.total ? `<p>Бодит үнэ: <b>${money(r.total)}</b></p>${r.admin_note ? note(E(r.admin_note)) : ''}` : ''}${photos(r.photos)}${fitPill(r)}${['waiting_quote', 'quoted'].includes(r.status) ? more(r.fit ? 'Дүгнэлтээ өөрчлөх' : 'Таарах эсэхийг баталгаажуулах', form('fit', field('Энэ лифтэд таарах уу?', 'fit', { value: r.fit, options: [['yes', 'Таарна'], ['no', 'Таарахгүй']] }) + field('Тайлбар (таарахгүй бол заавал)', 'fit_note', { value: r.fit_note }), 'Хадгалах', { id: r.id })) : ''}</div>`, 'Хүсэлт алга.'))
    }).join('')
  }
})
export const teamForms = state => ({
  async service(v, key) { await api('/service', 'PUT', v, key); return 'Хадгалагдлаа.' },
  async member(v, key) { await api('/team', 'POST', v, key); return 'Нэмэгдлээ. Утсаараа нэвтрэхийг нь хэлээрэй.' },
  async report(v, key) { await api('/work/reports', 'POST', v, key); return 'Бүртгэгдлээ. Одоо гэрээт компани руугаа залгаарай.' },
  async part(v, key) { await api('/work/parts', 'POST', v, key); state.prefill = {}; return 'Илгээгдлээ. Үнэ гармагц энд харагдана.' },
  async closeReport(v, key, id) { await api(`/work/reports/${id}/close`, 'POST', v, key); return 'Дуудлага хаагдлаа.' },
  async fit(v, key, id) { await api(`/work/parts/${id}/fit`, 'POST', v, key); return 'Дүгнэлт хадгалагдлаа.' }
})
export const teamActs = refresh => ({ async setRescue(b) { await api(`/team/${b.dataset.id}/rescue`, 'POST', {}); toast('Хадгалагдлаа.'); await refresh() },
  async removeMember(b) { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Итгэлтэй байна уу?'; return } await api(`/team/${b.dataset.id}/remove`, 'POST', {}); toast('Хасагдлаа.'); await refresh() } })
