// Бодит серверийн кодыг хөтөч дотор ажиллуулах урьдчилан үзэх хуудас: npm run preview → dist-preview/
import { build } from 'esbuild'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
const out = 'dist-preview'
rmSync(out, { recursive: true, force: true }); mkdirSync(out)
await build({ entryPoints: ['preview/main.js'], bundle: true, format: 'esm', target: 'es2022', charset: 'utf8', outfile: out + '/preview.js', define: { __ASSETS__: '{}', __PHONE__: JSON.stringify(process.env.PREVIEW_PHONE || '70000000') }, external: ['./portal.js'], loader: { '.sql': 'text' }, plugins: [{
  name: 'worker-web', setup(b) { // Response, Headers-ийг зөвхөн worker/ дотор орлуулна
    b.onLoad({ filter: /[\\/]worker[\\/].*\.js$/ }, a => ({ contents: `import { Headers, Response } from '../preview/web.js'\n` + readFileSync(a.path, 'utf8'), loader: 'js' }))
  }
}] })
for (const f of ['portal.js', 'portal-ui.js', 'portal-staff.js', 'portal-team.js', 'portal-masters.js', 'portal-bank.js', 'qr.js']) cpSync('site-assets/' + f, `${out}/${f}`)
cpSync('node_modules/sql.js/dist/sql-asm.js', out + '/sql-asm.js')
const data = f => `data:image/webp;base64,${readFileSync('site-assets/' + f).toString('base64')}`
let html = readFileSync('site-assets/portal.html', 'utf8')
const swap = (a, b) => { if (!html.includes(a)) throw new Error('Олдсонгүй: ' + a); html = html.replace(a, b) }
html = html.replace(/<link rel="(icon|manifest|apple-touch-icon)"[^>]*>/g, '').replace(/<title>.*?<\/title>/, '<title>LIFT PARTS MN урьдчилсан хувилбар</title><meta name="claude:search" content="LIFT PARTS MN лифтний сэлбэг, үйлчилгээний сайтын дарж турших урьдчилсан хувилбар. Харилцагч, админ, инженерийн харагдацаар сэлиж каталог, захиалга, дуудлага, лифт бүртгэлийг туршина. Clickable prototype of an elevator parts shop and service portal.">')
swap('url(products.webp)', `url(${data('products.webp')})`)
swap('</style>', ':root{color-scheme:light}.who{background:#171a1e;color:#fff;padding:10px 14px;display:flex;gap:8px;align-items:center;justify-content:center;flex-wrap:wrap;font-size:14px}.who[hidden]{display:none}.who button{padding:8px 12px;font-size:14px;background:#343a42;color:#fff}.who button[aria-pressed=true]{background:var(--yellow);color:#171a1e}.who small{flex-basis:100%;text-align:center;color:#c9ced4;font-size:13px}</style>')
swap('<header class="top">', '<div class="who" id="who" hidden><button data-as="customer" aria-pressed="true">СӨХ</button><button data-as="member" aria-pressed="false">Багийн гишүүн</button><button data-as="master" aria-pressed="false">Мастер</button><button data-as="guest" aria-pressed="false">Шинэ хүн</button><button data-as="contracted" aria-pressed="false">Гэрээт СӨХ</button><button data-as="admin" aria-pressed="false">Админ</button><button data-as="engineer" aria-pressed="false">Манай инженер</button><small>Эдгээр товч зөвхөн туршилтад: өөр өөр хүний дэлгэцийг харуулна. Жинхэнэ сайтад байхгүй.</small></div><button id="reboot" data-act="retry" hidden></button><header class="top">')
swap('<div id="view" class="content" aria-live="polite"></div>', '<div id="view" class="content" aria-live="polite"><section class="box" id="boot">Туршилтын хувилбарыг ачаалж байна…</section></div>')
swap('<script type="module" src="portal.js?v=2"></script>', '<script src="sql-asm.js"></script><script type="module" src="preview.js"></script>')
writeFileSync(out + '/index.html', html)
