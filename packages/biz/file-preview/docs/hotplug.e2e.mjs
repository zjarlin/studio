/**
 * 文件预览热插拔验收：市场里卸载 → 侧栏入口与直达路由一起失效；装回 → 全部恢复。
 *
 * 用法：
 *   CHROMIUM=<chromium> SHOT_DIR=/tmp/shots node docs/hotplug.e2e.mjs            # 本机 dev
 *   BASE=https://aio-studio.lyokm.cn ADMIN_USERNAME=zjarlin SHOT_DIR=/tmp/x \
 *     node docs/hotplug.e2e.mjs "$(cat /srv/aio-studio-artifacts/admin-password)"   # 生产 182
 *
 * ## 为什么这里要「写完再 reload」
 *
 * 市场开关走 `PUT /system/runtime-plugin`，它改的是**注册表**（库里的 `enabled`）。
 * 浏览器里的运行期 Fiber 只在启动/恢复时按注册表装配，所以要验证「下次进站是不是
 * 真的没这个页面」，必须 reload 一次 —— 不 reload 只看卡片变灰，等于没验。
 *
 * 判据是**可见性**而不是 DOM 计数：折叠目录里的子项仍在 DOM 里（计数为 1），
 * 拿计数当判据会跳过展开、然后点一个不可见元素直到超时。
 */
import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.env.BASE || 'http://127.0.0.1:5175'
const USER = process.env.ADMIN_USERNAME || 'admin'
const PW = process.env.ADMIN_PASSWORD || process.argv[2] || 'dev-admin-2026'
const OUT = process.env.SHOT_DIR || '/tmp/shots-fp-hotplug'
const ENTRY = 'li.el-menu-item[data-navigation-id="/infra/file-preview"]'
const PLUGIN_ID = 'file-preview/workspace'
mkdirSync(OUT, { recursive: true })

const failures = []
const errors = []
const api = `${BASE}/admin-api`

/** 用真实登录端点拿令牌：直接 curl 写的令牌与浏览器会话不同源，容易验成假阳性。 */
async function accessToken() {
  const response = await fetch(`${api}/system/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: USER, password: PW }),
  })
  const payload = await response.json()
  const token = payload?.data?.accessToken
  if (typeof token !== 'string' || token === '') throw new Error(`登录失败：${response.status}`)
  return token
}

/**
 * 切换市场条目的开关，走**和市场按钮同一条**请求。
 *
 * 请求体必须是 `{ id, options: { name, enabled, sort } }`：`PUT` 的判定里
 * 「没有 `options`」等价于**删除这一行**（`entryChangeKind() === 'remove'`）。
 * 写成 `{ id, enabled }` 时服务端不报错、返回 200，但它只是删了一行 ——
 * 实测过一次「卸载后入口还在」，原因就在这里，不是热插拔坏了。
 */
async function setEnabled(token, enabled) {
  const response = await fetch(`${api}/system/runtime-plugin`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({
      id: PLUGIN_ID,
      options: { name: 'file-preview/workspace', enabled, sort: 0 },
    }),
  })
  if (!response.ok) throw new Error(`切换 ${PLUGIN_ID}=${enabled} 失败：${response.status}`)
  return response.json()
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))

async function login() {
  await page.goto(`${BASE}/#/login`, { waitUntil: 'networkidle' })
  await page.fill('input[type="text"]', USER)
  await page.fill('input[type="password"]', PW)
  await page.click('button:has-text("登录")')
  await page.waitForFunction(() => !location.hash.includes('/login'), null, { timeout: 30000 })
  await page.waitForTimeout(1500)
}

/** 侧栏入口是否可见；折叠时先展开「基础设施」。 */
async function entryVisible() {
  const entry = page.locator(ENTRY).first()
  if (await entry.isVisible().catch(() => false)) return true
  const parent = page.locator('.el-sub-menu')
    .filter({ has: page.locator(ENTRY) })
    .locator('.el-sub-menu__title').first()
  if (await parent.count()) await parent.click()
  await page.waitForTimeout(700)
  return entry.isVisible().catch(() => false)
}

/** 直达页面：被兜底路由踢走 = URL 里不再有 file-preview。 */
async function directNavigation() {
  await page.goto(`${BASE}/#/infra/file-preview`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(2500)
  const url = page.url()
  const body = await page.locator('body').innerText()
  return { url, reached: url.includes('file-preview'), hasWorkspace: body.includes('最近打开') }
}

const token = await accessToken()
await login()
const initial = await entryVisible()
if (!initial) failures.push('初始状态看不到侧栏入口（应先装好再验卸载）')
const installed = await directNavigation()
if (!installed.reached) failures.push('初始状态下直达 /#/infra/file-preview 被踢走')
console.log('initial entry', initial, 'direct', installed.url)

// ── 卸载 ────────────────────────────────────────────────────────────────
await setEnabled(token, false)
await page.reload({ waitUntil: 'networkidle' })
await page.waitForTimeout(3000)
const goneEntry = await entryVisible()
if (goneEntry) failures.push('卸载后侧栏入口仍然可见')
await page.screenshot({ path: `${OUT}/20-uninstalled.png` })
const goneDirect = await directNavigation()
if (goneDirect.reached) failures.push('卸载后直达 /#/infra/file-preview 仍然可达')
if (goneDirect.hasWorkspace) failures.push('卸载后页面内容仍然渲染')
console.log('after uninstall entry', goneEntry, 'direct', goneDirect.url)

// ── 装回 ────────────────────────────────────────────────────────────────
await setEnabled(token, true)
await page.goto(`${BASE}/#/home`, { waitUntil: 'networkidle' })
await page.reload({ waitUntil: 'networkidle' })
await page.waitForTimeout(3000)
const backEntry = await entryVisible()
if (!backEntry) failures.push('装回后侧栏入口没有恢复')
const backDirect = await directNavigation()
if (!backDirect.reached) failures.push('装回后直达地址又被踢走')
if (!backDirect.hasWorkspace) failures.push('装回后页面内容没有渲染')
await page.screenshot({ path: `${OUT}/21-reinstalled.png` })
console.log('after reinstall entry', backEntry, 'direct', backDirect.url)

writeFileSync(`${OUT}/hotplug-result.json`, JSON.stringify({ failures, errors }, null, 2))
console.log('failures', JSON.stringify(failures))
console.log('consoleErrors', JSON.stringify(errors.slice(0, 10)))
await browser.close()
process.exit(failures.length === 0 ? 0 : 1)
