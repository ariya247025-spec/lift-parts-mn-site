import { $, api, bind, extras, pickBrand, pickPlace, pickType, box, bubbles, CONSULT, CONTRACT, CTYPE, date, E, EMERGENCY, field, fileLink, form, LIFT, list, locate, modal, money, note, ORDER, photos, pill, RECEIPT, sendFile, short, STOCK, toast, upload, visual } from './portal-ui.js'
import { fitPill, teamActs, teamForms, teamPages } from './portal-team.js'
import { bankActs, bankModal, billWait, invoicePage } from './portal-bank.js'
import { masterActs, masterForms, masterPage } from './portal-masters.js'
import { staffForms, staffMenu, staffPages } from './portal-staff.js'

const state = { user: null, stats: null, cfg: {}, page: 'home', arg: null, step: 0, next: null, prefill: {}, code: '' }
let cart = []
try { const c = JSON.parse(localStorage.getItem('lp-cart') || '[]'); if (Array.isArray(c)) cart = c } catch { /* эвдэрсэн сагсыг үл тооно */ }
const saveCart = () => { try { localStorage.setItem('lp-cart', JSON.stringify(cart)) } catch { /* хувийн горим */ } }
const cartCount = () => cart.reduce((s, i) => s + i.qty, 0), cartTotal = () => cart.reduce((s, i) => s + i.qty * i.price, 0)

const menu = [['home', '🏠', 'Нүүр'], ['profile', '👤', 'Миний мэдээлэл'], ['team', '👥', 'Манай баг, QR'], ['catalog', '🧰', 'Сэлбэг худалдан авах'], ['reserve', '📷', 'Сэлбэгийн үнэ асуух'], ['emergency', '🚨', 'Яаралтай засвар'], ['diagnosis', '🔎', 'Алдааны код оношлогоо'], ['consult', '💬', 'Инженерийн зөвлөгөө'], ['contract', '📄', 'Гэрээ байгуулах'], ['receipt', '🧾', 'Төлбөрийн баримт'], ['orders', '🚚', 'Миний захиалга'], ['rewards', '🎁', 'Урамшуулал']]
const tabs = [['home', '🏠', 'Нүүр'], ['catalog', '🧰', 'Сэлбэг'], ['orders', '🚚', 'Захиалга'], ['me', '👤', 'Би']]
const tabOf = p => ({ home: 'home', work: 'home', login: '', catalog: 'catalog', cart: 'catalog', reserve: 'catalog', orders: 'orders', emergency: 'orders' })[p] ?? 'me'
const open = ['home', 'catalog', 'diagnosis', 'login', 'me', 'master']
// Өөрийн лифтгүй, багт нэмэгдсэн хүнд нүүр нь ажлын хуудас.
const worker = () => !!state.stats?.works && !state.stats.lifts
const nextStep = x => x ? `<div class="next">👉 ${x}</div>` : ''
const phoneFmt = p => `${p.slice(0, -4)} ${p.slice(-4)}`

// ---- Нэргүй судалгаа: таб хаахад дугаар нь алга болно; хэрэглэгч унтрааж болно.
let sid
try { sid = sessionStorage.getItem('lp-sid'); if (!sid) sessionStorage.setItem('lp-sid', sid = crypto.randomUUID()) } catch { sid = crypto.randomUUID() }
const researchOff = () => { try { return localStorage.getItem('lp-research') === 'off' } catch { return false } }
const track = (type, value = '') => { if (!researchOff() && (!state.user || state.user.role === 'customer')) api('/events', 'POST', { sid, type, value: String(value).trim().toLowerCase().slice(0, 120) }).catch(() => {}) }
const researchNote = () => { $('#research').innerHTML = `Үйлчилгээгээ сайжруулахын тулд хайлт, үзсэн цэсийг нэргүйгээр тоолдог. <button class="linkbtn" data-act="research">${researchOff() ? 'Зөвшөөрөх' : 'Татгалзах'}</button>` }

function go(page, arg = null) {
  const hash = '#' + page + (arg ? '/' + arg : '')
  if (location.hash === hash) route(); else location.hash = hash
}
function route() { const [p, a] = location.hash.slice(1).split('/'); state.page = p || 'home'; state.arg = a || null; track('page', state.page); render(true) }

// ---- Хуудсууд
const productCard = p => `<article class="product">${visual(p)}<div class="body">${p.why ? `<div>${pill([p.why, 'ok'])}</div>` : ''}<h3>${E(p.name)}</h3><div class="subtle">${E(p.description)}</div>${p.brands ? `<div class="subtle">Тохирох: ${E(p.brands)}</div>` : ''}<div class="price">${p.list_price ? `<s class="subtle">${money(p.list_price)}</s> ` : ''}${p.price ? (p.approx ? '≈ ' : '') + money(p.price) : 'Үнийн санал'}</div>${p.list_price ? '<div>' + pill(['🛠️ Мастерын үнэ', 'ok']) + '</div>' : ''}${p.price && p.approx ? '<div class="subtle">Ойролцоо үнэ. Бодит үнэ өөр байж болно.</div>' : ''}${p.price && !p.approx ? `<button class="small" data-act="add" data-id="${E(p.id)}" data-name="${E(p.name)}" data-price="${p.price}">Сагсанд нэмэх</button>` : `<button class="small secondary" data-act="ask" data-id="${E(p.id)}" data-name="${E(p.name)}">Бодит үнэ авах</button>`}</div></article>`
const cartBar = () => cart.length ? `<div class="cartbar row"><strong>Сагс: ${cartCount()} ш · ${money(cartTotal())}</strong><button data-page="cart">Захиалах →</button></div>` : ''

const telOf = () => (state.cfg.phone || '').replace(/[^+\d]/g, '')
// Гацсан хүнийг байрны лифтчин гаргана. Манай дугаар зөвхөн гэрээт байранд; гэрээгүй хүнийг төлбөр хүлээлгэхгүй.
const trapped = site => {
  const s = state.stats, ph = telOf(), tel = []
  if (site) { if (site.service_phone) tel.push([site.service_phone, E(site.service_org)]) } else {
    if (s?.rescue) tel.push([s.rescue, 'Байрны хариуцсан хүн'])
    if (ph && s?.contracted) tel.push([ph, E(state.cfg.phone)])
  }
  tel.push(['101', 'Онцгой байдал 101'])
  if (ph && !state.user) tel.push([ph, 'Гэрээт байгууламж: ' + E(state.cfg.phone)])
  const lead = site ? 'Гацсан хүнийг зөвхөн сургалтад хамрагдсан хүн журмынхаа дагуу гаргана. Боломжгүй бол шууд залгаарай.' : s?.rescue || s?.contracted ? 'Шууд залгаарай. Урьдчилж төлөх шаардлагагүй.' : 'Эхлээд байрныхаа лифтчинд хэлээрэй. Холбогдохгүй бол аврах албанд залгана уу.'
  return `<section class="sos" id="sos"><h2>🆘 Лифтэнд хүн гацсан уу?</h2><p>${lead}</p>${tel.map(([n, name], i) => `<a class="sosbtn ${i ? 'alt' : ''}" href="tel:${n}">📞 ${name}</a>`).join('')}${state.user && !site && !s.rescue ? '<p><button class="secondary small" data-page="team">+ Хүн гацвал залгах хүнээ нэмэх</button></p>' : ''}<p>${site ? '' : '<b>Хаалгыг хүчээр бүү онгойлгоорой.</b> '}Гацсан хүнтэй ярьж тайвшруулна уу. Утаа, гал, бие муудсан хүн байвал эхлээд 101, 103 руу залгана уу.</p></section>`
}

const masterCard = () => { const m = state.stats?.master; return !m ? '' : m.offer ? box('🤝 Танд зориулсан санал', `<p>Бид тантай хамтран ажиллахыг хүсэж байна. Нийт <b>${money(m.target)}</b>-ийн худалдан авалтаас хойш бүх сэлбэг танд <b>${m.percent}%</b> хямд болно.</p><p class="subtle">Энэ саналыг зөвхөн та харж байна.</p><button data-act="masterAnswer" data-answer="yes">Зөвшөөрөх</button> <button class="secondary" data-act="masterAnswer" data-answer="no">Сонирхохгүй</button>`)
  : box('🛠️ Мастер', m.active ? `<p>Танд <b>мастерын үнэ</b> нээлттэй: бүх сэлбэг <b>${m.percent}%</b> хямд.</p><button class="small" data-page="catalog">Сэлбэг үзэх</button>`
  : `<p>Нийт <b>${money(m.target)}</b>-ийн худалдан авалт хийхэд бүх сэлбэг <b>${m.percent}%</b> хямдарна.</p><div class="progress"><i style="width:${Math.min(100, m.total / m.target * 100)}%"></i></div><p class="subtle">${money(Math.max(0, m.target - m.total))} дутуу</p>`) }
