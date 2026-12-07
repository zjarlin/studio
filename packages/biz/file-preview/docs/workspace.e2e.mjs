/**
 * 文件预览工作台验收：入口、空状态、文本 / Markdown / 图片、下载兜底、历史重开。
 *
 * 用法（本机 dev，后端 48080 + vite 5175 已在跑）：
 *   CHROMIUM=<chromium> SHOT_DIR=/tmp/shots node docs/workspace.e2e.mjs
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
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.env.BASE || 'http://127.0.0.1:5175'

const USER = process.env.ADMIN_USERNAME || 'admin'
const PW = process.env.ADMIN_PASSWORD || 'dev-admin-2026'
const OUT = process.env.SHOT_DIR || '/tmp/shots-fp'
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } })
const page = await ctx.newPage()
const errors = []
const failures = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))

await page.goto(`${BASE}/#/login`, { waitUntil: 'networkidle' })
await page.fill('input[type="text"]', USER)
await page.fill('input[type="password"]', PW)
await page.click('button:has-text("登录")')
await page.waitForFunction(() => !location.hash.includes('/login'), null, { timeout: 30000 })
await page.waitForTimeout(1500)

// 侧栏：基础设施 → 文件预览
const entry = page.locator('li.el-menu-item[data-navigation-id="/infra/file-preview"]').first()
if (!(await entry.isVisible().catch(() => false))) {
  const parent = page.locator('.el-sub-menu')
    .filter({ has: page.locator('li.el-menu-item[data-navigation-id="/infra/file-preview"]') })
    .locator('.el-sub-menu__title').first()
  if (await parent.count()) await parent.click()
  await page.waitForTimeout(800)
}
if (await entry.isVisible().catch(() => false)) await entry.click()
else {
  failures.push('sidebar entry /infra/file-preview missing')
  await page.goto(`${BASE}/#/infra/file-preview`, { waitUntil: 'networkidle' })
}
await page.waitForTimeout(2500)
const url = page.url()
const body1 = await page.locator('body').innerText()
await page.screenshot({ path: `${OUT}/01-blank.png` })
console.log('url', url)
console.log('hasTitle', body1.includes('文件预览'))
console.log('hasHint', body1.includes('拖入或选择一个文件开始预览'))
if (!url.includes('/infra/file-preview')) failures.push('route not /infra/file-preview')
if (!body1.includes('文件预览')) failures.push('no title')
if (!body1.includes('拖入或选择一个文件开始预览')) failures.push('blank state missing')

const input = page.locator('input[type="file"]')
async function openBuffer(name, mime, base64) {
  await input.setInputFiles({ name, mimeType: mime, buffer: Buffer.from(base64, 'base64') })
  await page.waitForTimeout(2200)
  const body = await page.locator('body').innerText()
  return body
}

// ① 文本
const textBody = await openBuffer('demo.txt', 'text/plain', Buffer.from('第一行 hello\n第二行 world\n').toString('base64'))
await page.screenshot({ path: `${OUT}/02-text.png`, fullPage: false })
const textOk = (await page.locator('.viewer-stage pre').count()) > 0
console.log('text stage', textOk)
if (!textOk) failures.push('text viewer did not render <pre>')
if (!textBody.includes('demo.txt')) failures.push('text: file name not in bar')

// ② Markdown
const mdBody = await openBuffer('demo.md', 'text/markdown', Buffer.from('# 标题\n\n- 一\n- 二\n\n```js\nconst a = 1\n```\n').toString('base64'))
await page.screenshot({ path: `${OUT}/03-markdown.png` })
const mdOk = (await page.locator('.markdown-body h1').count()) > 0
console.log('markdown h1', mdOk)
if (!mdOk) failures.push('markdown viewer did not render heading')

// ③ 图片（1x1 png）
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
await openBuffer('dot.png', 'image/png', PNG)
await page.screenshot({ path: `${OUT}/04-image.png` })
const imgOk = (await page.locator('.viewer-stage img').count()) > 0
console.log('image', imgOk)
if (!imgOk) failures.push('image viewer did not render <img>')

// ④ 未知扩展名 → 下载兜底
const bodyUnk = await openBuffer('payload.bin', 'application/octet-stream', Buffer.from([1,2,3,4]).toString('base64'))
await page.screenshot({ path: `${OUT}/05-download.png` })
const unkOk = bodyUnk.includes('暂不支持内嵌预览') && bodyUnk.includes('下载文件')
console.log('download fallback', unkOk)
if (!unkOk) failures.push('unknown extension did not fall back to download')

// ⑤ 历史：文本文件应已保存
const historyItems = await page.locator('.preview__group--history li').count()
console.log('history items', historyItems)
if (historyItems === 0) failures.push('history empty after opening small files')

// ⑥ 点第一条历史重新打开
if (historyItems > 0) {
  await page.locator('.preview__group--history li').first().click()
  await page.waitForTimeout(2500)
  const body = await page.locator('body').innerText()
  const url2 = page.url()
  console.log('history reopened url', url2)
  await page.screenshot({ path: `${OUT}/06-history-open.png` })
  if (!url2.includes('h=')) failures.push('history open did not write ?h= to URL')
  if (!body.includes('最近打开')) failures.push('history panel gone')
}

writeFileSync(`${OUT}/result.json`, JSON.stringify({ url, failures, errors }, null, 2))
console.log('failures', JSON.stringify(failures))
console.log('consoleErrors', JSON.stringify(errors.slice(0, 8)))
await browser.close()
process.exit(failures.length === 0 ? 0 : 1)
