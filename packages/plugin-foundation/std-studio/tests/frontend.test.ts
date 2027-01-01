import { test, expect } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { createRegistry, contribute, findPageByPath, resolvePagePath } from '../frontend/kernel/registry'
import { buildShellMenu, flattenShellMenu, shellMenuPages, shellNavigationItems } from '../frontend/plugins/layout/menu'
import { normalizeSettings, type Settings } from '../frontend/plugins/settings/model'
import { applyTheme } from '../frontend/plugins/settings/brand'
import { readFileSync } from 'node:fs'
import { canUseDevTools } from '../frontend/devtools-access'
import { applyTabCommand, closeTab, upsertTab } from '../frontend/plugins/layout/pageTabs.mjs'
import { getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_PERMISSION } from '@zjarlin/ui-ports/shared/permission'
import { computed, ref } from 'vue'
import { installHostPorts } from '../frontend/plugins/auth/host-ports'
import type { Session } from '../frontend/plugins/auth'

test('同一路径只保留最后落点，批量关闭保留首页', () => {
  const tabs = [
    { key: '/', path: '/' },
    { key: '/demo', path: '/demo' },
  ]
  const updated = upsertTab(tabs, { key: '/demo', path: '/demo?q=abc' })
  expect(updated).toHaveLength(2)
  expect(updated[1].path).toBe('/demo?q=abc')
  expect(closeTab(updated, '/demo').next).toEqual(tabs[0])
  expect(applyTabCommand(updated, 'closeAll', '/demo', '/')).toEqual([tabs[0]])
})

test('布局就绪后才注册页面与工具，卸载自动回收', async () => {
  const root = new Context()
  const registry = createRegistry()
  const consumer = root.plugin({
    name: 'consumer',
    inject: ['std:layout'],
    apply(ctx) {
      const page = { id: 'demo', title: 'Demo', mount() {} }
      contribute(ctx, page)
      contribute(ctx, { ...page, slot: 'header' })
    },
  })
  await consumer
  expect(consumer.state).toBe(0)
  expect(registry.pages.size).toBe(0)
  const provider = root.plugin({
    name: 'layout',
    apply(ctx) {
      ctx.provide('std:layout', registry)
    },
  })
  await provider
  await Bun.sleep(0)
  expect(consumer.state).toBe(2)
  expect(registry.slots.size).toBe(1)
  expect(registry.pages.has('demo')).toBe(true)
  await consumer.dispose()
  expect(registry.pages.size + registry.slots.size).toBe(0)
  await provider.dispose()
})


test('registerPage 的菜单路径、层级、排序与按钮声明进入壳导航', () => {
  const registry = createRegistry()
  registry.register('page', {
    id: 'notice',
    title: '公告管理',
    layout: 'mobile',
    menu: { parentName: ['系统管理', '消息中心'], parent: '/system', path: '/system/notices', order: 20, permission: 'system:notice:view' },
    actions: [{ id: 'publish', name: '发布', permission: 'system:notice:publish' }],
    mount() {},
  })
  registry.register('page', { id: 'account', title: '账号管理', menu: { parentName: '系统管理', order: 10 }, mount() {} })
  registry.register('page', { id: 'hidden', title: '详情', menu: { path: '/system/notices/detail', hidden: true }, mount() {} })
  expect(resolvePagePath(registry.pages.get('notice')!)).toBe('/system/notices')
  expect(resolvePagePath(registry.pages.get('account')!)).toBe('/account')
  expect(registry.pages.get('notice')?.actions?.[0]?.permission).toBe('system:notice:publish')
  expect(registry.pages.get('notice')?.layout).toBe('mobile')
  const menu = buildShellMenu(Array.from(registry.pages.values()))
  expect(menu[0]?.title).toBe('系统管理')
  expect(menu[0]?.children?.[0]?.title).toBe('账号管理')
  expect(flattenShellMenu(menu).map((item) => item.path)).toEqual(['/account', '/system/notices'])
  const items = shellNavigationItems(menu)
  expect(items[0]).toMatchObject({ id: 'dir:/系统管理', label: '系统管理' })
  expect(items[0]?.children?.map((item) => item.id)).toEqual(['/account', 'dir:/系统管理/消息中心'])
  expect(items[0]?.children?.[0]).toMatchObject({ label: '账号管理' })
  expect(items[0]?.children?.[1]?.children?.[0]).toMatchObject({
    id: '/system/notices',
    label: '公告管理',
  })
  expect(() => registry.register('page', { id: 'duplicate', title: '冲突', menu: { path: '/system/notices' }, mount() {} })).toThrow('菜单路径冲突')
})