const pages = {
  ...teamPages(state, site => trapped(site)),
  async home() {
    const u = state.user, s = state.stats, [products, jobs] = await Promise.all([api('/products'), s?.works ? api('/work') : []]), items = products.slice(0, 3)
    // Багийн гишүүн ч ижил нүүр харна; байрных нь утас, ажил дээр нь нэмэгдэнэ.
    const site = worker() && jobs.length === 1 ? jobs[0] : undefined
    const work = jobs.length ? box('🔧 Миний хариуцдаг байр', `<div class="links">${jobs.map(j => `<button data-page="work"><span>${E(j.org)}<br><span class="subtle">Эвдрэл бүртгэх, сэлбэг хүсэх${j.breakdowns.some(b => b.status === 'open') ? ' · нээлттэй дуудлагатай' : ''}</span></span></button>`).join('')}</div>`) : ''
    const head = u ? `<div class="cards"><div class="metric"><span>Бүртгэлтэй лифт</span><strong>${s.lifts} / 10</strong></div><div class="metric"><span>Бонусын үлдэгдэл</span><strong>${money(s.bonus)}</strong></div><div class="metric"><span>Идэвхтэй хүсэлт</span><strong>${s.active}</strong></div></div>${!s.approved ? `<section class="box"><div class="row"><div><h2>🎁 ${money(state.cfg.lift_bonus)} бонус авах</h2><p>Лифтээ бүрэн бүртгүүлж, админ баталгаажуулахад нэг удаа олгоно.</p></div><button data-page="profile">${s.lifts ? 'Бүртгэлээ гүйцээх' : 'Лифт бүртгүүлэх'}</button></div></section>` : ''}` : ''
    return trapped(site) + work + masterCard() + (worker() ? '' : head)
      + (items.length ? box(items[0].why ? 'Танд санал болгох сэлбэг' : 'Сэлбэг', `<div class="catalog">${items.map(productCard).join('')}</div>${cartBar()}`, '<button class="secondary small" data-page="catalog">Бүгдийг үзэх</button>') : '')
      + `<section class="box"><div class="links"><button data-page="diagnosis">🔎 Алдааны код шалгах</button><button data-page="consult">💬 Инженерээс асуух</button></div></section>` + (u ? '' : box('Хэрхэн захиалах вэ', ['Сэлбэгээ сонгоно эсвэл зургийг нь илгээнэ', 'Утасны дугаараараа нэвтэрнэ', 'Төлөөд, хүргэлтээ “Захиалга” хэсгээс хянана'].map((t, i) => `<div class="step"><b>${i + 1}</b><div><strong>${t}</strong></div></div>`).join('')))
  },
  login() {
    const s = state.cfg, off = !s.sms && !s.demo
    return (/^(emergency|work)/.test(state.next || '') ? trapped() : '') + `<section class="box" style="max-width:520px"><h2>Нэвтрэх</h2>${off ? note('SMS үйлчилгээ холбогдоогүй тул одоогоор нэвтрэх боломжгүй байна.') : ''}
    <form data-form="otp" novalidate><p>Утасны дугаараа бичнэ үү. Нууц үг хэрэггүй.</p>${field('Утасны дугаар', 'phone', { type: 'tel', ph: '9911 2233', attrs: 'autocomplete="tel" inputmode="tel"', value: state.phone || '', req: true })}<div class="formmsg" role="alert"></div><button ${off ? 'disabled' : ''}>Код авах</button></form>
    <div id="codeStep" class="hide"><p id="sentTo"></p><div id="demoCode"></div>${form('login', field('Мессежээр ирсэн 6 оронтой код', 'code', { attrs: 'inputmode="numeric" autocomplete="one-time-code" maxlength="6" style="font-size:28px;letter-spacing:8px;text-align:center"', req: true }), 'Нэвтрэх')}<button class="secondary" style="margin-top:10px" data-act="otherPhone">Дугаар солих / дахин код авах</button></div></section>`
  },
  async me() {
    const u = state.user, { linked, fixer_over } = u ? await api('/orgs') : { linked: [] }, link = (p, t) => `<button data-page="${p}">${t}</button>`
    return (u ? box(E(u.name || 'Миний хэсэг'), `<p>${E(phoneFmt(u.phone))} · Бонус: <b>${money(state.stats.bonus)}</b></p>`) : box('Нэвтрээгүй байна', '<p>Захиалга, лифтээ харахын тулд утасны дугаараараа нэвтэрнэ үү.</p><button data-page="login">Нэвтрэх</button>'))
      + masterCard() + (linked.length ? box('Холбогдсон СӨХ, ХХК', list(linked, o => `<div class="listitem split"><span><b>${E(orgName(o))}</b><br><span class="subtle">Регистр ${E(o.regno)}</span></span><span>${o.purchases} худалдан авалт<br><b>${money(o.amount)}</b></span></div>`) + (linked.length > fixer_over ? pill(['Хувиараа засвар хийдэг', 'ok']) : '') + `<p class="subtle">ℹ️ ${LINK}</p>`) : '')
      + box('Миний', `<div class="links">${state.stats?.works ? link('work', '🔧 Миний хариуцдаг байр') : ''}${link('profile', '🛗 Мэдээлэл ба лифтүүд')}${link('team', '👥 Манай баг, QR')}${link('reserve', '📷 Үнийн хүсэлтүүд')}${link('emergency', '🚨 Засварын дуудлага')}${link('rewards', '🎁 Урамшуулал')}</div>`)
      + box('Үйлчилгээ', `<div class="links">${link('diagnosis', '🔎 Алдааны код шалгах')}${link('consult', '💬 Инженерээс асуух')}${link('contract', '📄 Гэрээ')}${link('receipt', '🧾 Төлбөрийн баримт')}</div>`) + (u ? '<button class="secondary" data-act="logout">Гарах</button>' : '')
  },
  async profile() {
    const u = state.user, lifts = await api('/lifts'), editing = state.arg === 'new' ? {} : lifts.find(l => l.id === state.arg)
    if (editing) return liftForm(editing)
    state.step = 0
    return (await legacyBox()) + box('Миний мэдээлэл', form('profile', `<div class="grid2">${field('Харилцагчийн төрөл', 'ctype', { value: u.ctype, options: [['', 'Сонгоно уу'], ['individual', 'Хувь хүн'], ['professional', 'Лифтний мэргэжлийн ажилтан'], ['organization', 'СӨХ / холбоо / байгууллага']], req: true })}${field('Нэр', 'name', { value: u.name, attrs: 'autocomplete="name"', req: true })}${field('Утас', 'phone', { value: phoneFmt(u.phone), attrs: 'readonly' })}${field('Мэйл', 'email', { type: 'email', value: u.email, attrs: 'autocomplete="email"' })}${field('Байгууллагын нэр', 'org', { value: u.org, hint: 'СӨХ, байгууллага бол заавал' })}${field('Регистрийн дугаар', 'regno', { value: u.regno, hint: 'СӨХ, байгууллага бол заавал' })}</div>`, 'Мэдээлэл хадгалах'))
      + box('Миний лифт', `<p>10 хүртэл лифт бүртгэнэ. Эхний лифт бүрэн батлагдахад <b>${money(state.cfg.lift_bonus)} бонус</b> нэг удаа олгоно.</p>${list(lifts, liftItem, 'Лифт бүртгээгүй байна.')}${lifts.length < 10 ? '<button style="margin-top:12px" data-page="profile" data-arg="new">+ Лифт нэмэх</button>' : ''}`, `<span class="pill">${lifts.length} / 10 лифт</span>`)
      + box('Гэрээ', '<div class="split"><p>Бичиг баримтаа бүрдүүлж, гэрээгээ хэвлэхэд бэлдэнэ.</p><button class="small" data-page="contract">Гэрээний материал</button></div>')
      + '<button class="secondary" data-act="logout">Гарах</button>'
  },
  master: () => masterPage(state),
  async catalog() {
    const items = await api('/products')
    return box('Сэлбэгийн каталог', `<p>${state.user ? 'Таны лифт, өмнөх худалдан авалтад тохирохыг эхэнд гаргав.' : 'Нэвтрэхгүйгээр үзэж, сагслаж болно.'}</p><div class="field"><label for="q">Хайх</label><input id="q" type="search" placeholder="Нэр, загвар эсвэл брэнд"></div>
    ${items.length ? `<div class="catalog" id="catalog">${items.map(productCard).join('')}</div>` : '<p>Каталогт бараа ороогүй байна.</p>'}<div id="noresult" class="hide">${note('Хайсан сэлбэг каталогт алга. Зургаа илгээгээд үнийн санал авна уу.')}</div><div class="row" style="margin-top:14px"><span class="subtle">Хайсан сэлбэгээ олсонгүй юу?</span><button class="secondary small" data-page="reserve">Зургаар үнийн санал авах</button></div>${cartBar()}`)
  },
  async cart() {
    if (!cart.length) return box('Сагс', '<p>Сагс хоосон байна.</p><button data-page="catalog">Каталог үзэх</button>')
    for (const p of await api('/products')) { const i = cart.find(x => x.id === p.id); if (i && p.price) i.price = p.price } // үнэ, мастерын эрх өөрчлөгдсөн байж болно
    saveCart()
    const u = state.user, [r, lifts, past, orgs] = u ? await Promise.all([api('/rewards'), api('/lifts'), api('/orders'), api('/orgs')]) : [null, [], [], { known: [] }], off = r ? Math.max(0, Math.min(r.balance, Math.floor(cartTotal() * r.max_use / 100))) : 0
    return box('Сагс', list(cart, i => `<div class="listitem row"><div><strong>${E(i.name)}</strong><div class="subtle">${money(i.price)}</div></div><div class="row"><input class="qty" type="number" min="1" max="999" value="${i.qty}" data-change="qty" data-id="${E(i.id)}" aria-label="${E(i.name)} тоо ширхэг"><button class="secondary small" data-act="drop" data-id="${E(i.id)}">Хасах</button></div></div>`, '')
      + (state.stats?.master?.active ? note('🛠️ Мастерын үнээр бодогдсон. Баримт дээр таны төлсөн үнэ бичигдэнэ. СӨХ-д хөлсөө нэмээд зарах бол баримтыг өөрийн нэр дээр аваарай.') : '')
      + `<div class="split" style="margin:16px 0"><strong>Нийт</strong><span class="price">${money(cartTotal())}</span></div>`
      + (state.user ? form('order', field('Хүргэлтийн хаяг', 'address', { value: past[0]?.address || lifts[0]?.address, ph: 'Дүүрэг, хороо, байр, орц', attrs: 'autocomplete="street-address"', req: true }) + pickOrg(orgs.known) + (lifts.length ? pickLift(lifts) : '') + (off ? field('Бонус', 'use_bonus', { options: [['1', `${money(off)} ашиглаж, ${money(cartTotal() - off)} төлөх`], ['0', 'Энэ удаа ашиглахгүй']] }) : ''), 'Захиалаад төлөх') : '<button data-act="loginThen" data-next="cart">Нэвтэрч захиалах</button>'))
  },
  invoice: invoicePage,
  welcome: () => box('Тавтай морил 👋', `<p>${E(phoneFmt(state.user.phone))} баталгаажлаа. Нэрээ бичээд эхлээрэй.</p>` + form('welcome', field('Таны нэр', 'name', { value: state.user.name, attrs: 'autocomplete="name"', req: true }) + `<details><summary>СӨХ, ХХК-ийн нэр дээр баримт авах бол</summary>${field('СӨХ, ХХК-ийн РД (7 орон)', 'regno', { attrs: 'inputmode="numeric" maxlength="7"' })}${field('СӨХ, ХХК-ийн нэр', 'org')}</details>`, 'Баталгаажуулах')),
  async rewards() {
    const r = await api('/rewards'), left = Math.max(0, r.threshold - r.spent), why = x => x.startsWith('order:') ? 'Худалдан авалтын урамшуулал' : x.startsWith('spend:') ? 'Сэлбэгийн үнээс хассан' : x.startsWith('refund:') ? 'Цуцалсан захиалгын буцаалт' : 'Лифт бүртгэлийн бонус'
    return box('Миний урамшуулал', `<div class="cards"><div class="metric"><span>Бонусын үлдэгдэл</span><strong>${money(r.balance)}</strong></div><div class="metric"><span>Нийт худалдан авалт</span><strong>${money(r.spent)}</strong></div></div>${r.enabled ? `<p>Нийт худалдан авалт <b>${money(r.threshold)}</b>-д хүрсэн захиалгаас эхлэн хүргэгдсэн захиалга бүрийн <b>${r.percent}%</b> бонус болно.</p>${left ? `<div class="progress"><i style="width:${Math.min(100, r.spent / r.threshold * 100)}%"></i></div><p class="subtle">Урамшуулал эхлэхэд ${money(left)} дутуу</p>` : pill(['Урамшуулал идэвхтэй', 'ok'])}` : ''}${note(`🎁 Бонусаа дараагийн сэлбэгийн үнээс хасуулна. Нэг худалдан авалтын <b>${r.max_use}%</b> хүртэл.`)}`)
      + box('Түүх', list(r.history, h => `<div class="listitem split"><span>${why(h.reason)}<br><span class="subtle">${date(h.created_at)}</span></span><b>${h.amount > 0 ? '+' : '−'}${money(Math.abs(h.amount))}</b></div>`, 'Түүх алга.'))
  },
  async orders() {
    const [items, slips] = await Promise.all([api('/orders'), api('/ebarimts')]), track = ['preparing', 'shipping', 'delivered']
    const [stock, calls] = await Promise.all([api('/stock'), api('/emergencies')]), hint = { awaiting_payment: 'Төлбөрөө төлмөгц бэлтгэж эхэлнэ.', preparing: 'Бид бэлтгэж байна. Танаас хийх зүйл алга.', shipping: 'Хүргэлт замд явна. Утсаа нээлттэй байлгаарай.' }
    const live = [...stock.filter(s => ['waiting_quote', 'quoted', 'reserved'].includes(s.status)).map(s => ['reserve', `📷 ${s.part}`, STOCK[s.status]]), ...calls.filter(c => !['closed', 'cancelled'].includes(c.status)).map(c => ['emergency', `🚨 ${c.brand} дуудлага`, EMERGENCY[c.status]])]
    return (live.length ? box('Явагдаж буй хүсэлт', `<div class="links">${live.map(([p, n, s]) => `<button data-page="${p}"><span>${E(n)}<br>${pill(s)}</span></button>`).join('')}</div>`) : '') + box('Миний захиалга, хүргэлт', list(items, o => `<div class="listitem"><div class="row"><strong>${short(o.id)} · ${money(o.total)}</strong>${pill(ORDER[o.status])}</div><p>${o.items.map(i => `${E(i.name)} × ${i.qty}`).join(', ')}</p>${o.discount ? `<p>Бонусоор: −${money(o.discount)}</p>` : ''}${barimt(slips.find(b => b.ref_id === o.id)) || (o.receipt_regno ? `<p>🧾 ${E(o.receipt_org || 'РД ' + o.receipt_regno)}</p>` : '')}<p class="subtle">${date(o.created_at)} · ${E(o.address)}</p>${track.includes(o.status) ? track.map((t, i) => `<div class="step"><b>${track.indexOf(o.status) >= i ? '✓' : i + 1}</b><div>${ORDER[t][0]}</div></div>`).join('') : ''}${nextStep(hint[o.status])}${o.delivery_note ? note(E(o.delivery_note)) : ''}<div class="row" style="margin-top:10px;justify-content:flex-start">${o.status === 'awaiting_payment' ? payButton('order', o.id, o.total) + `<button class="secondary small" data-act="cancelOrder" data-id="${o.id}">Цуцлах</button>` : `<button class="secondary small" data-act="reorder" data-items="${E(JSON.stringify(o.items.map(i => [i.product_id, i.qty])))}">Дахин захиалах</button>`}</div></div>`, 'Захиалга байхгүй байна.'))
  },
  async reserve() {
    const [items, lifts, bonus, orgs, slips] = await Promise.all([api('/stock'), api('/lifts'), api('/rewards'), api('/orgs'), api('/ebarimts')]), can = s => Math.min(bonus.balance, Math.floor(s * bonus.max_use / 100)), part = state.prefill.part || '', pid = state.prefill.product_id || ''
    return box('Сэлбэгийн үнэ асуух', (pid ? `<p><b>${E(part)}</b> сэлбэгийн бодит үнийг бид гаргаж өгнө. Зураг заавал биш.</p>` : '<p>Сэлбэгийнхээ зургийг илгээнэ үү. Нэрийг нь мэдэхгүй байсан ч болно.</p>') + form('stock', `<input type="hidden" name="product_id" value="${E(pid)}">${upload('Сэлбэгийн зураг (5 хүртэл)', 'photos', { multi: 5, req: !pid })}<details ${part ? 'open' : ''}><summary>Нэмэлт мэдээлэл (заавал биш)</summary>${field('Сэлбэгийн нэр', 'part', { value: part })}${field('Тоо ширхэг', 'qty', { type: 'number', value: 1, attrs: 'min="1"' })}${lifts.length ? pickLift(lifts) : ''}${field('Тайлбар', 'description', { area: true, ph: 'Загвар, хэмжээ, асуудал…' })}</details>`, 'Үнэ асуух'))
      + box('Миний үнийн хүсэлт', list(items, r => `<div class="listitem"><div class="row"><strong>${E(r.part)} × ${r.qty}</strong>${pill(STOCK[r.status])}</div>${r.requested_by ? `<p>👷 ${E(r.requested_by)}</p>` : ''}${r.description ? `<p>${E(r.description)}</p>` : ''}${photos(r.photos)}${r.status === 'quoted' && r.requested_by && !r.fit ? note('Төлөхөөсөө өмнө мэргэжлийн хүнээрээ таарахыг нь баталгаажуулаарай.') : ''}${fitPill(r)}${nextStep({ waiting_quote: 'Бид үнэ гаргаж байна. Танаас хийх зүйл алга.', quoted: 'Үнэ гарлаа. 50%-ийг төлбөл агуулахад нөөцөлнө.', reserved: 'Сэлбэг тань нөөцлөгдсөн. Бид авах цагийг тохирно.' }[r.status])}${r.total ? `<p>Нийт: <b>${money(r.total)}</b> · Урьдчилгаа 50%: <b>${money(r.deposit)}</b></p>` : ''}${r.admin_note ? note(E(r.admin_note)) : ''}${['waiting_quote', 'quoted'].includes(r.status) ? `<details><summary>🧾 Баримт: ${E(r.receipt_org || (r.receipt_regno ? 'РД ' + r.receipt_regno : 'Хувь хүн'))}</summary>${form('stockReceipt', pickOrg(orgs.known, r.receipt_regno ?? ''), 'Хадгалах', { id: r.id, cl: 'secondary' })}</details>` : barimt(slips.find(b => b.ref_id === r.id))}${r.master_percent ? `<p>${pill([`🛠️ Мастерын үнэ −${r.master_percent}%`, 'ok'])}</p>` : ''}${r.discount ? `<p>🎁 Бонусоор хассан: <b>−${money(r.discount)}</b></p>` : ''}${r.status === 'quoted' ? `${r.discount ? `<button class="linkbtn" data-act="stockBonus" data-use="0" data-id="${r.id}">Бонусоо буцаах</button><br><br>` : can(r.total) > 0 ? `<button class="secondary small" data-act="stockBonus" data-use="1" data-id="${r.id}">🎁 Бонусоос ${money(can(r.total))} хасуулах</button><br><br>` : ''}${payButton('stock', r.id, r.deposit)}` : ''}</div>`, 'Одоогоор хүсэлт байхгүй.'))
  },
  async emergency() {
    const [items, lifts] = await Promise.all([api('/emergencies'), api('/lifts')]), l = lifts[0] || {}, con = state.stats.contracted, fee = money(state.cfg.emergency_deposit)
    return trapped() + box('Инженер дуудах', (con ? '<p>Та гэрээтэй тул <b>урьдчилгаа төлөхгүй</b>. Хүсэлт шууд админд очно.</p>' : `<p>Гэрээгүй бол ${fee} төлсний дараа дуудлага бүртгэгдэнэ. Эцсийн үнийг ажлын дараа тооцно.</p><p><button type="button" class="secondary small" data-page="contract">📄 Гэрээ байгуулбал урьдчилгаагүй дуудна</button></p>`)
      + form('emergency', `<div class="grid2">${field('Лифтний брэнд', 'brand', { value: l.brand, ph: 'Жишээ: Monarch, Hyundai', req: true })}${field('Алдааны код (байвал)', 'code', { value: state.code })}</div>${field('Гэмтлийн тайлбар', 'description', { area: true, ph: 'Юу болсон, хэзээнээс', req: true })}${field('Хаяг', 'address', { value: l.address, ph: 'Дүүрэг, хороо, байр, орц', req: true })}<button type="button" class="secondary small" data-act="locate">📍 Одоогийн байршлыг авах</button><div class="grid2">${field('Өргөрөг', 'lat', { ph: '47.9', attrs: 'inputmode="decimal"', req: true })}${field('Уртраг', 'lng', { ph: '106.9', attrs: 'inputmode="decimal"', req: true })}</div>`, con ? 'Дуудлага өгөх' : `${fee} төлж дуудлага өгөх`), pill(con ? ['Гэрээт', 'ok'] : [`${fee}-өөс`, 'wait']))
      + box('Миний дуудлага', list(items, r => `<div class="listitem"><div class="row"><strong>${short(r.id)} · ${E(r.brand)}${r.code ? ' · ' + E(r.code) : ''}</strong>${pill(EMERGENCY[r.status])}</div><p>${E(r.description)}<br>${E(r.address)}</p>${r.engineer ? `<p>Инженер: <b>${E(r.engineer)}</b></p>` : ''}${nextStep({ awaiting_payment: 'Төлбөр төлмөгц бид танд залгана.', new: 'Бид удахгүй залгана. Утсаа нээлттэй байлгаарай.', confirmed: 'Инженер сонгож байна.', enroute: 'Инженер замдаа явна.', reported: 'Доор үнэлгээ өгч дуудлагаа хаана уу.' }[r.status])}${r.customer_note ? note(E(r.customer_note)) : ''}${r.report ? `<h3>Ажлын тайлан</h3><p class="pre">${E(r.report)}</p>${photos(r.report_files)}` : ''}${r.final_total !== null ? `<p>Эцсийн дүн: <b>${money(r.final_total)}</b>${r.deposit ? ` · Төлсөн урьдчилгаа: ${money(r.deposit)}` : ''}</p>` : ''}${r.status === 'awaiting_payment' ? payButton('emergency', r.id, r.deposit) : ''}${r.final_total > r.deposit ? (r.final_paid ? pill(['Үлдэгдэл төлөгдсөн', 'ok']) : payButton('emergency_final', r.id, r.final_total - r.deposit)) : ''}${r.status === 'reported' ? form('rate', field('Үнэлгээ', 'rating', { options: [['5', '★★★★★ Маш сайн'], ['4', '★★★★ Сайн'], ['3', '★★★ Дунд'], ['2', '★★ Муу'], ['1', '★ Маш муу']], req: true }) + field('Сэтгэгдэл', 'comment', { area: true }), 'Үнэлж дуудлагыг хаах', { id: r.id }) : ''}</div>`, 'Дуудлага байхгүй байна.'))
  },
  diagnosis: () => box('Алдааны кодын оношлогоо', '<p>Зөвхөн баталгаажсан гарын авлагын сангаас хайна.</p>' + form('diagnosis', `<div class="grid2">${field('Брэнд / контроллер', 'brand', { ph: 'Жишээ: Monarch NICE3000', req: true })}${field('Алдааны код', 'code', { ph: 'Дэлгэц дээрх код', req: true })}</div>`, 'Хайх') + '<div id="diag"></div>'),
  async consult() {
    const paid = state.arg === 'paid', tabs = `<div class="tabs"><button class="${paid ? 'secondary' : ''}" data-page="consult">Төлбөргүй асуулт</button><button class="${paid ? '' : 'secondary'}" data-page="consult" data-arg="paid">Төлбөртэй зөвлөгөө</button></div>`
    if (!paid) {
      const m = await api('/messages')
      return box('Инженерийн зөвлөгөө', tabs + `<div class="chat" id="chat">${bubbles(m, false) || '<div class="subtle">Асуултаа бичнэ үү. Админы хариу энд гарна.</div>'}</div>` + form('chat', field('Асуулт', 'text', { area: true, ph: 'Лифт, сэлбэг, үйлчилгээний талаар…', req: true }), 'Асуулт илгээх'))
    }
    const c = await api('/consults')
    return box('Инженерийн зөвлөгөө', tabs + `<p>Инженерийг админ хуваарилна. Тариф: <b>${money(c.rate)}/цаг</b>. Үнийн саналыг зөвшөөрч төлсний дараа зөвлөгөө эхэлнэ.</p>` + form('consult', field('Зөвлөгөөний төрөл', 'type', { options: Object.entries(CTYPE), req: true }) + field('Асуудлаа тайлбарлана уу', 'description', { area: true, req: true }), 'Хүсэлт илгээх') + note(E(c.notice)))
      + box('Миний зөвлөгөө', list(c.items, r => `<div class="listitem"><div class="row"><strong>${CTYPE[r.type]}</strong>${pill(CONSULT[r.status])}</div><p>${E(r.description)}</p>${r.engineer ? `<p>Инженер: <b>${E(r.engineer)}</b></p>` : ''}${r.total ? `<p>${r.hours} цаг × ${money(r.rate)} = <b>${money(r.total)}</b></p>` : ''}${r.engineer_note ? `<p class="pre">${E(r.engineer_note)}</p>` : ''}${r.status === 'quoted' ? payButton('consult', r.id, r.total, 'Зөвшөөрч төлөх') : ''}${r.conclusion ? `<h3>Дүгнэлт</h3><p class="pre">${E(r.conclusion)}</p>` : ''}</div>`, 'Хүсэлт байхгүй байна.'))
  },
  async contract() {
    const c = await api('/contract'), names = { name: 'Нэр', phone: 'Утас', email: 'Мэйл', org: 'Байгууллагын нэр', regno: 'Регистр', lift: 'Баталгаажсан лифт', appoint_file: 'Лифтчин томилсон тушаал', license_file: 'Лифтчний үнэмлэх', hoa_file: 'СӨХ-ны гэрчилгээ', director_file: 'Захирал томилсон тушаал' }
    const ready = !c.missing.length, docs = ['appoint_file', 'license_file', 'hoa_file', 'director_file']
    return box('Гэрээ байгуулах', `<div class="list">${Object.entries(names).filter(([k]) => k !== 'email' || c.missing.includes(k)).map(([k, t]) => `<div class="split"><span>${c.missing.includes(k) ? '⬜' : '✅'} ${t}</span>${fileLink(c[k], 'Үзэх')}</div>`).join('')}</div>${c.missing.some(k => !docs.includes(k)) ? '<p style="margin-top:12px"><button class="secondary small" data-page="profile">Мэдээлэл, лифтээ гүйцээх</button></p>' : ''}${c.admin_note ? note(E(c.admin_note)) : ''}`, pill(c.status === 'collecting' && ready ? ['Хэвлэхэд бэлэн', 'ok'] : CONTRACT[c.status]))
      + (c.status !== 'valid' ? box('Бичиг баримт', form('contract', docs.map(k => upload(names[k], k, { docs: true })).join(''), 'Баримт хадгалах') + '<p class="subtle">Баримтаа сольвол гарын үсэгтэй сканыг дахин оруулна.</p>') : '')
      + (ready ? box('Гэрээний эх', `<div class="listitem pre" id="contractText">${E(c.text)}</div><button class="noprint" style="margin-top:12px" data-act="print">🖨️ Хэвлэх</button>`) : '')
      + (ready && ['collecting', 'rejected'].includes(c.status) ? box('Гарын үсэгтэй хувилбар', form('sign', upload('СӨХ-ны даргын гарын үсэг, тамгатай скан', 'signed_file', { docs: true, req: true }), 'Шалгуулахаар илгээх')) : '') + (c.signed_file ? fileLink(c.signed_file, 'Гарын үсэгтэй скан') : '')
  },
  async receipt() {
    const [items, slips] = await Promise.all([api('/receipts'), api('/ebarimts')])
    return (slips.length ? box('Миний баримтууд', list(slips, barimt)) : '') + box('Баримт нөхөж авах', '<p>РД-гүй төлсөн эсвэл дансаар шилжүүлсэн бол эндээс хүснэ. Төлбөрийг тулгасны дараа eBarimt олгоно.</p>' + form('receipt', `<div class="grid2">${field('Байгууллагын регистр', 'regno', { value: state.user.regno, attrs: 'inputmode="numeric"', req: true })}${field('Төлсөн огноо', 'paid_on', { type: 'date', req: true })}${field('Төлсөн дүн (₮)', 'amount', { type: 'number', attrs: 'min="1"', req: true })}${field('Гүйлгээний дугаар', 'txn', { req: true })}</div>${upload('Өмнөх сарын дансны хуулга (сонголтоор)', 'statement_file', { statement: true })}`, 'Баримтын хүсэлт илгээх'))
      + box('Миний хүсэлт', list(items, r => `<div class="listitem"><div class="row"><strong>${money(r.amount)} · ${E(r.paid_on)}</strong>${pill(RECEIPT[r.status])}</div><p>РД ${E(r.regno)} · Гүйлгээ ${E(r.txn)}</p>${r.ebarimt_no ? `<p>ДДТД: <b>${E(r.ebarimt_no)}</b></p>` : ''}${r.admin_note ? note(E(r.admin_note)) : ''}</div>`, 'Хүсэлт байхгүй байна.'))
  }
}
const payButton = (kind, id, amount, text = 'Төлөх') => {
  const bill = state.bills?.find(b => b.kind === kind && b.ref_id === id)
  return (bill ? billWait(bill) : '') + (bill?.transfer_at ? '' : `<button data-act="pay" data-kind="${kind}" data-id="${id}">${text} · ${money(amount)}</button> `) + (bill ? `<button class="secondary" data-page="invoice" data-arg="${bill.id}">Нэхэмжлэх</button>` : '')
}
// Баримт авах СӨХ. Холбож бүртгэдгийг сонголтын дэргэд ил мэдэгдэнэ.
const LINK = 'Баримт авсан СӨХ, ХХК-ийг таны бүртгэлтэй холбож хадгална. Олон удаа эсвэл олон газрын нэр дээр авдаг бол танд хамтрах санал тавьж болно.'
const orgName = o => o.org || `РД ${o.regno}`
const BARIMT = { waiting: ['Баримт гарч байна', 'warn'], sending: ['Баримт гарч байна', 'warn'], failed: ['Баримт гарч байна', 'warn'], issued: ['Баримт гарсан', 'ok'], demo: ['ДЕМО: бодит баримт биш', 'warn'] }
const barimt = b => b ? `<div class="listitem"><div class="row"><strong>🧾 ${E(orgName(b))}</strong>${pill(BARIMT[b.status])}</div><p>РД ${E(b.regno)} · ${money(b.amount)}${b.ddtd ? `<br>ДДТД: <b>${E(b.ddtd)}</b>` : ''}</p>${b.status === 'issued' && b.qr ? `<button class="secondary small" data-act="barimtQr" data-qr="${E(b.qr)}">Баримтын QR харах</button>` : ''}</div>` : ''
const pickOrg = (known, cur) => { const v = cur ?? (state.stats?.master?.active ? '' : known[0]?.regno ?? 'new'); return field('Баримтыг хэн дээр авах вэ?', 'receipt', { value: v, attrs: 'data-change="pickOrg"', options: [...known.map(o => [`${o.regno}`, o.org ? `${o.org} · ${o.regno}` : `РД ${o.regno}`]), ['new', known.length ? '+ Өөр СӨХ, ХХК' : 'СӨХ, ХХК'], ['', 'Хувь хүн']] })
  + `<div data-neworg class="${v === 'new' ? '' : 'hide'}">${field('СӨХ, ХХК-ийн РД (7 орон)', 'receipt_regno', { attrs: 'inputmode="numeric" maxlength="7"', hint: 'Төлмөгц энэ РД дээр баримт гарна' })}${field('Нэр (заавал биш)', 'receipt_org')}</div><p class="subtle">ℹ️ ${LINK}</p>` }
