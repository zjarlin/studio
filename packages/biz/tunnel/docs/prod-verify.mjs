/**
 * 隧道门户生产验收（182 / https://aio-studio.lyokm.cn）。
 *
 * 用法：
 *   CHROMIUM=<chromium> ADMIN_USERNAME=zjarlin SHOT_DIR=/tmp/shots node prod-verify.mjs "$(cat /srv/aio-studio-artifacts/admin-password)"
 *
 * 口令**不写进仓库**：182 上它只存在于 `/srv/aio-studio-artifacts/admin-password`（0600）。
 *
 * 为什么先点侧栏而不是直接 goto：
 * 这一页挂在「基础设施」目录下（`/infra/tunnel`），真实用户路径是在侧栏里点进来。
 * 上一版脚本把地址写成了 `/#/tunnel`，被兜底路由踢回 `/#/home`，看起来像路由坏了。
 * 现在按「登录 → 点侧栏入口」走一遍，再断言 URL 与页面内容，既验收路由也验收入口。
 */
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
const BASE = process.env.BASE || 'https://aio-studio.lyokm.cn'
const PW = process.argv[2]
const ADMIN_USERNAME = process.env.ADMIN_USERNAME?.trim() || 'admin'
const out = process.env.SHOT_DIR || new URL('./_shots/', import.meta.url).pathname
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
const failures = []

await page.goto(`${BASE}/#/login`, { waitUntil: 'networkidle' })
await page.fill('input[type="text"]', ADMIN_USERNAME)
await page.fill('input[type="password"]', PW)
await page.click('button:has-text("登录")')
await page.waitForFunction(() => !location.hash.includes('/login'), null, { timeout: 20000 })
await page.waitForTimeout(1500)
await page.screenshot({ path: `${out}/01-home.png` })

// 侧栏：先展开「基础设施」，再点「隧道门户」。
//
// 判据必须是 **可见性**，不是 DOM 计数：折叠状态下的子项仍在 DOM 里
// （`el-menu-item` 计数为 1），计数判据会跳过展开、然后点一个不可见元素直到超时。
const entry = page.locator('li.el-menu-item[data-navigation-id="/infra/tunnel"]').first()
if (!(await entry.isVisible().catch(() => false))) {
  const parent = page
    .locator('.el-sub-menu')
    .filter({ has: page.locator('li.el-menu-item[data-navigation-id="/infra/tunnel"]') })
    .locator('.el-sub-menu__title')
    .first()
  if (await parent.count()) await parent.click()
  await page.waitForTimeout(800)
}
if (await entry.isVisible().catch(() => false)) {
  await entry.click()
} else {
  failures.push('sidebar entry missing or hidden')
  await page.goto(`${BASE}/#/infra/tunnel`, { waitUntil: 'networkidle' })
}
await page.waitForTimeout(4000)
const body = await page.locator('body').innerText()
const reached = page.url()
await page.screenshot({ path: `${out}/02-tunnel.png`, fullPage: true })

console.log('url', reached)
console.log('hasTitle', body.includes('隧道门户'))
console.log('hasEngine', body.includes('引擎已连接'))
console.log('hasSuffix', body.includes('lyokm.cn'))
console.log('hasAlias', body.includes('aio-studio'))
const rows = await page.locator('.el-table__body tbody tr').count()
console.log('tableRows', rows)
const sidebar = await page.locator('li.el-menu-item, .el-sub-menu__title', { hasText: '隧道门户' }).count()
console.log('sidebar', sidebar)

if (!reached.includes('/infra/tunnel')) failures.push('route not /infra/tunnel')
if (!body.includes('隧道门户')) failures.push('no title')
if (!body.includes('引擎已连接')) failures.push('engine not ready')
if (!body.includes('lyokm.cn')) failures.push('no suffix')
if (rows === 0) failures.push('no rows')
if (sidebar === 0) failures.push('sidebar entry missing')

// 复制命令那一块必须真实可执行（不是占位文案）。
const commandBlock = await page.locator('code, pre').allInnerTexts()
const hasCommand = commandBlock.some((text) => text.includes('tunnel'))
console.log('hasCopyCommand', hasCommand)
if (!hasCommand) failures.push('no copy command')

await page.screenshot({ path: `${out}/03-tunnel-full.png`, fullPage: true })
console.log('failures', JSON.stringify(failures))
console.log('consoleErrors', JSON.stringify(errors.slice(0, 5)))
await browser.close()
process.exit(failures.length === 0 ? 0 : 1)
