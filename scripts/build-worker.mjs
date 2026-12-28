// site-assets-ийг base64 болгож worker-т оруулан, dist/server/index.js нэг файл үүсгэнэ.
import { build } from 'esbuild'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
const assets = Object.fromEntries(readdirSync('site-assets').map(f => ['/' + f, readFileSync('site-assets/' + f).toString('base64')]))
rmSync('dist', { recursive: true, force: true })
mkdirSync('dist/server', { recursive: true })
await build({
  entryPoints: ['worker/index.js'], bundle: true, format: 'esm', target: 'es2022', charset: 'utf8',
  outfile: 'dist/server/index.js', define: { __ASSETS__: JSON.stringify(assets) }
})
if (existsSync('.openai/hosting.json')) cpSync('.openai/hosting.json', 'dist/.openai/hosting.json')
else console.warn('АНХААР: .openai/hosting.json алга — ChatGPT Sites руу нийтлэхийн өмнө эх төслөөс хуулна уу.')