const orgBody = async v => { const { receipt, ...rest } = v; if (receipt === 'new') { if (!v.receipt_regno) throw Object.assign(new Error('РД-ээ оруулна уу, эсвэл “Хувь хүн”-ийг сонгоно уу.'), { fields: { receipt_regno: 'РД-ээ оруулна уу.' } }); return rest }
  const o = receipt ? (await api('/orgs')).known.find(x => x.regno === receipt) : null; return { ...rest, receipt_org: o?.org ?? '', receipt_regno: o?.regno ?? '' } }
const pickLift = lifts => field('Аль лифтэд', 'lift_id', { options: [['', 'Заахгүй'], ...lifts.map(l => [l.id, `${l.name}${l.brand ? ' · ' + l.brand : ''}`])] })
const liftItem = l => `<div class="listitem"><div class="row"><strong>${E(l.name)}</strong>${pill(l.status === 'draft' && !l.missing.length ? ['Илгээхэд бэлэн', 'wait'] : LIFT[l.status])}</div><p>${E([l.brand, l.model, l.address].filter(Boolean).join(' · '))}</p><div class="progress" role="progressbar" aria-valuenow="${9 - l.missing.length}" aria-valuemin="0" aria-valuemax="9"><i style="width:${(9 - l.missing.length) / 9 * 100}%"></i></div><p class="subtle">${9 - l.missing.length} / 9 мэдээлэл бүрдсэн</p>${l.admin_note ? note(E(l.admin_note)) : ''}<div class="row" style="justify-content:flex-start;margin-top:8px"><button class="secondary small" data-page="profile" data-arg="${l.id}">${l.missing.length ? 'Гүйцээх' : 'Засах'}</button>${!l.missing.length && ['draft', 'rejected'].includes(l.status) ? `<button class="small" data-act="submitLift" data-id="${l.id}">Баталгаажуулахаар илгээх</button>` : ''}</div></div>`
const STEPS = ['Хаяг, брэнд', 'Зураг', 'Бусад']
const liftForm = l => {
  const at = n => `class="step3 ${state.step === n ? '' : 'hide'}" data-step="${n}"`
  return box(l.id ? 'Лифт засах' : 'Лифт нэмэх', `<div class="steps">${STEPS.map((s, i) => `<b class="${state.step >= i ? 'on' : ''}">${i + 1}. ${s}</b>`).join('')}</div>${l.status === 'approved' || l.status === 'pending' ? note('Засвал админ дахин баталгаажуулна.') : ''}` + form('lift', `<div ${at(0)}>${field('Лифтээ юу гэж нэрлэх вэ?', 'name', { value: l.name, ph: '1-р орц, 2-р лифт', req: true })}${pickPlace(l.district)}${field('Хаяг', 'address', { value: l.address, ph: 'Хороо, байр' })}${pickBrand(l.brand)}${field('Загвар', 'model', { value: l.model, hint: 'Кабин доторх пайзан дээр бичсэн байдаг' })}</div><div ${at(1)}>${upload('Кабин доторх зураг', 'cabin_file', { value: l.cabin_file })}${upload('Удирдлагын шүүгээний зураг', 'cabinet_file', { value: l.cabinet_file })}${upload('Хаалганы удирдлагын зураг', 'door_file', { value: l.door_file })}${note('Шүүгээ, хонгилын зургийг зөвхөн мэргэжлийн ажилтнаар, аюулгүй газраас авахуулна уу. Одоо байхгүй бол дараа нэмнэ.')}</div><div ${at(2)}><p>Мэдэхгүй бол үйлчилгээний инженерээсээ асуугаарай.</p><div class="grid2">${field('Троссны голч (мм)', 'rope_diameter', { type: 'number', value: l.rope_diameter, attrs: 'step="any"' })}${field('Троссны урт (м)', 'rope_length', { type: 'number', value: l.rope_length, attrs: 'step="any"' })}${pickType(l.lift_type)}${extras(l)}</div></div>`, state.step < 2 ? 'Хадгалаад үргэлжлүүлэх →' : 'Хадгалж дуусгах', { id: l.id || '' }) + `<div class="row" style="justify-content:flex-start;margin-top:10px">${state.step ? '<button class="secondary" data-act="liftBack">← Өмнөх</button>' : ''}<button class="secondary" data-page="profile">${l.id ? 'Дараа гүйцээх' : 'Болих'}</button></div>`)
}
const showStep = n => { state.step = n; return render(true) }

