import { chromium } from 'playwright-core'

const nix = '/nix/store/ixzvfwsdqbc8adlgqmwps0kw2xd5y4d9-chromium-libs/lib'
const libraryPath = [nix, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')
const browser = await chromium.launch({
  executablePath: `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`,
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: libraryPath },
})
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
await page.goto('http://127.0.0.1:3000/', { waitUntil: 'networkidle' })
await page.waitForTimeout(1500)

const report = {}
const menu = page.locator('.app-header-menu .bui-menu').first()
report.hasBuiMenu = await menu.count()
report.uiStyle = await page.evaluate(() => document.documentElement.dataset.uiStyle)
report.menuClass = report.hasBuiMenu ? await menu.getAttribute('class') : null

const title = page.locator('.app-header-menu .bui-menu__submenu-title', { hasText: '系统管理' }).first()
if (await title.count()) {
  await title.click()
  await page.waitForTimeout(300)
  const popup = page.locator('.app-header-menu .bui-menu__children').first()
  report.popupCount = await popup.count()
  if (report.popupCount) {
    report.popup = await popup.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const titleEl = el.parentElement?.querySelector('.bui-menu__submenu-title')
      const tr = titleEl?.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + 20, r.top + 12)
      return {
        position: getComputedStyle(el).position,
        zIndex: getComputedStyle(el).zIndex,
        rect: { left: r.left, top: r.top, width: r.width, height: r.height },
        titleRect: tr ? { left: tr.left, top: tr.top, right: tr.right, bottom: tr.bottom, height: tr.height } : null,
        hitInside: !!hit && el.contains(hit),
        hitClass: hit && 'className' in hit ? String(hit.className).slice(0, 80) : null,
        items: [...el.querySelectorAll('.bui-menu__item')].map((n) => n.textContent?.trim()).slice(0, 8),
        viewport: { w: document.documentElement.clientWidth, h: window.innerHeight },
      }
    })
    await page.screenshot({ path: '/tmp/std-menu-open.png' })
  }
}
report.errors = errors.slice(0, 10)
console.log(JSON.stringify(report, null, 2))
await browser.close()