test('刷新时插件页面稍后注册仍能解析移动端布局', () => {
  const registry = createRegistry()
  const routePath = ref('/iot-mobile/mobile')
  const page = computed(() => findPageByPath(registry.pages, routePath.value))

  expect(page.value).toBeUndefined()
  registry.register('page', {
    id: 'iot-mobile-mobile',
    title: '移动端内容',
    layout: 'mobile',
    menu: { path: routePath.value, hidden: true },
    mount() {},
  })
  expect(page.value?.layout).toBe('mobile')
})

test('隐藏的插件市场页面不进入顶部菜单，但仍保留可访问路径', () => {
  const registry = createRegistry()
  registry.register('page', {
    id: 'market',
    title: '插件市场',
    icon: 'grid',
    menu: { path: '/market', hidden: true },
    mount() {},
  })
  registry.register('slot', {
    slot: 'header',
    id: 'marketplace',
    title: '插件市场',
    icon: 'grid',
    mount() {},
  })
  expect(buildShellMenu(Array.from(registry.pages.values()))).toEqual([])
  expect(shellMenuPages(Array.from(registry.pages.values()))).toEqual([])
  expect(resolvePagePath(registry.pages.get('market')!)).toBe('/market')
  expect(registry.slots.has('header:marketplace')).toBe(true)

  // SCADA 的隐藏启动页需要独占根路径；插件市场不能再以空 id 隐式占用 '/'。
  expect(() => registry.register('page', {
    id: 'scada-startup',
    title: '启动画面',
    layout: 'fullscreen',
    menu: { path: '/', hidden: true },
    mount() {},
  })).not.toThrow()
  expect(resolvePagePath(registry.pages.get('scada-startup')!)).toBe('/')
})

test('设置升级读取旧键语义，并拒绝非法菜单形态', () => {
  const fallback: Settings = {
    dark: false,
    showTagsView: true,
    showTagsIcon: true,
    showLogo: true,
    showBreadcrumb: true,
    autoHideHeader: false,
    headerCollapsed: false,
    uniqueOpened: true,
    menuMode: 'top',
    collapsed: false,
    compact: false,
    pageAgentPanelPosition: 'top',
    title: 'Std Studio',
    logo: '',
    themeColor: '#2876ef',
  }
  const migrated = normalizeSettings(
    {
      showTabs: false,
      showIcons: false,
      showBrand: false,
      autoHideHeader: true,
      headerCollapsed: true,
      menuMode: 'invalid',
    },
    fallback,
  )
  expect(migrated).toMatchObject({
    showTagsView: false,
    showTagsIcon: false,
    showLogo: false,
    autoHideHeader: true,
    headerCollapsed: true,
    menuMode: 'top',
  })
  const current = normalizeSettings(
    { showTabs: true, showTagsView: false, showIcons: true, showTagsIcon: false },
    fallback,
  )
  expect(current).toMatchObject({ showTagsView: false, showTagsIcon: false })
  expect(normalizeSettings({ menuMode: 'columns' }, fallback).menuMode).toBe('columns')
  expect(normalizeSettings({ autoHideHeader: 'yes' }, fallback).autoHideHeader).toBe(false)
  expect(normalizeSettings({ headerCollapsed: 'yes' }, fallback).headerCollapsed).toBe(false)
  expect(normalizeSettings({}, fallback).pageAgentPanelPosition).toBe('top')
  expect(normalizeSettings({ pageAgentPanelPosition: 'bottom' }, fallback).pageAgentPanelPosition).toBe('bottom')
  expect(normalizeSettings({ pageAgentPanelPosition: 'side' }, fallback).pageAgentPanelPosition).toBe('top')
})

