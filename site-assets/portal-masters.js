// Лифт засдаг хүмүүсийг олох: нээлттэй бүртгэл ба админы залгах жагсаалт
import { api, box, date, E, field, form, list, modal, note, pill, pickPlace, toast } from './portal-ui.js'

const MODE = { self: 'Хувиараа', company: 'Компанид', both: 'Хоёулаа' }
const SOURCE = { site: 'Сайт', facebook: 'Facebook', shop: 'Дэлгүүр', card: 'Нэрийн хуудас', friend: 'Танилаар', admin: 'Өөрсдөө нэмсэн' }
const STATUS = { new: ['Залгах', 'wait'], called: ['Залгасан', ''], interested: ['Сонирхож байгаа', 'wait'], joined: ['Нэгдсэн', 'ok'], no: ['Болсон', 'bad'] }
const link = src => location.href.split('#')[0] + '#master/' + src
const copy = async (text, ok) => { try { await navigator.clipboard.writeText(text); toast(ok) } catch { modal(`<h2>Хуулах</h2><textarea rows="7" readonly>${E(text)}</textarea><button data-act="closePay">Хаах</button>`) } }
const post = src => `Лифт засдаг уу? 🛠️\nБид Монголын лифтний засварчдыг нэгтгэж байна. Сэлбэгийн хэрэгцээ, туршлагаа хэлээрэй, бид залгаж ярилцана.\nБүртгүүлэхэд 30 секунд, үнэгүй:\n${link(src)}`
const fields = `<div class="grid2">${field('Нэр', 'name', { req: true, attrs: 'autocomplete="name"' })}${field('Утас', 'phone', { type: 'tel', req: true, attrs: 'inputmode="numeric" autocomplete="tel"' })}${field('Яаж ажилладаг вэ?', 'mode', { options: [['', 'Сонгоно уу'], ...Object.entries(MODE)] })}${field('Хэдэн жил засаж байна?', 'years', { type: 'number', attrs: 'min="0" max="60"' })}${field('Ямар брэнд засдаг вэ?', 'brands', { ph: 'Жишээ: Hyundai, Sigma' })}${pickPlace('').replace('name="district"', 'name="area"')}</div>`