// ---- Хуучин аппын төхөөрөмж дээрх бүртгэл (IndexedDB parts-v1)
async function oldRecord() {
  if (localStorage.getItem('lp-imported') === state.user.phone || !(await indexedDB.databases?.())?.some(d => d.name === 'parts-v1')) return null
  return new Promise(ok => {
    const r = indexedDB.open('parts-v1')
    r.onerror = () => ok(null)
    r.onsuccess = () => { try { const q = r.result.transaction('accounts').objectStore('accounts').get(state.user.phone); q.onsuccess = () => { ok(q.result || null); r.result.close() }; q.onerror = () => ok(null) } catch { ok(null) } }
  })
}
const legacyBox = async () => await oldRecord().catch(() => null) ? box('Хуучин бүртгэлээ сэргээх', '<p>Энэ төхөөрөмж дээр хуучин аппын бүртгэл олдлоо. Хуучин нууц үгээ оруулбал лифтүүд тань шилжинэ. Хуучин өгөгдөл устахгүй.</p>' + form('import', field('Хуучин нууц үг', 'pass', { type: 'password', req: true }), 'Лифтүүдийг шилжүүлэх')) : ''
async function importOld({ pass }) {
  const r = await oldRecord(); let old
  try {
    const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey'])
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: r.salt, iterations: 600000 }, raw, { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
    old = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: r.iv }, key, r.data)))
  } catch { throw new Error('Хуучин нууц үг буруу байна.') }
  const u = state.user
  if (!u.name && old.client) await api('/profile', 'PUT', { ctype: old.entity === 'organization' && old.org && /^\d{7}$/.test(old.regno) ? 'organization' : 'individual', name: old.client, org: old.org || '', regno: /^(\d{7}|\d{11,12}|[А-ЯЁӨҮа-яёөү]{2}\d{8})$/.test(old.regno) ? old.regno : '' })
  for (const [i, l] of (old.lifts || []).entries()) {
    const photo = l.cabinetPhotos?.[0] || l.cabinetPhoto
    const file = photo ? await sendFile(new File([await (await fetch(photo)).blob()], 'cabinet.jpg', { type: 'image/jpeg' })) : null
    // Тогтмол түлхүүр: дундаа тасарвал дахин оролдоход давхардахгүй.
    await api('/lifts', 'POST', { name: l.title || `Лифт ${i + 1}`, address: l.location || '', brand: l.brand || '', model: l.model || '', cabinet_file: file?.id || '' }, `import-${i}`)
  }
  localStorage.setItem('lp-imported', u.phone)
  return 'Лифтүүд шилжлээ. Дутуу мэдээллийг гүйцээнэ үү.'
}

