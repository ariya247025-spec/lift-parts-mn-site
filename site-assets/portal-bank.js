// Дансаар, нэхэмжлэлээр төлөх: төлбөрийн цонх, хэвлэх нэхэмжлэх, админы баталгаажуулалт
import { api, box, date, E, list, modal, money, pill, toast } from './portal-ui.js'

const KIND = { order: 'Сэлбэг', stock: 'Сэлбэгийн урьдчилгаа', emergency: 'Дуудлагын урьдчилгаа', emergency_final: 'Засварын үлдэгдэл', consult: 'Зөвлөгөө' }
const line = (name, value) => `<div class="split" style="margin:8px 0"><span>${name}<br><b style="font-size:18px">${E(value)}</b></span><button class="secondary small" data-act="copyText" data-text="${E(value)}">Хуулах</button></div>`

export async function bankModal(id) {
  const v = await api('/invoices/' + id)
  modal(`<h2>Дансаар төлөх · ${money(v.amount)}</h2>${line(E(v.seller.bank), v.seller.account)}${line('Хүлээн авагч', v.seller.holder)}${line('Гүйлгээний утга (заавал бичнэ)', v.code)}
    <button data-act="bankSent" data-id="${v.id}">Шилжүүлсэн</button> <button class="secondary" data-act="openInvoice" data-id="${v.id}">Нэхэмжлэх хэвлэх</button> <button class="secondary" data-act="closePay">Хаах</button>
    <p class="subtle">Мөнгө орсныг бид шалгаад баталгаажуулна. Дараа төлөх бол нэхэмжлэхээ аваад хааж болно.</p>`)
}
export async function invoicePage(id) {
  const v = await api('/invoices/' + id), s = v.seller, b = v.buyer
  return `<section class="box"><div class="row"><h2>Нэхэмжлэх № ${E(v.code)}</h2><span>${date(v.created_at)}</span></div>
    <div class="grid2"><div><b>Нэхэмжлэгч</b><p>${E(s.name)}${s.regno ? `<br>РД ${E(s.regno)}` : ''}${s.phone ? `<br>Утас ${E(s.phone)}` : ''}</p></div><div><b>Төлөгч</b><p>${E(b.name || '')}${b.regno ? `${b.name ? '<br>' : ''}РД ${E(b.regno)}` : ''}<br>Утас ${E(b.phone)}</p></div></div>
    ${v.items.map(i => `<div class="split" style="border-bottom:1px solid var(--line);padding:8px 0"><span>${E(i.name)}<br><span class="subtle">${i.qty} × ${money(i.price)}</span></span><b>${money(i.price * i.qty)}</b></div>`).join('')}
    ${v.discount ? `<div class="split" style="padding:8px 0"><span>Бонусоор хассан</span><b>−${money(v.discount)}</b></div>` : ''}${v.kind === 'stock' ? `<div class="split" style="padding:8px 0"><span>Нийт үнэ</span><b>${money(v.total)}</b></div>` : ''}
    <div class="split" style="padding:12px 0"><strong>${v.kind === 'stock' ? 'Урьдчилгаа 50%, төлөх дүн' : 'Төлөх дүн'}</strong><span class="price">${money(v.amount)}</span></div>
    <p><b>${E(s.bank)}</b> · Данс <b>${E(s.account)}</b><br>Хүлээн авагч: <b>${E(s.holder)}</b><br>Гүйлгээний утга: <b>${E(v.code)}</b></p><p class="subtle">Энэ нь төлбөрийн баримт (eBarimt) биш.</p>
    ${v.status === 'paid' ? pill(['Төлөгдсөн', 'ok']) : ''}<div class="noprint"><button data-act="print">🖨️ Хэвлэх / PDF</button></div></section>`
}
export const billWait = b => `<p>${pill(b.transfer_at ? ['Шилжүүлгийг шалгаж байна', 'wait'] : ['Нэхэмжлэх гарсан, төлөгдөөгүй', 'wait'])}</p>`
export const bankAdmin = async () => box('Дансны төлбөр', '<p>Дансны хуулгаасаа гүйлгээний утга, дүнг тулгаад “Мөнгө орсон” дарна. Дармагц захиалга баталгаажна.</p>' + list(await api('/admin/bank'), p => `<div class="listitem"><div class="row"><strong>${money(p.amount)} · ${E(p.code)}</strong>${pill(p.transfer_at ? ['Шилжүүлсэн гэсэн: шалгах', 'wait'] : ['Төлөөгүй', ''])}</div><p>${E(KIND[p.kind])} · ${E(p.customer || '')} · <a href="tel:${E(p.phone)}">${E(p.phone)}</a><br><span class="subtle">${date(p.transfer_at || p.created_at)}</span></p>${paidButton(p.kind, p.ref_id, p.amount)} ${p.transfer_at ? `<button class="secondary small" data-act="bankMissing" data-kind="${p.kind}" data-id="${E(p.ref_id)}">Ороогүй</button> ` : ''}<button class="secondary small" data-page="invoice" data-arg="${p.id}">Нэхэмжлэх</button></div>`, 'Дансаар төлөх нэхэмжлэх алга.'))
export const paidButton = (kind, id, amount) => `<button class="small" data-act="bankPaid" data-kind="${kind}" data-id="${E(id)}" data-amount="${amount}">Мөнгө орсон</button>`

export const bankActs = (refresh, go) => ({
  async copyText(b) { try { await navigator.clipboard.writeText(b.dataset.text); toast('Хуулагдлаа.') } catch { toast(b.dataset.text) } },
  async bankSent(b) { await api(`/payments/${b.dataset.id}/transferred`, 'POST', {}); modal(''); toast('Баярлалаа. Мөнгө орсныг шалгаад баталгаажуулна.'); await refresh() },
  openInvoice(b) { modal(''); go('invoice', b.dataset.id) },
  async bankPaid(b) { if (!confirm(`${money(Number(b.dataset.amount))} дансанд орсон уу? Баталгаажуулбал буцаахгүй.`)) return; await api('/admin/bank', 'POST', { kind: b.dataset.kind, ref_id: b.dataset.id, action: 'paid' }); toast('Төлбөр баталгаажлаа.'); await refresh() },
  async bankMissing(b) { await api('/admin/bank', 'POST', { kind: b.dataset.kind, ref_id: b.dataset.id, action: 'missing' }); toast('Төлөгдөөгүй гэж тэмдэглэлээ.'); await refresh() }
})
