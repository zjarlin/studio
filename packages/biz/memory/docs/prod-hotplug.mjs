import { chromium } from 'playwright-core'
// 生产热插拔验收：卸载 → 页面路由消失 → 重装 → 数据回来。
// 用法：CHROMIUM=<chromium> PW=$(cat <admin-password>) node studio/packages/biz/memory/docs/prod-hotplug.mjs "$PW"
import { mkdirSync } from 'node:fs'
const BASE = process.env.BASE || 'https://aio-studio.lyokm.cn'
const PW = process.argv[2]
const out = process.env.SHOT_DIR || new URL('./_shots/', import.meta.url).pathname
mkdirSync(out, { recursive: true })
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']})
const ctx=await browser.newContext({viewport:{width:1440,height:900}})
const page=await ctx.newPage()
const errs=[]
page.on('console',m=>{if(m.type()==='error')errs.push(m.text())})
const card = () => page.locator('article.plugin-card').filter({ hasText: '加密笔记与知识资料收件' }).first()
// 侧栏判据：菜单项（li.el-menu-item）里有没有「随心记」。
// 不要用 a[href]：宿主菜单是 el-menu 的 li 项、点路由不靠 href（2026-12-06 实测）。
const sidebarMemory = async () => (await page.locator('li.el-menu-item', { hasText: '随心记' }).count()) > 0

await page.goto(`${BASE}/#/login`,{waitUntil:'networkidle'})
const ADMIN_USERNAME = process.env.ADMIN_USERNAME?.trim() || 'admin'
await page.fill('input[type="text"]', ADMIN_USERNAME); await page.fill('input[type="password"]', PW)
await page.click('button:has-text("登录")')
// 等「离开登录页」而不是固定 sleep：慢的时候 3.5s 不够，后面就整段找不到卡片。
await page.waitForFunction(() => !location.hash.includes('/login'), null, { timeout: 20000 })
await page.waitForTimeout(1200)
await page.goto(`${BASE}/#/extensions/market`,{waitUntil:'networkidle'})
await page.waitForSelector('article.plugin-card', { timeout: 20000 })
await page.waitForTimeout(800)

console.log('cards', await card().count())
console.log('sidebar has 随心记 BEFORE =', await sidebarMemory(), '| card:', JSON.stringify((await card().innerText()).replace(/\n+/g,' ').slice(0,80)))

async function toggle(label){
  await card().locator('button').first().click()
  await page.waitForTimeout(1000)
  const dlg = page.locator('.el-message-box, .el-dialog').first()
  if (await dlg.count()) {
    console.log(label, 'dialog:', JSON.stringify((await dlg.innerText()).replace(/\n+/g,' ').slice(0,100)))
    await dlg.locator('button:has-text("确定"), button:has-text("确认")').first().click()
    await page.waitForTimeout(2500)
  } else { console.log(label, 'no dialog') }
}
await toggle('uninstall')
await page.screenshot({path:`${out}/05-market-uninstalled.png`})
console.log('sidebar has 随心记 AFTER UNINSTALL =', await sidebarMemory())
console.log('card now:', JSON.stringify((await card().innerText()).replace(/\n+/g,' ').slice(0,80)))

await page.goto(`${BASE}/#/zhi-shi-gong-ju/memory`,{waitUntil:'networkidle'}); await page.waitForTimeout(3500)
const t1=await page.locator('body').innerText()
console.log('memory page after uninstall: url=',page.url(),'| 个人记忆 =',t1.includes('个人记忆'),'| len',t1.length)
await page.screenshot({path:`${out}/06-memory-after-uninstall.png`})

await page.goto(`${BASE}/#/extensions/market`,{waitUntil:'networkidle'}); await page.waitForTimeout(2500)
await toggle('install')
await page.screenshot({path:`${out}/07-market-reinstalled.png`})
console.log('sidebar has 随心记 AFTER REINSTALL =', await sidebarMemory())
await page.goto(`${BASE}/#/zhi-shi-gong-ju/memory`,{waitUntil:'networkidle'}); await page.waitForTimeout(4500)
const t2=await page.locator('body').innerText()
console.log('memory page after reinstall: 个人记忆 =',t2.includes('个人记忆'),'| 597 =',t2.includes('597'),'| len',t2.length)
await page.screenshot({path:`${out}/08-memory-reinstalled.png`})
console.log('consoleErrors', JSON.stringify(errs.slice(0,5)))
await browser.close()