export const masterPage = state => {
  if (state.arg === 'thanks') return box('Баярлалаа! 🤝', '<p>Бид тантай утсаар холбогдоно.</p><p><b>Лифт засдаг өөр хүн таних уу?</b> Энэ холбоосыг явуулаарай.</p><button data-act="masterShare">Найздаа явуулах</button>')
  return box('🛠️ Лифт засдаг уу?', '<p>Бид лифтний засварчидтай хамтрахыг хүсэж байна. Утсаа үлдээгээрэй, бид залгаж ярилцана. <b>Үнэгүй, 30 секунд.</b></p>'
    + form('master', fields + field('Танд хэн хэлсэн бэ? (заавал биш)', 'referred_by') + '<p class="subtle">Илгээснээр бид тан руу залгахыг зөвшөөрнө. Таны мэдээллийг зөвхөн манай админ харна, хүсвэл устгана.</p>', 'Бүртгүүлэх'))
}
export const mastersAdmin = async () => {
  const r = await api('/admin/masters'), total = r.items.length, fresh = r.items.filter(x => x.status === 'new').length
  return box('Мастер хайх', `<div class="cards"><div class="metric"><span>Олсон</span><strong>${total}</strong></div><div class="metric"><span>Залгах</span><strong>${fresh}</strong></div><div class="metric"><span>Нэгдсэн</span><strong>${r.items.filter(x => x.status === 'joined').length}</strong></div></div>${r.bySource.map(s => `<div class="split"><span>${E(SOURCE[s.source] || s.source)}</span><b>${s.count}${s.joined ? ` · нэгдсэн ${s.joined}` : ''}</b></div>`).join('')}`)
    + box('Холбоос тараах', `<p>Газар бүр өөр холбоостой тул аль нь хүн авчирсныг дээр харна.</p>${['facebook', 'shop', 'card'].map(s => `<div class="listitem"><strong>${SOURCE[s]}</strong><br><button class="secondary small" data-act="masterCopy" data-src="${s}">${s === 'facebook' ? 'Зар хуулах' : 'Холбоос хуулах'}</button> <button class="secondary small" data-act="masterQr" data-src="${s}">QR</button></div>`).join('')}`)
    + box('Залгах жагсаалт', `<details><summary>+ Өөрөө нэмэх</summary>${form('masterAdd', fields, 'Нэмэх')}</details>` + list(r.items, x => `<div class="listitem"><div class="row"><strong>${E(x.name)} · <a href="tel:${E(x.phone)}">${E(x.phone)}</a></strong>${pill(STATUS[x.status])}</div><p>${[MODE[x.mode], x.years != null ? x.years + ' жил' : '', x.brands, x.area].filter(Boolean).map(E).join(' · ')}</p><p class="subtle">${E(SOURCE[x.source] || x.source)}${x.referred_by ? ' · хэлсэн: ' + E(x.referred_by) : ''} · ${date(x.created_at)}</p><details><summary>Дүн бичих</summary>${form('masterReview', field('Төлөв', 'status', { value: x.status, options: Object.entries(STATUS).map(([k, v]) => [k, v[0]]) }) + field('Юу ярьсан бэ?', 'note', { value: x.note, area: true }), 'Хадгалах', { id: x.id })}<button class="secondary small" data-act="masterRemove" data-id="${x.id}">Устгах</button></details></div>`, 'Одоогоор хүн алга. Дээрх зарыг тараагаарай.'))
    + box('Засварчин байж магадгүй худалдан авагчид', '<p>2 ба түүнээс олон СӨХ, ХХК дээр баримт авсан эсвэл өөрийгөө мэргэжлийн гэж бүртгүүлсэн.</p>' + list(r.likely, x => `<div class="listitem split"><span><b>${E(x.name || 'Нэргүй')}</b><br><a href="tel:${E(x.phone)}">${E(x.phone)}</a></span><span>${x.orgs} газар · ${x.purchases} удаа${x.ctype === 'professional' ? '<br>Мэргэжлийн' : ''}</span></div>`, 'Алга.')) + note('Утас, туршлагыг өөрсдөө бичдэг. Ур чадварыг ярилцаж, ажил дээр нь шалгана.')
}
export const masterForms = (state, go) => ({
  async master(v, key) { await api('/masters', 'POST', { ...v, source: state.arg || 'site' }, key); go('master', 'thanks'); return false },
  async masterAdd(v, key) { await api('/admin/masters', 'POST', v, key); return 'Нэмлээ.' },
  async masterReview(v, key, id) { await api('/admin/masters/' + id, 'POST', v, key); return 'Хадгаллаа.' }
})
export const masterActs = refresh => ({
  async masterShare() { const text = post('friend'); if (navigator.share) { try { await navigator.share({ text }) } catch { /* хэрэглэгч болив */ } } else await copy(text, 'Хуулагдлаа. Найздаа илгээгээрэй.') },
  masterCopy: b => copy(b.dataset.src === 'facebook' ? post('facebook') : link(b.dataset.src), 'Хуулагдлаа.'),
  async masterQr(b) { const q = (await import('./qr.js')).default(0, 'M'); q.addData(link(b.dataset.src)); q.make(); modal(`<h2>${SOURCE[b.dataset.src]}: Лифт засдаг уу?</h2><div style="max-width:280px;margin:auto">${q.createSvgTag({ scalable: true })}</div><button class="secondary" data-act="closePay">Хаах</button>`) },
  async masterRemove(b) { if (!confirm('Энэ хүнийг жагсаалтаас бүрмөсөн устгах уу?')) return; await api(`/admin/masters/${b.dataset.id}/remove`, 'POST', {}); toast('Устгалаа.'); await refresh() }
})
