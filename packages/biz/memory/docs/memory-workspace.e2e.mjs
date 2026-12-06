// 随心记工作台的浏览器验收（headless Chromium + 真实后端 + 真实库）。
//
// 前置：后端 48080（`bun run dev`，需要 `NOTE_VAULT_KEY`）、前端 5174（`bun run dev`），
// 且库里已有演示数据（3 条来源、一号泵/巡检手册两个节点及一条覆盖关系、1 个 SSH 主机）。
// 跑之前先确认这些数据都在：脚本末段会删掉自己新建的 Wiki 条目，但「分享撤销」是不可逆的。
//
// 用法：
//   API=http://127.0.0.1:48080 BASE=http://127.0.0.1:5174 \
//   CHROMIUM=/path/to/chromium SHOT_DIR=/tmp/memory-shots node memory-workspace.e2e.mjs
//
// 环境变量：
//   API       后端地址（默认 http://127.0.0.1:48080）
//   BASE      前端地址（默认 http://127.0.0.1:5174）
//   CHROMIUM  Chromium 可执行文件（默认读 CHROMIUM / PUPPETEER_EXECUTABLE_PATH）
//   SHOT_DIR  截图输出目录（默认 `frontend/views/memory/docs`）
//   USERNAME / PASSWORD  登录账号（默认 admin / dev-admin-2026）
import { chromium } from 'playwright-core'
const API = (process.env.API ?? 'http://127.0.0.1:48080').replace(/\/+$/, '')
const BASE = (process.env.BASE ?? 'http://127.0.0.1:5174').replace(/\/+$/, '')
const EXE = process.env.CHROMIUM ?? process.env.PUPPETEER_EXECUTABLE_PATH ?? ''
const docs = process.env.SHOT_DIR ?? new URL('../frontend/views/memory/docs', import.meta.url).pathname
const USERNAME = process.env.USERNAME ?? 'admin'
const PASSWORD = process.env.PASSWORD ?? 'dev-admin-2026'
const login = await (await fetch(API + '/admin-api/system/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'tenant-id': '1' }, body: JSON.stringify({ username: USERNAME, password: PASSWORD }) })).json()
const d = login.data
const info = await (await fetch(API + '/admin-api/system/auth/get-permission-info', { headers: { authorization: 'Bearer ' + d.accessToken, 'tenant-id': '2002', 'visit-tenant-id': '2002' } })).json()
const session = { mode: 'api', signedOut: false, accessToken: d.accessToken, refreshToken: d.refreshToken, userId: d.userId, tenantId: '2002', visitTenantId: '2002', permissions: info.data.permissions, roles: info.data.roles, expiresAt: d.expiresTime }
const browser = await chromium.launch({ headless: true, ...(EXE ? { executablePath: EXE } : {}), args: ['--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1.5 })
await ctx.addInitScript((s) => localStorage.setItem('aio-studio:session', JSON.stringify(s)), session)
const page = await ctx.newPage()
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
const failures = []
const log = (...a) => process.stdout.write(a.join(' ') + '\n')
const hash = () => page.evaluate(() => location.hash)
const mainText = () => page.locator('main').innerText()
const dialogOf = () => page.locator('.el-overlay:visible .com-dialog').last()
const confirmBox = async () => {
  const box = page.locator('.el-message-box:visible').last()
  await box.waitFor({ state: 'visible', timeout: 8000 })
  await box.getByRole('button', { name: '确定' }).click()
}
const step = async (name, fn) => {
  log('\n### ' + name)
  try { await fn() } catch (e) {
    failures.push(name + ': ' + (e instanceof Error ? e.message.split('\n')[0] : String(e)))
    log('FAILED: ' + (e instanceof Error ? e.message.split('\n').slice(0, 3).join(' | ') : String(e)))
    await page.screenshot({ path: '/tmp/e2e7-fail-' + name.replace(/[^a-z0-9]+/gi, '-') + '.png', fullPage: true }).catch(() => {})
    for (let i = 0; i < 3; i += 1) {
      if (await page.locator('.el-overlay-dialog:visible').count() === 0) break
      await page.keyboard.press('Escape').catch(() => {})
      await page.waitForTimeout(400)
    }
  }
}
const DEMO = '发布计划：周四上线 v2'

await page.goto(BASE + '/#/zhi-shi-gong-ju/memory', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(4500)

await step('list: demo title + redacted + image count', async () => {
  const text = await mainText()
  if (!text.includes(DEMO)) throw new Error('演示记录不在列表')
  if (text.includes('[[secret:')) throw new Error('列表漏出秘密内码')
  if (!text.includes('［保密字段］')) throw new Error('列表没有保密占位')
  if (!text.includes('1 张图片')) throw new Error('列表没显示图片数')
  await page.screenshot({ path: docs + '/01-workspace.png', fullPage: true })
  log('OK list')
})

await step('detail + original + reload restore', async () => {
  await page.locator('article').filter({ hasText: DEMO }).first().getByRole('button', { name: '查看详情' }).click()
  await page.waitForTimeout(1800)
  const noteHash = await hash()
  if (!noteHash.includes('note=')) throw new Error('详情没写 URL')
  const dialog = dialogOf()
  if (!(await dialog.innerText()).includes('记录详情')) throw new Error('详情没打开')
  if ((await dialog.innerText()).includes('S3cr3t!Demo')) throw new Error('公开正文泄露明文')
  await dialog.getByRole('button', { name: '查看原文' }).click()
  await page.waitForTimeout(1400)
  if (!(await dialog.innerText()).includes('S3cr3t!Demo')) throw new Error('原文没显示明文')
  await page.screenshot({ path: docs + '/02-note-detail.png', fullPage: true })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(4200)
  if (!(await dialogOf().isVisible().catch(() => false))) throw new Error('刷新后详情没恢复')
  if (await hash() !== noteHash) throw new Error('刷新后 URL 变了: ' + await hash())
  await dialogOf().getByRole('button', { name: '关闭' }).click()
  await page.waitForTimeout(1000)
  if ((await hash()).includes('note=')) throw new Error('关闭后 URL 还留着 note')
  log('OK detail/original/reload')
})

await step('graph -> node detail', async () => {
  await page.getByRole('tab', { name: '图谱', exact: true }).click()
  await page.waitForTimeout(2400)
  const nodes = await page.locator('svg[role=img] g[role=button]').count()
  if (nodes === 0) throw new Error('图谱没有节点')
  await page.screenshot({ path: docs + '/03-graph.png', fullPage: true })
  await page.locator('svg[role=img] g[role=button]').filter({ hasText: '巡检手册' }).first().click()
  await page.waitForTimeout(1800)
  if (!(await hash()).includes('node=')) throw new Error('点节点没写 URL')
  const dialog = dialogOf()
  if (!(await dialog.innerText()).includes('知识条目')) throw new Error('节点详情没打开')
  await page.screenshot({ path: docs + '/05-node-detail.png', fullPage: true })
  await dialog.getByRole('button', { name: '关闭' }).click()
  await page.waitForTimeout(900)
  if ((await hash()).includes('node=')) throw new Error('关闭后 URL 还留着 node')
  log('OK graph nodes=' + nodes)
})

await step('wiki create / edit / delete', async () => {
  await page.getByRole('tab', { name: 'Wiki', exact: true }).click()
  await page.waitForTimeout(2000)
  const title = '发布检查清单'
  await page.getByRole('button', { name: '新建条目' }).click()
  const dialog = dialogOf()
  await dialog.waitFor({ state: 'visible' })
  await dialog.locator('input').first().fill(title)
  await dialog.locator('textarea').fill('上线前逐项确认：\n- 迁移已执行\n- 备份可回滚\n- 告警静默已关闭\n\n关联 [[一号泵]] 与 [[巡检手册]]。')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForTimeout(2600)
  if (!(await mainText()).includes(title)) throw new Error('新条目没出现')
  const card = page.locator('article').filter({ hasText: title }).first()
  await card.getByRole('button', { name: '编辑条目' }).click()
  await dialog.waitFor({ state: 'visible' })
  await page.waitForTimeout(700)
  if (await dialog.locator('input').first().inputValue() !== title) throw new Error('编辑没回填标题')
  await dialog.locator('textarea').fill('上线前逐项确认：\n- 迁移已执行\n- 备份可回滚\n- 告警静默已关闭\n- 回滚脚本就绪\n\n关联 [[一号泵]] 与 [[巡检手册]]。')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForTimeout(2600)
  if (!(await mainText()).includes('回滚脚本就绪')) throw new Error('条目修改没生效')
  await page.waitForTimeout(900)
  await page.screenshot({ path: docs + '/04-wiki.png', fullPage: true })
  const card2 = page.locator('article').filter({ hasText: title }).first()
  await card2.getByRole('button', { name: '查看条目' }).click()
  await page.waitForTimeout(1600)
  await dialogOf().getByRole('button', { name: '删除条目' }).click()
  await confirmBox()
  await page.waitForTimeout(2600)
  if ((await mainText()).includes(title)) throw new Error('条目删除没生效')
  log('OK wiki create/edit/delete')
})

await step('share create / open / revoke', async () => {
  await page.getByRole('tab', { name: '随心记', exact: true }).click()
  await page.waitForTimeout(1600)
  await page.locator('article').filter({ hasText: DEMO }).first().getByRole('button', { name: '分享' }).click()
  const dialog = dialogOf()
  await dialog.waitFor({ state: 'visible' })
  await page.waitForTimeout(900)
  if (await dialog.getByRole('button', { name: '撤销分享' }).isEnabled()) {
    await dialog.getByRole('button', { name: '撤销分享' }).click()
    await confirmBox()
    await page.waitForTimeout(1600)
  }
  await dialog.getByRole('button', { name: '生成分享链接' }).click()
  await page.waitForTimeout(2400)
  const url = await dialog.locator('input').nth(1).inputValue()
  if (url !== BASE + '/admin-api/memory/share/' + url.slice(url.lastIndexOf('/') + 1)) throw new Error('分享地址不是当前站点 origin: ' + url)
  if (!/^https?:\/\/.*\/admin-api\/memory\/share\/[a-f0-9]{64}$/.test(url)) throw new Error('分享地址形状不对: ' + url)
  const res = await fetch(url)
  const html = await res.text()
  if (res.status !== 200 || !(res.headers.get('content-type') ?? '').includes('text/html')) throw new Error('分享页不是 200 HTML')
  if (html.includes('S3cr3t!Demo')) throw new Error('分享页泄露明文')
  if (!html.includes('保密字段')) throw new Error('分享页缺少占位')
  if (!html.includes('发布计划')) throw new Error('分享页缺正文')
  await page.screenshot({ path: docs + '/06-share.png', fullPage: true })
  await dialog.getByRole('button', { name: '撤销分享' }).click()
  await confirmBox()
  await page.waitForTimeout(2000)
  const html2 = await (await fetch(url)).text()
  if (html2.includes('保密字段') || !html2.includes('暂时无法打开')) throw new Error('撤销后语义不对')
  await dialog.getByRole('button', { name: '关闭' }).click()
  await page.waitForTimeout(700)
  log('OK share', url.slice(0, 60) + '…')
})

await step('ssh create / update / apply / verify / delete', async () => {
  const DEVICE = '11111111-2222-3333-4444-555555555555'
  await page.getByRole('tab', { name: 'SSH', exact: true }).click()
  await page.waitForTimeout(1800)
  await page.screenshot({ path: docs + '/07-ssh.png', fullPage: true })
  await page.getByRole('button', { name: '添加主机' }).click()
  const dialog = dialogOf()
  await dialog.waitFor({ state: 'visible' })
  await page.waitForTimeout(800)
  await dialog.locator('input').nth(0).fill('staging-box')
  await dialog.locator('input').nth(1).fill('10.2.3.4')
  await dialog.locator('input').nth(2).fill('deploy')
  await dialog.getByPlaceholder('配对设备 ID（UUID，必填）').fill(DEVICE)
  await page.screenshot({ path: docs + '/07-ssh-editor.png', fullPage: true })
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForTimeout(2600)
  if (!(await mainText()).includes('staging-box')) throw new Error('新主机没出现')
  const row = page.locator('article').filter({ hasText: 'staging-box' }).first()
  await row.getByRole('button', { name: '编辑 SSH 主机' }).click()
  await dialog.waitFor({ state: 'visible' })
  await page.waitForTimeout(700)
  await dialog.locator('input').nth(1).fill('10.9.9.9')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForTimeout(2600)
  if (!(await mainText()).includes('10.9.9.9')) throw new Error('主机修改没生效')
  await row.getByRole('button', { name: '重写配置' }).click()
  await confirmBox()
  await page.waitForTimeout(2200)
  const applyMsg = await page.locator('.el-message').last().innerText().catch(() => '')
  if (!applyMsg.includes('尚未接入')) throw new Error('apply 提示不对: ' + applyMsg)
  await row.getByRole('button', { name: '验证免密' }).click()
  await page.waitForTimeout(2200)
  const verifyMsg = await page.locator('.el-message').last().innerText().catch(() => '')
  if (!verifyMsg.includes('尚未接入')) throw new Error('verify 提示不对: ' + verifyMsg)
  await page.waitForTimeout(600)
  await page.screenshot({ path: docs + '/07-ssh.png', fullPage: true })
  await row.getByRole('button', { name: '删除 SSH 主机' }).click()
  await confirmBox()
  await page.waitForTimeout(2600)
  if ((await mainText()).includes('staging-box')) throw new Error('删除后主机还在')
  log('OK ssh crud + channel messages')
})

await step('import validate / save / cleanup', async () => {
  await page.getByRole('tab', { name: '随心记', exact: true }).click()
  await page.waitForTimeout(1500)
  await page.getByRole('button', { name: '导入资料' }).click()
  const dialog = dialogOf()
  await dialog.waitFor({ state: 'visible' })
  await page.waitForTimeout(600)
  await dialog.getByRole('button', { name: '导入', exact: true }).click()
  await page.waitForTimeout(800)
  const alert = await dialog.locator('.el-alert__title').innerText().catch(() => '')
  if (!alert.includes('请填写')) throw new Error('空导入没被拦: ' + alert)
  const title = '临时导入校验 ' + Date.now()
  await dialog.locator('input').nth(0).fill(title)
  await dialog.locator('textarea').fill('临时正文 token: temp-abc-123')
  await dialog.getByRole('button', { name: '导入', exact: true }).click()
  await page.waitForTimeout(3000)
  const row = page.locator('article').filter({ hasText: title }).first()
  if (!(await row.count())) throw new Error('导入结果没出现')
  if (!(await row.innerText()).includes('［保密字段］')) throw new Error('导入后没有保密占位')
  await row.getByRole('button', { name: '删除记录' }).click()
  await confirmBox()
  await page.waitForTimeout(2600)
  if ((await mainText()).includes(title)) throw new Error('临时导入没删掉')
  log('OK import')
})

await step('credentials reveal', async () => {
  await page.getByRole('tab', { name: '凭据', exact: true }).click()
  await page.waitForTimeout(1800)
  await page.getByRole('button', { name: '查看凭据' }).first().click()
  await page.waitForTimeout(1400)
  const dialog = dialogOf()
  if (!(await dialog.innerText()).includes('password')) throw new Error('凭据弹窗缺标签')
  await page.screenshot({ path: docs + '/08-credential.png', fullPage: true })
  await dialog.getByRole('button', { name: '关闭' }).click()
  await page.waitForTimeout(700)
  log('OK credential')
})

await step('pagination offset round-trip', async () => {
  await page.goto(BASE + '/#/zhi-shi-gong-ju/memory?tab=pending&offset=24', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(4200)
  if (!(await mainText()).includes('第 2 页')) throw new Error('offset=24 没显示第 2 页')
  const prev = page.getByRole('button', { name: '上一页' })
  if (await prev.isDisabled()) throw new Error('第 2 页上一页被禁用')
  await prev.click()
  await page.waitForTimeout(1800)
  if ((await hash()).includes('offset=')) throw new Error('回第一页后 offset 还在')
  log('OK pagination')
})

await step('invalid URL sanitize (fresh load)', async () => {
  await page.goto(BASE + '/#/zhi-shi-gong-ju/memory?tab=%E4%B9%B1%E5%86%99&offset=-5&status=nope&q=', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(4200)
  const h = decodeURIComponent(await hash())
  const active = await page.locator('.memory-tabs .el-tabs__item.is-active').innerText()
  if (h.includes('tab=') || h.includes('offset=') || h.includes('status=')) throw new Error('非法参数没被规范: ' + h)
  if (active.trim() !== '随心记') throw new Error('回落页签不对')
  log('OK sanitize ->', h)
})

await step('search + keepAlive sanitize keeps q', async () => {
  await page.locator('input[placeholder="搜索记录"]').fill('docker')
  await page.locator('input[placeholder="搜索记录"]').press('Enter')
  await page.waitForTimeout(2200)
  if (!(await mainText()).includes('docker compose')) throw new Error('搜索没命中')
  if (!(await hash()).includes('q=docker')) throw new Error('q 没写 URL')
  await page.evaluate(() => { location.hash = '#/zhi-shi-gong-ju/memory?q=docker&tab=nope&status=nope&offset=7' })
  await page.waitForTimeout(1800)
  const h = decodeURIComponent(await hash())
  if (h.includes('tab=nope') || h.includes('status=nope') || h.includes('offset=')) throw new Error('非法值没被规范: ' + h)
  if (!h.includes('q=docker')) throw new Error('无关参数被弄丢: ' + h)
  if (!(await mainText()).includes('docker compose')) throw new Error('规范后没按 q=docker 过滤')
  log('OK keepAlive sanitize ->', h)
})

await step('unknown space notice (fresh load)', async () => {
  await page.goto(BASE + '/#/zhi-shi-gong-ju/memory?space=deadbeef', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(4200)
  const text = await mainText()
  if (!text.includes('此知识空间不存在或无权访问')) throw new Error('未知空间没有提示')
  if (!text.includes('个人记忆')) throw new Error('未知空间没回落')
  log('OK unknown space')
})

await step('editor preview hint + no raw markup', async () => {
  await page.goto(BASE + '/#/zhi-shi-gong-ju/memory', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3500)
  await page.getByRole('button', { name: '写随心记' }).click()
  const dialog = dialogOf()
  await dialog.waitFor({ state: 'visible' })
  await page.waitForTimeout(600)
  if (!(await dialog.innerText()).includes('预览显示的是你正在写的原文')) throw new Error('预览提示不在')
  await dialog.locator('textarea').fill('# 预览\n\npassword=topsecret\n链接 [[一号泵]]')
  await dialog.getByRole('button', { name: '预览' }).click()
  await page.waitForTimeout(800)
  const html = await dialog.locator('.el-dialog__body').innerHTML()
  if (html.includes('[[')) throw new Error('预览漏出 wiki 原始标记')
  if (!html.includes('一号泵')) throw new Error('预览没渲染 wiki 文本')
  await dialog.getByRole('button', { name: '取消' }).click()
  await page.waitForTimeout(700)
  log('OK preview')
})

log('\n=== failures ===')
log(failures.join('\n') || '(none)')
log('\n=== console errors ===')
log(errors.join('\n') || '(none)')
await browser.close()
if (failures.length > 0 || errors.length > 0) process.exitCode = 1
