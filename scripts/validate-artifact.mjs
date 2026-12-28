import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const file = resolve('dist/server/index.js'), code = readFileSync(file, 'utf8')
if (code.includes('ASSETS = __ASSETS__')) throw new Error('Asset орлуулалт хийгдээгүй')
const worker = (await import(pathToFileURL(file))).default
if (typeof worker?.fetch !== 'function') throw new Error('fetch handler алга')
for (const path of ['/', '/portal.html', '/portal.js', '/portal-ui.js', '/portal-staff.js', '/app.js', '/customer.html', '/icon.svg']) {
  const r = await worker.fetch(new Request('https://x.invalid' + path), {})
  if (r.status !== 200) throw new Error(`${path}: ${r.status}`)
}
console.log(`Artifact зөв: ${(code.length / 1024).toFixed(0)} KB`)