test('主题投影始终显式写入 light 或 dark，供插件与画布共享识别', () => {
  const classes = new Set<string>()
  const properties = new Map<string, string>()
  const root = {
    classList: {
      toggle(name: string, force: boolean) {
        if (force) classes.add(name)
        else classes.delete(name)
      },
    },
    style: {
      colorScheme: '',
      setProperty(name: string, value: string) {
        properties.set(name, value)
      },
    },
  } as unknown as HTMLElement

  applyTheme(root, { dark: false, themeColor: '#2876ef', logo: '' })
  expect([...classes].sort()).toEqual(['light'])
  expect(properties.get('--el-color-primary')).toBe('#2876ef')

  applyTheme(root, { dark: true, themeColor: '#2876ef', logo: '' })
  expect([...classes].sort()).toEqual(['dark'])

  applyTheme(root, { dark: false, themeColor: 'invalid', logo: '' })
  expect(classes.has('light')).toBe(true)
  expect(properties.get('--el-color-primary')).toBe('#2876ef')
})

test('DevTools 只放行管理员与匿名超管', () => {
  expect(canUseDevTools({ role: 'admin' })).toBe(true)
  expect(canUseDevTools({ role: 'admin', anonymous: true })).toBe(true)
  expect(canUseDevTools({ role: 'operator', anonymous: false })).toBe(false)
  expect(canUseDevTools({ role: 'viewer', anonymous: false })).toBe(false)
  expect(canUseDevTools(null)).toBe(false)
})

test('匿名会话通过共享权限端口放行图元菜单，普通只读会话仍被拒绝', async () => {
  const principal = ref({
    user: 'anonymous',
    tenant: 'default',
    role: 'admin' as const,
    anonymous: true,
  })
  const dispose = installHostPorts({
    principal,
    logout: async () => {},
    switchTenant: async () => {},
  })
  try {
    const permission = getServiceOptional(HOST_PERMISSION)
    expect(permission?.checkPermi(['scada:symbol:access'])).toBe(true)

    principal.value = {
      user: 'viewer',
      tenant: 'default',
      role: 'viewer' as const,
      anonymous: false,
    }
    expect(permission?.checkPermi(['scada:symbol:access'])).toBe(false)
  } finally {
    dispose()
  }
})

test('设置中心包含「关于」区且版本端点已接线', () => {
  const drawer = readFileSync(new URL('../frontend/plugins/settings/SettingsDrawer.vue', import.meta.url), 'utf8')
  expect(drawer).toContain('AboutSection')
  const server = readFileSync(new URL('../backend/server.ts', import.meta.url), 'utf8')
  expect(server).toContain('/api/about')
})

test('空正文/非 JSON 响应报出来源与状态，不再把 JSON 解析异常原文丢给界面', async () => {
  const root = new Context()
  const replies = [
    Response.json({ user: 'admin', tenant: 'default', role: 'admin' }),
    // 网关在上游重启时回 502 且正文为空。
    new Response('', { status: 502 }),
    // 服务端自己的业务错误正文仍然优先展示。
    Response.json('仅管理员可管理插件', { status: 403 }),
    // 成功状态却空正文：也要说清是哪个接口。
    new Response('', { status: 200 }),
  ]
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () => replies.shift()!) as typeof fetch
  try {
    const plugin = (await import('../frontend/plugins/auth/index.ts')).default
    await root.plugin(plugin)
    const session = root.get('std:auth') as Session
    await expect(session.request('market')).rejects.toThrow('请求失败（HTTP 502，market）')
    await expect(session.request('views')).rejects.toThrow('仅管理员可管理插件')
    await expect(session.request('market')).rejects.toThrow('服务返回空响应（HTTP 200，market）')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Blender 壳层主色取页面主题色，不拿深色主题的浅蓝强调色当激活页签底色', () => {
  const shellCss = readFileSync(new URL('../frontend/shell.css', import.meta.url), 'utf8')
  const block = shellCss.match(/html\[data-ui-style='blender'\]\s*\{([^}]*)\}/)?.[1] ?? ''
  // --bui-accent / --bui-accent-hover 在深色主题下是 #4772b3/#5688d0；
  // 直接当 --el-color-primary 会让激活页签的亮蓝字与 12% 蓝底同色系撞车。
  expect(block).toMatch(/--el-color-primary:\s*var\(--el-color-primary-base/)
  expect(block).not.toMatch(/--el-color-primary:\s*var\(--bui-accent/)
  const theme = block.match(/--el-color-primary-light-\d:\s*[^}]+/g) ?? []
  expect(theme.length).toBeGreaterThan(0)
  for (const declaration of theme) {
    expect(declaration).toContain('var(--el-color-primary)')
    expect(declaration).toContain('var(--bui-bg)')
  }
})