// ---- Төлбөр
let poll = null
const closePay = () => { clearInterval(poll); poll = null; modal('') }
async function pay(kind, ref, method) {
  const online = state.cfg.qpay || state.cfg.demo
  if (!method && online && state.cfg.bank) {
    const b = (m, icon, name, sub) => `<button data-act="payWith" data-m="${m}" data-kind="${kind}" data-id="${ref}"><span>${icon} ${name}<br><small class="subtle">${sub}</small></span></button>`
    return modal(`<h2>Яаж төлөх вэ?</h2><div class="links">${b('bank', '🏦', 'Дансаар / нэхэмжлэлээр', 'СӨХ, ХХК-д тохиромжтой')}${b('online', '📱', 'QPay', 'Шууд баталгаажна')}</div><br><button class="secondary" data-act="closePay">Дараа төлөх</button>`)
  }
  const p = await api('/payments', 'POST', { kind, ref_id: ref, method: method || (online ? 'online' : 'bank') })
  const done = async () => { closePay(); toast('Төлбөр баталгаажлаа.'); await refresh() }
  const check = async () => { const r = await api(`/payments/${p.id}/check`, 'POST', {}); if (r.status === 'paid') await done(); return r }
  if (p.status === 'paid') return done()
  if (p.provider === 'bank') { await refresh(); return bankModal(p.id) }
  const safe = (p.links || []).filter(l => /^[a-z][a-z0-9+.-]*:\/\//i.test(l.link) && !/^(javascript|data|vbscript):/i.test(l.link))
  modal(`<h2>${money(p.amount)}</h2>${p.provider === 'demo' ? note('<b>ДЕМО ТӨЛБӨР.</b> Бодит мөнгө шилжихгүй, QPay холбогдоогүй.') + '<button data-act="demoPaid">Төлсөн гэж турших</button>' : `<p>QPay-ээр эсвэл банкны аппаараа төлнө үү.</p>${p.qr_image ? `<img style="width:100%;max-width:260px;display:block;margin:auto" alt="QPay QR код" src="data:image/png;base64,${E(p.qr_image)}">` : ''}<div class="thumbs">${safe.map(l => `<a class="linkbtn" href="${E(l.link)}">${E(l.name)}</a>`).join('')}</div><button style="margin-top:12px" data-act="checkPaid">Төлбөр шалгах</button>`} <button class="secondary" data-act="closePay">Дараа төлөх</button>`)
  acts.demoPaid = async () => { await api(`/payments/${p.id}/demo`, 'POST', {}); await done() }
  acts.checkPaid = async () => { if ((await check()).status !== 'paid') toast('Төлбөр хараахан ороогүй байна.') }
  if (p.provider === 'qpay') { clearInterval(poll); poll = setInterval(() => check().catch(() => {}), 5000) }
}
// Хуудас солигдох үед цонх хаагддаг тул шилжсэнийх нь дараа төлбөрөө нээнэ.
const settled = () => new Promise(ok => { const done = () => { clearTimeout(t); setTimeout(ok) }, t = setTimeout(done, 300); addEventListener('hashchange', done, { once: true }) })
const afterCreate = async (kind, id, page) => { const moved = settled(); go(page); await moved; try { await pay(kind, id) } catch (e) { toast(e.message) } }

const forms = {
  async welcome(v, key) { await api('/profile', 'PUT', { ...v, ctype: v.regno || v.org ? 'organization' : 'individual' }, key); await loadMe(); const next = state.next; state.next = null; go(next || 'home'); return false },
  async otp(v, _k, _i, f) {
    const r = await api('/otp', 'POST', v)
    state.phone = v.phone
    $('#demoCode').innerHTML = r.demo_code ? note(`<b>ДЕМО КОД: ${E(r.demo_code)}</b><br>Бодит SMS илгээгээгүй.`) : ''
    $('#sentTo').textContent = r.sent ? `${v.phone} дугаарт код илгээлээ.` : `${v.phone} дугаараар нэвтэрнэ.`
    f.classList.add('hide'); $('#codeStep').classList.remove('hide'); const c = $('[data-form=login]').elements.code; c.value = ''; c.focus()
    return false
  },
  async login(v) {
    await api('/login', 'POST', { phone: $('[data-form=otp]').elements.phone.value, code: v.code })
    await loadMe(); const next = state.next; state.next = null
    // Анх орсон хүн мэдээллээ нэг удаа баталгаажуулна; яаралтай үед саатуулахгүй.
    if (state.user.role === 'customer' && !state.user.name && !/^(emergency|work)/.test(next || '')) { state.next = next; go('welcome'); return false }
    go(state.user.role === 'customer' ? next || 'home' : Object.keys(staffPages[state.user.role])[0])
    return false
  },
  async profile(v) { delete v.phone; await api('/profile', 'PUT', v); return 'Мэдээлэл хадгалагдлаа.' },
  import: importOld,
  async lift(v, key, id) {
    const r = id ? await api('/lifts/' + id, 'PUT', v) : await api('/lifts', 'POST', v, key)
    if (state.step < 2) { state.step++; toast('Хадгаллаа.'); go('profile', r.id); return false }
    if (r.missing.length) toast('Хадгаллаа. Дутууг дараа гүйцээж болно.')
    else try { await api(`/lifts/${r.id}/submit`, 'POST', {}); toast('Баярлалаа! Админ шалгана.') } catch (e) { toast(e.message) }
    await loadMe(); go('profile'); return false
  },
  async order(v, key) { const r = await api('/orders', 'POST', { ...await orgBody(v), items: cart.map(i => ({ id: i.id, qty: i.qty })) }, key); cart = []; saveCart(); await afterCreate('order', r.id, 'orders'); return false },
  async stockReceipt(v, key, id) { await api(`/stock/${id}/receipt`, 'POST', await orgBody(v), key); return 'Баримт авах СӨХ хадгалагдлаа.' },
  async stock(v, key) { await api('/stock', 'POST', v, key); state.prefill = {}; return 'Хүсэлт илгээгдлээ. Үнэ гармагц энд харагдана.' },
  async emergency(v, key) { const r = await api('/emergencies', 'POST', v, key); await refresh(); if (r.status === 'new') return 'Дуудлага бүртгэгдлээ. Бид удахгүй залгана.'; try { await pay('emergency', r.id) } catch (e) { toast(e.message) } return false },
  async rate(v, key, id) { await api(`/emergencies/${id}/rate`, 'POST', v, key); return 'Баярлалаа. Дуудлага хаагдлаа.' },
  async diagnosis(v) {
    const { results } = await api('/diagnosis?' + new URLSearchParams(v)); state.code = v.code; track(results.length ? 'diagnosis' : 'diagnosis_empty', `${v.brand} ${v.code}`)
    $('#diag').innerHTML = results.length ? results.map(r => `<div class="listitem" style="margin-top:14px"><div class="row"><h3>${E(r.brand)} · ${E(r.code)}</h3>${pill(['Гарын авлагаас', 'ok'])}</div><p class="pre">${E(r.description)}</p><h3>Арга хэмжээ</h3><p class="pre">${E(r.action)}</p><p class="subtle">Эх сурвалж: ${E(r.source)}</p></div>`).join('') + '<div class="row" style="margin-top:12px;justify-content:flex-start"><button data-page="emergency">Засварын дуудлага өгөх</button><button class="secondary" data-page="catalog">Сэлбэг үзэх</button></div>'
      : `<div class="listitem" style="margin-top:14px">${pill(['Гарын авлагын санд олдсонгүй', 'wait'])}<p>Баталгаагүй зөвлөмж өгөхгүй. Асуултыг инженер, админд шилжүүлнэ.</p><button class="small" data-act="escalate" data-text="${E(`Алдааны код: ${v.code}\nБрэнд / контроллер: ${v.brand}\nГарын авлагын сангаас олдсонгүй. Тайлбар өгнө үү.`)}">Инженерт шилжүүлэх</button> <button class="secondary small" data-page="emergency">Яаралтай дуудлага</button></div>`
    return false
  },
  async chat(v, key) { await api('/messages', 'POST', v, key) },
  async consult(v, key) { await api('/consults', 'POST', v, key); return 'Хүсэлт илгээгдлээ.' },
  async contract(v) { await api('/contract', 'PUT', v); return 'Баримт хадгалагдлаа.' },
  async sign(v, key) { await api('/contract/sign', 'POST', v, key); return 'Админд илгээгдлээ.' },
  async receipt(v, key) { await api('/receipts', 'POST', v, key); return 'Хүсэлт илгээгдлээ.' },
  ...staffForms
}
function addCart(p, qty = 1) { const i = cart.find(x => x.id === p.id); if (i) i.qty = Math.min(999, i.qty + qty); else cart.push({ id: p.id, name: p.name, price: p.price, qty }); saveCart() }
const acts = {
  async add(b) { addCart({ id: b.dataset.id, name: b.dataset.name, price: Number(b.dataset.price) }); track('add', b.dataset.name); toast('Сагсанд нэмлээ.'); drawNav(); document.querySelectorAll('.cartbar').forEach(x => x.remove()); b.closest('.box').insertAdjacentHTML('beforeend', cartBar()) },
  otherPhone() { $('#codeStep').classList.add('hide'); $('[data-form=otp]').classList.remove('hide') },
  liftBack() { showStep(state.step - 1) },
  async cancelOrder(b) { await api(`/orders/${b.dataset.id}/cancel`, 'POST', {}); toast('Захиалга цуцлагдлаа.'); await refresh() },
  research() { try { localStorage.setItem('lp-research', researchOff() ? 'on' : 'off') } catch { /* хувийн горим */ } researchNote() },
  async barimtQr(b) { const q = (await import('./qr.js')).default(0, 'L'); q.addData(b.dataset.qr); q.make(); modal(`<h2>Баримтын QR</h2>${q.createSvgTag({ cellSize: 4, margin: 8, scalable: true })}<button class="secondary" data-act="closePay">Хаах</button>`) },
  async aBarimtRetry(b) { await api('/admin/ebarimts/' + b.dataset.id, 'POST', { action: 'retry' }); toast('Дахин илгээлээ.'); await refresh() },
  pickOrg(s) { s.closest('form').querySelector('[data-neworg]').classList.toggle('hide', s.value !== 'new') },
  async stockBonus(b) { const r = await api(`/stock/${b.dataset.id}/bonus`, 'POST', { use: b.dataset.use }); toast(r.discount ? `${money(r.discount)} хасагдлаа.` : 'Бонус буцаагдлаа.'); await refresh() },
  ask(b) { track('ask', b.dataset.name); state.prefill = { part: b.dataset.name, product_id: b.dataset.id }; go(worker() ? 'work' : 'reserve') },
  async reorder(b) {
    const now = await api('/products'); let skipped = 0
    for (const [id, qty] of JSON.parse(b.dataset.items)) { const p = now.find(x => x.id === id && x.price); if (p) addCart(p, qty); else skipped++ }
    if (skipped) toast('Зарим бараа одоогоор байхгүй тул алгаслаа.')
    go('cart')
  },
  drop(b) { cart = cart.filter(i => i.id !== b.dataset.id); saveCart(); render() },
  qty(i) { const x = cart.find(c => c.id === i.dataset.id); x.qty = Math.min(999, Math.max(1, Math.trunc(Number(i.value)) || 1)); saveCart(); render() },
  loginThen(b) { state.next = b.dataset.next; go('login') },
  pay: b => pay(b.dataset.kind, b.dataset.id), payWith: b => pay(b.dataset.kind, b.dataset.id, b.dataset.m), closePay,
  async submitLift(b) { await api(`/lifts/${b.dataset.id}/submit`, 'POST', {}); toast('Админд илгээгдлээ.'); await refresh() },
  async locate(b) { const c = await locate(), f = b.closest('form'); f.elements.lat.value = c.latitude.toFixed(6); f.elements.lng.value = c.longitude.toFixed(6); toast('Байршил авлаа.') },
  async escalate(b) { if (!state.user) { state.next = 'diagnosis'; toast('Эхлээд нэвтэрнэ үү.'); return go('login') } await api('/messages', 'POST', { text: b.dataset.text }); toast('Асуулт шилжлээ.'); go('consult') },
  print: () => window.print(),
  async logout() { await api('/logout', 'POST', {}); state.user = state.stats = null; state.prefill = {}; state.phone = ''; go('home') }
}

// ---- Зураглал
function drawNav() {
  const u = state.user, item = ([id, ic, t]) => `<button class="nav ${state.page === id ? 'on' : ''}" ${state.page === id ? 'aria-current="page"' : ''} data-page="${id}">${ic} ${t}</button>`
  if (u && u.role !== 'customer') $('#nav').innerHTML = `<div class="group">${u.role === 'admin' ? 'Админ удирдлага' : 'Инженерийн ажил'}</div>` + staffMenu[u.role].map(item).join('') + '<button class="nav" data-act="logout">🚪 Гарах</button>'
  else $('#nav').innerHTML = '<div class="group">Үндсэн цэс</div>' + (u && state.stats.works ? item(['work', '🔧', 'Миний хариуцдаг байр']) : '') + menu.map(item).join('') + (cart.length ? `<button class="nav ${state.page === 'cart' ? 'on' : ''}" data-page="cart">🛒 Сагс <span class="badge">${cartCount()}</span></button>` : '')
  document.body.classList.toggle('cust', !u || u.role === 'customer')
  $('#tabs').innerHTML = tabs.map(([id, ic, n]) => `<button data-page="${id}" class="${tabOf(state.page) === id ? 'on' : ''}" ${tabOf(state.page) === id ? 'aria-current="page"' : ''}><i>${ic}</i>${n}${id === 'catalog' && cart.length ? `<span class="badge">${cartCount()}</span>` : ''}</button>`).join('')
  const ph = telOf(); $('#call').classList.toggle('hide', !ph || !!(u && u.role !== 'customer')); if (ph) $('#call').href = 'tel:' + ph
  $('#loginEntry').textContent = !u ? 'Нэвтрэх' : u.role === 'customer' ? 'Би' : u.name || (u.role === 'admin' ? 'Админ' : 'Инженер')
}
let turn = 0
async function render(scroll) {
  const mine = ++turn, u = state.user, staff = u && u.role !== 'customer'
  const table = staff ? staffPages[u.role] : pages
  if (!Object.hasOwn(table, state.page)) { if (staff) return go(Object.keys(table)[0]); state.page = 'home' }
  if (!u && !open.includes(state.page) && state.page !== 'cart') { state.next = state.page + (state.arg ? '/' + state.arg : ''); state.page = 'login' }
  if (u && state.page === 'login') state.page = 'home'
  drawNav(); $('#hero').classList.toggle('hide', state.page !== 'home')
  if (scroll) { closePay(); $('#view').innerHTML = '<section class="box">Ачаалж байна…</section>'; scrollTo(0, 0); $('#nav .on')?.scrollIntoView({ block: 'nearest', inline: 'center' }) }
  let html
  try { if (!staff && u && ['orders', 'reserve', 'emergency', 'consult'].includes(state.page)) state.bills = await api('/payments'); html = await table[state.page](state.arg) } catch (e) {
    if (e.status === 401) { state.user = null; state.next = state.page; state.page = 'login'; drawNav(); html = pages.login() } else html = box('Ачаалж чадсангүй', `<p>${E(e.message)}</p><button data-act="retry">Дахин оролдох</button>`)
  }
  if (mine !== turn) return
  $('#view').innerHTML = html
  const chat = $('#chat'); if (chat) chat.scrollTop = chat.scrollHeight
  const q = $('#q')
  if (q) q.oninput = () => { clearTimeout(q.wait); q.wait = setTimeout(() => { if (q.value.trim().length > 1) track($('#noresult').classList.contains('hide') ? 'search' : 'search_empty', q.value) }, 1200); let n = 0; document.querySelectorAll('#catalog .product').forEach(p => { const hit = p.innerText.toLowerCase().includes(q.value.trim().toLowerCase()); p.classList.toggle('hide', !hit); n += hit }); $('#noresult').classList.toggle('hide', !!n) }
}
async function loadMe() { const r = await api('/me'); state.user = r.user; state.stats = r.stats }
async function refresh() { await loadMe(); await render() }
acts.retry = () => boot()

// Чат нээлттэй үед шинэ хариуг татна; бичиж буй текстийг дарахгүй.
setInterval(async () => {
  if (document.hidden || state.page !== 'consult' || state.arg || state.user?.role !== 'customer' || !$('#chat')) return
  try { const h = bubbles(await api('/messages'), false); if (h && $('#chat')?.innerHTML !== h && $('#chat').childElementCount !== h.split('class="bubble').length - 1) { $('#chat').innerHTML = h; $('#chat').scrollTop = 1e6 } } catch { /* дараагийн удаа */ }
}, 10000)

$('#loginEntry').onclick = () => go(!state.user ? 'login' : state.user.role === 'customer' ? 'me' : Object.keys(staffPages[state.user.role])[0])
bind({ ...forms, ...teamForms(state), ...masterForms(state, go) }, Object.assign(acts, teamActs(refresh), masterActs(refresh, loadMe), bankActs(refresh, go)), go, async out => { if (out !== false) await refresh() })
addEventListener('hashchange', route)
// 6 орон бөглөгдмөгц өөрөө нэвтэрнэ.
document.addEventListener('input', e => { if (e.target.name === 'code' && e.target.closest('[data-form=login]')) { e.target.value = e.target.value.replace(/\D/g, ''); if (e.target.value.length === 6) e.target.form.requestSubmit() } })
async function boot() {
  try {
    state.cfg = await api('/config'); await loadMe()
    $('#demoChip').classList.toggle('hide', !state.cfg.demo)
    const off = [!state.cfg.sms && 'SMS', !state.cfg.qpay && 'QPay', 'eBarimt'].filter(Boolean)
    $('#footer').textContent = (state.cfg.demo ? 'ДЕМО ГОРИМ · ' : '') + `Холбогдоогүй үйлчилгээ: ${off.join(', ')}`
  } catch (e) { $('#view').innerHTML = box('Холбогдож чадсангүй', `<p>${E(e.message)}</p><button data-act="retry">Дахин оролдох</button>`); return }
  researchNote(); route()
}
boot()
