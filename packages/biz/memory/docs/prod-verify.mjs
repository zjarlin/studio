import { chromium } from 'playwright-core'

// 生产站点验收：登录 → 市场条目 → 随心记工作台（含迁移数据）。
// 用法：CHROMIUM=<chromium> node studio/packages/biz/memory/docs/prod-verify.mjs "$PW"
// 必填环境变量：CHROMIUM（chromium 可执行文件）
// 可选环境变量：BASE（默认生产域名）、SHOT_DIR（截图目录，默认本文件同级 ./_shots/）、
//   ADMIN_USERNAME（默认 admin —— 部署改过管理员登录名时必须同步设成新名字，
//   否则这条验收会红在「登录失败」而站点本身是好的）
const BASE = process.env.BASE || 'https://aio-studio.lyokm.cn'
const ADMIN_USERNAME = process.env.ADMIN_USERNAME?.trim() || 'admin'
const PW = process.argv[2]
const out = process.env.SHOT_DIR || new URL('./_shots/', import.meta.url).pathname
import { mkdirSync } from 'node:fs'
mkdirSync(out, { recursive: true })
// 生产站点用公共 CA 证书（aio-plugin-tunnel DNS-01 签发）：默认**不**忽略证书错误，
// 让「浏览器受信链」也成为验收项；内网私有 CA 环境用 IGNORE_TLS=1 显式降级。
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ['--no-sandbox'],
})
const context = await browser.newContext({
  ignoreHTTPSErrors: process.env.IGNORE_TLS === '1',
  viewport: { width: 1440, height: 900 },
})
const page = await context.newPage()
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
const failures = []

await page.goto(`${BASE}/#/login`, { waitUntil: 'networkidle' })
await page.screenshot({ path: `${out}/01-login.png` })
await page.fill('input[placeholder*="账号"], input[placeholder*="用户"], input[type="text"]', ADMIN_USERNAME)
await page.fill('input[type="password"]', PW)
await page.click('button:has-text("登录")')
await page.waitForTimeout(4000)
const url1 = page.url()
if (url1.includes('/login') || url1.endsWith('#')) failures.push('login: still on login page ' + url1)
await page.screenshot({ path: `${out}/02-home.png` })

await page.goto(`${BASE}/#/extensions/market`, { waitUntil: 'networkidle' })
await page.waitForTimeout(3000)
const marketText = await page.locator('body').innerText()
const marketHasMemory = marketText.includes('随心记')
if (!marketHasMemory) failures.push('market: no 随心记')
await page.screenshot({ path: `${out}/03-market.png` })

await page.goto(`${BASE}/#/zhi-shi-gong-ju/memory`, { waitUntil: 'networkidle' })
await page.waitForTimeout(5000)
const body = await page.locator('body').innerText()
await page.screenshot({ path: `${out}/04-memory.png` })
const hasSpace = body.includes('个人记忆')
if (!hasSpace) failures.push('memory: no 个人记忆 space')

const report = {
  loginUrl: url1,
  marketHasMemory,
  memoryPageUrl: page.url(),
  hasSpace,
  noteCountInText: (body.match(/597|568|94/g) || []).slice(0, 10),
  textHead: body.slice(0, 600),
  consoleErrors: errors.slice(0, 8),
  failures,
}
console.log(JSON.stringify(report, null, 2))
await browser.close()
process.exit(failures.length ? 1 : 0)