test('Blender 皮肤下 --el-color-primary 的基变量有默认值，非法主题色会回落而不是写空', () => {
  const shellCss = readFileSync(new URL('../frontend/shell.css', import.meta.url), 'utf8')
  const themeSource = readFileSync(new URL('../frontend/plugins/theme/index.ts', import.meta.url), 'utf8')
  const baseDeclaration = shellCss.match(/--el-color-primary-base:\s*([^;]+)/)
  expect(baseDeclaration?.[1]?.trim()).toBe('#2876ef')
  // 主题插件对非法 themeColor 必须落回默认色，不能写空串——写空会让 var(--el-color-primary-base) 失效。
  const hexCheck = themeSource.match(/const hexColor = (\/[^/\n]+\/[a-z]*)/)
  expect(hexCheck).not.toBeNull()
  const flag = hexCheck![1].lastIndexOf('/')
  const hexColor = new RegExp(hexCheck![1].slice(1, flag), hexCheck![1].slice(flag + 1))
  const start = themeSource.indexOf("setProperty(\n          '--el-color-primary-base',\n")
  if (start < 0) throw new Error('theme/index.ts 里找不到 --el-color-primary-base 的写入')
  const body = themeSource.slice(start).split('\n')[2] ?? ''
  const expression = body.replace(/,\s*$/, '')
  if (!expression) throw new Error('theme/index.ts 里 --el-color-primary-base 的写入表达式为空')
  const pick = new Function('settings', 'hexColor', 'DEFAULT_THEME_COLOR', `return ${expression}`) as (settings: { themeColor: string }, hex: RegExp, fallback: string) => string
  const defaultColor = '#2876ef'
  const valid = pick({ themeColor: '#123abc' }, hexColor, defaultColor)
  const invalid = ['', 'red', '#12', '#12345', '#gggggg'].map((themeColor) => pick({ themeColor }, hexColor, defaultColor))
  expect(valid).toBe('#123abc')
  expect(invalid.every((value) => value === defaultColor)).toBe(true)
})

test('全屏与后台布局复用同一 AdminLayout 实例，切运行态不重挂页面', () => {
  const shellHost = readFileSync(new URL('../frontend/plugins/layout/ShellHost.vue', import.meta.url), 'utf8')
  const adminLayout = readFileSync(new URL('../frontend/plugins/layout/AdminLayout.vue', import.meta.url), 'utf8')
  const shellCss = readFileSync(new URL('../frontend/shell.css', import.meta.url), 'utf8')
  // 宿主路由在 admin 与 fullscreen 间切换时只改 bare，不再换 RouterView 分支，
  // 否则插件页面会被卸载重建，进运行态就会重新加载画面工作台。
  expect(shellHost).toContain('<AdminLayout v-else-if="layout !== \'mobile\'" :bare="layout === \'fullscreen\'" />')
  // 运行态只是标签页里的一个页面：不能因为 mode=run 就整屏盖住顶栏与标签栏。
  expect(shellHost).not.toContain("route.query.mode === 'run'")
  expect(adminLayout).not.toContain("route.query.mode === 'run'")
  expect(shellHost).not.toContain('<RouterView v-else-if="layout === \'fullscreen\'" />')
  expect(adminLayout).toContain('defineProps<{ bare?: boolean }>()')
  expect(adminLayout).toContain("'is-bare': props.bare")
  expect(adminLayout).toContain('v-if="!props.bare && isMobile && mobileMenuOpen"')
  expect(adminLayout).toContain('v-if="!props.bare"')
  expect(shellCss).toContain('.studio-shell.is-bare #content')
})


test('壳直接装配 Element Plus 与 Blender 两套皮肤，不依赖业务插件补注册', () => {
  const bootstrap = readFileSync(new URL('../frontend/bootstrap.ts', import.meta.url), 'utf8')
  const elementRegistration = bootstrap.indexOf('registerElementPlusSkin(skins)')
  const blenderRegistration = bootstrap.indexOf('registerBlenderSkin(skins)')
  const mount = bootstrap.indexOf('app.mount')
  expect(elementRegistration).toBeGreaterThan(-1)
  expect(blenderRegistration).toBeGreaterThan(elementRegistration)
  expect(mount).toBeGreaterThan(blenderRegistration)
})
