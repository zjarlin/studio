/**
 * 文件预览格式矩阵验收：PDF / XLSX / ZIP / DXF / STL 五种渲染路径。
 *
 * 用法（本机 dev，后端 48080 + vite 5175 已在跑）：
 *   CHROMIUM=<chromium> SHOT_DIR=/tmp/shots node docs/formats.e2e.mjs
 *
 * 前置：`/tmp/fpsamples/` 里要有样张（PDF / XLSX / ZIP / DXF / STL）。
 * 样张用 `scripts/make-samples.mjs` 生成，不把二进制塞进仓库。
 *
 * 为什么用真浏览器而不是单测：这一页的全部价值是「字节能不能画出来」——
 * pdfjs 的 worker 定位、three 的 WebGL 上下文、SheetJS 的样式表、WASM 的解码，
 * 没有一项是 jsdom 能覆盖的。用例只断言「DOM 里出现了该渲染器的产物」与
 * 「解析信息里有实体 / 页数」，不比对像素。
 */
import { chromium } from 'playwright-core'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const BASE = process.env.BASE || 'http://127.0.0.1:5175'
const SAMPLES = process.env.SAMPLES_DIR || '/tmp/fpsamples'
const OUT = process.env.SHOT_DIR || '/tmp/shots-fp2'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } })
const page = await ctx.newPage()
const errors = []
const failures = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))

await page.goto(`${BASE}/#/login`, { waitUntil: 'networkidle' })
await page.fill('input[type="text"]', process.env.ADMIN_USERNAME || 'admin')
await page.fill('input[type="password"]', process.env.ADMIN_PASSWORD || 'dev-admin-2026')
await page.click('button:has-text("登录")')
await page.waitForFunction(() => !location.hash.includes('/login'), null, { timeout: 30000 })
await page.goto(`${BASE}/#/infra/file-preview`, { waitUntil: 'networkidle' })
await page.waitForTimeout(2000)

const input = page.locator('input[type="file"]')
const f = (name) => `${SAMPLES}/${name}`

async function openFile(name, mime, wait = 3000) {
  await input.setInputFiles({ name, mimeType: mime, buffer: readFileSync(f(name)) })
  await page.waitForTimeout(wait)
  return page.locator('.preview__bar').innerText()
}

// PDF
await openFile('sample.pdf', 'application/pdf', 5000)
const pdfCanvas = await page.locator('.viewer-stage canvas').count()
const pdfNote = await page.locator('.preview__note').first().innerText().catch(() => '')
await page.screenshot({ path: `${OUT}/10-pdf.png` })
console.log('pdf canvas', pdfCanvas, 'note', JSON.stringify(pdfNote))
if (pdfCanvas === 0) failures.push('pdf viewer did not render any canvas')

// xlsx
await openFile('sample.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 4000)
const sheetCells = await page.locator('table.preview-spreadsheet td').count()
const tabs = await page.locator('.preview-toolbar ~ div button, button:has-text("附加")').count()
const xlsxText = await page.locator('.viewer-stage').innerText()
await page.screenshot({ path: `${OUT}/11-xlsx.png` })
console.log('xlsx cells', sheetCells, 'tabs', tabs, 'hasSheetName', xlsxText.includes('清单'))
if (sheetCells === 0) failures.push('xlsx viewer did not render cells')
if (!xlsxText.includes('清单')) failures.push('xlsx sheet name missing')

// zip
await openFile('sample.zip', 'application/zip', 3000)
const zipRows = await page.locator('.viewer-stage table tr').count()
const zipText = await page.locator('.viewer-stage').innerText()
await page.screenshot({ path: `${OUT}/12-zip.png` })
console.log('zip rows', zipRows, 'hasReadme', zipText.includes('a/readme.txt'))
if (!zipText.includes('a/readme.txt')) failures.push('zip listing missing entries')

// dxf
await openFile('sample.dxf', 'application/dxf', 4000)
const svgCount = await page.locator('.viewer-stage svg').count()
const cadNote = await page.locator('.preview__note').first().innerText().catch(() => '')
const layerText = await page.locator('.viewer-stage').innerText()
await page.screenshot({ path: `${OUT}/13-dxf.png` })
console.log('dxf svg', svgCount, 'note', JSON.stringify(cadNote), 'layers', layerText.includes('图层'))
if (svgCount === 0) failures.push('dxf viewer did not render svg')
if (!cadNote.includes('实体')) failures.push('dxf did not report entity count')

// stl (three.js)
await openFile('sample.stl', 'model/stl', 6000)
const canvas3d = await page.locator('.viewer-stage canvas').count()
const stlNote = await page.locator('.preview__note').first().innerText().catch(() => '')
await page.screenshot({ path: `${OUT}/14-stl.png` })
console.log('stl canvas', canvas3d, 'note', JSON.stringify(stlNote))
if (canvas3d === 0) failures.push('stl viewer did not render webgl canvas')

writeFileSync(`${OUT}/result.json`, JSON.stringify({ failures, errors }, null, 2))
console.log('failures', JSON.stringify(failures))
console.log('consoleErrors', JSON.stringify(errors.slice(0, 10)))
await browser.close()
process.exit(failures.length === 0 ? 0 : 1)
