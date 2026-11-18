// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { collectMenuCatalog } from '../frontend/menu-catalog.ts'
import {
  PAGE_OVERRIDE_KEYS,
  hostSettingsFile,
  loadPageSettings,
  packageSettingsFile,
  pageKey,
  type PageSettings,
} from '../frontend/catalog/page-settings.ts'
import type { CatalogContext } from '../frontend/catalog/contracts.ts'
import type { PagePackage } from '../frontend/page-packages.ts'

// 目录/页面中文名转拼音需要宿主的 pinyin-pro；用例里能钉住 URL 的都钉住，
// 只有「目录靠拼音兜底」的场景才真的去解析它。
const HOST = path.resolve(import.meta.dirname, '../../../../../ui')
const HOST_PINYIN = path.join(HOST, 'node_modules/pinyin-pro')

const roots: string[] = []
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))

function writeAt(base: string, relative: string, content: string): void {
  const file = path.join(base, relative)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

interface HostOptions {
  /** 写进 `<root>/pages.config.json`；不传就不建文件（模拟「没有外部配置」的宿主）。 */
  pagesConfig?: unknown
  withPinyin?: boolean
}

/** 造一个最小宿主：`package.json` + `src/views/**` + 可选的宿主配置。 */
function host(files: Record<string, string> = {}, options: HostOptions = {}): string {
  const root = mkdtempSync(path.join(tmpdir(), 'page-settings-'))
  roots.push(root)
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', dependencies: {} }))
  mkdirSync(path.join(root, 'src/views'), { recursive: true })
  for (const [relative, content] of Object.entries(files)) writeAt(root, path.join('src/views', relative), content)
  if (options.pagesConfig !== undefined) {
    writeFileSync(path.join(root, 'pages.config.json'), JSON.stringify(options.pagesConfig, null, 2))
  }
  if (options.withPinyin ?? true) {
    mkdirSync(path.join(root, 'node_modules'), { recursive: true })
    symlinkSync(HOST_PINYIN, path.join(root, 'node_modules/pinyin-pro'), 'dir')
  }
  return root
}

/** 造一个页面包：`<root>/node_modules/<name>`，可选包内 `pages.config.json`。 */
function addPackage(
  root: string,
  name: string,
  files: Record<string, string> = {},
  pagesConfig?: unknown,
): PagePackage {
  const dir = path.join(root, 'node_modules', name)
  mkdirSync(path.join(dir, 'src/views'), { recursive: true })
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, exports: { './pages': './pages.ts' } }))
  // 采集不读 entry，只要路径存在即可。
  writeFileSync(path.join(dir, 'pages.ts'), '')
  for (const [relative, content] of Object.entries(files)) writeAt(dir, path.join('src/views', relative), content)
  if (pagesConfig !== undefined) {
    writeFileSync(path.join(dir, 'pages.config.json'), JSON.stringify(pagesConfig, null, 2))
  }
  return { name, entry: path.join(dir, 'pages.ts'), views: path.join(dir, 'src/views') }
}

/** `loadPageSettings` 的只读构建上下文：application 就是宿主 package.json 的 name。 */
function contextOf(root: string, packages: readonly PagePackage[] = []): CatalogContext {
  return {
    root,
    application: 'demo',
    packages,
    hostViews: ['src/views'],
    log: () => {},
    readSource: (absolute) => (existsSync(absolute) ? readFileSync(absolute, 'utf8') : undefined),
  }
}

const page = (meta: string) => `<template><div ${meta} /></template>`

function pageMenu(catalog: ReturnType<typeof collectMenuCatalog>) {
  return catalog.menus.find((menu) => menu.type === 2)
}

describe('外部配置：目录表归宿主', () => {
  it('宿主 directories 钉住目录 URL，页面只写 parentName', () => {
    const root = host(
      { 'Repair/faultList/index.vue': page("v-meta=\"{ parentName: '维修管理', name: '故障列表' }\"") },
      { pagesConfig: { directories: { 维修管理: '/Repair' } }, withPinyin: false },
    )
    const catalog = collectMenuCatalog(root, [], ['src/views'])
    const directory = catalog.menus.find((menu) => menu.type === 1)
    expect(directory).toMatchObject({ name: '维修管理', path: '/Repair' })
    // 目录 URL 由配置钉住，页面段是 ASCII：整条链路不需要 pinyin-pro。
    expect(pageMenu(catalog)).toMatchObject({ path: 'faultList', parentMetaId: 'directory:/Repair' })
  })

  it('directory 的 URL 必须是绝对路径', () => {
    const root = host({}, { pagesConfig: { directories: { 维修管理: 'Repair' } }, withPinyin: false })
    expect(() => loadPageSettings(contextOf(root))).toThrow(/必须是绝对路径/)
  })

  it('directory 的 URL 不带结尾斜杠', () => {
    const root = host({}, { pagesConfig: { directories: { 维修管理: '/Repair/' } }, withPinyin: false })
    expect(() => loadPageSettings(contextOf(root))).toThrow(/结尾斜杠/)
  })

  it('一个 URL 不能同时有两个中文名', () => {
    const root = host(
      {},
      { pagesConfig: { directories: { 维修管理: '/Repair', 报修管理: '/Repair' } }, withPinyin: false },
    )
    expect(() => loadPageSettings(contextOf(root))).toThrow(/一个目录只能有一个中文名/)
  })
})

describe('外部配置：包内 pages', () => {
  it('hidden / disabled / button 写在包配置里，菜单与自动按钮都跟着关', () => {
    const root = host()
    const pkg = addPackage(
      root,
      'biz-repair',
      {
        'faultList/index.vue': `<template><div v-meta="{ parentName: '维修管理', name: '故障列表' }">
          <el-button @click="handleAdd">新增</el-button>
        </div></template>`,
      },
      { pages: { 'faultList/index': { hidden: true, disabled: true, button: false } } },
    )
    const catalog = collectMenuCatalog(root, [pkg], ['src/views'])
    expect(pageMenu(catalog)).toMatchObject({ name: '故障列表', visible: false, status: 0 })
    // `button: false` 走合并后的字段，配置里写也要关掉自动采集。
    expect(catalog.menus.filter((menu) => menu.type === 3)).toHaveLength(0)
  })

  it('包配置的 paths 位置就是 <包根>/pages.config.json', () => {
    const root = host()
    const pkg = addPackage(root, 'biz-repair')
    expect(packageSettingsFile(pkg.views)).toBe(path.join(root, 'node_modules/biz-repair/pages.config.json'))
  })

  it('包内写 directories 直接报错：目录表只归宿主', () => {
    const root = host()
    const pkg = addPackage(root, 'biz-repair', {}, { directories: {} })
    // `directories` 的判定排在顶层白名单之前，报错要给出「只写在宿主」这个具体原因，
    // 而不是泛泛的「不认识的字段」—— 包内写目录表是最容易犯的错。
    expect(() => loadPageSettings(contextOf(root, [pkg]))).toThrow(/目录表只写在宿主的 `pages\.config\.json`/)
    expect(() => loadPageSettings(contextOf(root, [pkg]))).toThrow(/包内配置只放 `pages`/)
  })

  it('pages 条目是空对象报错，不静默当成「没有覆盖」', () => {
    const root = host({}, { pagesConfig: { pages: { 'a/index': {} } }, withPinyin: false })
    expect(() => loadPageSettings(contextOf(root))).toThrow(/空对象/)
  })

  it('pages 的键是组件路径：不带 .vue、不以 / 开头', () => {
    const dotted = host({}, { pagesConfig: { pages: { 'a/index.vue': { hidden: true } } }, withPinyin: false })
    expect(() => loadPageSettings(contextOf(dotted))).toThrow(/不带 `\.vue`/)
    const absolute = host({}, { pagesConfig: { pages: { '/a/index': { hidden: true } } }, withPinyin: false })
    expect(() => loadPageSettings(contextOf(absolute))).toThrow(/相对包的 `src\/views`/)
  })

  it('覆盖字段拼错报错，并列出允许的键', () => {
    const root = host({}, { pagesConfig: { pages: { 'a/index': { hideen: true } } }, withPinyin: false })
    expect(() => loadPageSettings(contextOf(root))).toThrow(/`hideen`/)
    expect(() => loadPageSettings(contextOf(root))).toThrow(new RegExp(`\`${PAGE_OVERRIDE_KEYS.join('`、`')}\``))
  })
})

describe('外部配置：同一个页面只能有一份', () => {
  it('宿主 pages 写了页面包里的那页：报错并指向正确文件，不静默丢弃', () => {
    const root = host()
    const pkg = addPackage(root, 'biz-repair', { 'faultList/index.vue': page("{ name: '故障列表' }") })
    // 宿主按 `application + 组件路径` 存覆盖、包按 `包名 + 组件路径` 存；键不同 ⇒ 以前是
    // 「改了没反应」而不是报错。现在必须点名，并给出该写的文件。
    writeFileSync(
      path.join(root, 'pages.config.json'),
      JSON.stringify({ pages: { 'faultList/index': { hidden: true } } }, null, 2),
    )
    const run = () => loadPageSettings(contextOf(root, [pkg]))
    expect(run).toThrow(/属于页面包 `biz-repair`/)
    expect(run).toThrow(/同一个页面只能有一份配置/)
  })

  it('包内 pages 的组件路径写错：报错，不静默当成「没有这一页」', () => {
    const root = host()
    const pkg = addPackage(
      root,
      'biz-repair',
      { 'faultList/index.vue': page("{ name: '故障列表' }") },
      { pages: { 'faultList/indexs': { hidden: true } } },
    )
    const run = () => loadPageSettings(contextOf(root, [pkg]))
    expect(run).toThrow(/包内没有页面/)
    expect(run).toThrow(/faultList\/indexs/)
  })

  it('宿主 pages 的组件路径写错：报错，不静默丢弃', () => {
    const root = host({ 'a/index.vue': page("{ name: '甲' }") }, {
      pagesConfig: { pages: { 'a/indx': { hidden: true } } },
      withPinyin: false,
    })
    const run = () => loadPageSettings(contextOf(root))
    expect(run).toThrow(/宿主里没有页面/)
    expect(run).toThrow(/a\/indx/)
  })

  it('同一个包名出现两份配置：报错并指出第一份的位置', () => {
    // 合并键是「包名 + 组件路径」，所以「同名包」是唯一还会撞车的形态（宿主自己被当成页面包发布）。
    const root = host()
    const first = addPackage(root, 'demo', { 'faultList/index.vue': page("{ name: '故障列表' }") }, {
      pages: { 'faultList/index': { hidden: true } },
    })
    // 第二个同名包：换个目录，避免与第一个共用 pages.config.json。
    const dir = path.join(root, 'node_modules', 'demo-copy')
    mkdirSync(path.join(dir, 'src/views'), { recursive: true })
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo' }))
    writeFileSync(path.join(dir, 'pages.ts'), '')
    writeAt(dir, 'src/views/faultList/index.vue', page("{ name: '故障列表' }"))
    writeFileSync(
      path.join(dir, 'pages.config.json'),
      JSON.stringify({ pages: { 'faultList/index': { hidden: false } } }, null, 2),
    )
    const second: PagePackage = { name: 'demo', entry: path.join(dir, 'pages.ts'), views: path.join(dir, 'src/views') }
    const run = () => loadPageSettings(contextOf(root, [first, second]))
    expect(run).toThrow(/的覆盖已经在/)
    expect(run).toThrow(/同一个页面只能有一份配置/)
  })

  it('宿主自己顶掉包页面时，覆盖仍写在宿主配置里（不误伤 hostOverrides）', () => {
    const root = host({ 'faultList/index.vue': page("{ name: '故障列表' }") })
    const pkg = addPackage(root, 'biz-repair', { 'faultList/index.vue': page("{ name: '故障列表' }") })
    writeFileSync(
      path.join(root, 'pages.config.json'),
      JSON.stringify({ pages: { 'faultList/index': { hidden: true } } }, null, 2),
    )
    const settings: PageSettings = loadPageSettings(contextOf(root, [pkg]))
    expect(settings.pages.get(pageKey('demo', 'faultList/index'))?.fields.hidden).toBe('true')
  })
})

describe('外部配置：优先级', () => {
  it('v-meta 优先：配置只是默认值', () => {
    const root = host(
      { 'a/index.vue': page("v-meta=\"{ name: '甲', path: '/b' }\"") },
      { pagesConfig: { pages: { 'a/index': { path: '/a' } } } },
    )
    expect(pageMenu(collectMenuCatalog(root, [], ['src/views']))?.path).toBe('/b')
  })

  it('配置里的绝对 path 能钉住多段 URL', () => {
    const root = host(
      { 'inspection/task/index.vue': page("v-meta=\"{ name: '巡检任务' }\"") },
      { pagesConfig: { pages: { 'inspection/task/index': { path: '/inspection/task/detail/:id' } } } },
    )
    expect(pageMenu(collectMenuCatalog(root, [], ['src/views']))?.path).toBe('/inspection/task/detail/:id')
  })

  it('宿主自己的 pages 也生效（包名取 application）', () => {
    const root = host(
      { 'home/index.vue': page("v-meta=\"{ name: '首页' }\"") },
      { pagesConfig: { pages: { 'home/index': { path: '/landing', hidden: true } } } },
    )
    expect(pageMenu(collectMenuCatalog(root, [], ['src/views']))).toMatchObject({ path: '/landing', visible: false })
  })
})

describe('外部配置：读不到就为空，写错了就失败', () => {
  it('没有配置文件：空目录表、空覆盖表，不抛错', () => {
    const root = host({}, { withPinyin: false })
    const settings: PageSettings = loadPageSettings(contextOf(root))
    expect(settings.hostFile).toBe(hostSettingsFile(root))
    expect(settings.directories.size).toBe(0)
    expect(settings.pages.size).toBe(0)
  })

  it('非法 JSON 报错，信息里有文件路径', () => {
    const root = host({}, { withPinyin: false })
    writeFileSync(path.join(root, 'pages.config.json'), '{ "directories": ')
    expect(() => loadPageSettings(contextOf(root))).toThrow(hostSettingsFile(root))
    expect(() => loadPageSettings(contextOf(root))).toThrow(/不是合法 JSON/)
  })
})

describe('外部配置：页面锚点搬家告警', () => {
  const scan = (root: string) => {
    const logs: string[] = []
    const catalog = collectMenuCatalog(root, [], ['src/views'], { log: (message) => logs.push(message) })
    return { catalog, misplaced: logs.filter((line) => line.includes('应写进')) }
  }

  it('页面锚点自己写 hidden 时告警，提示应写进 pages.config.json', () => {
    const root = host({ 'p/index.vue': page("v-meta=\"{ parentName: '巡检管理', name: '巡检路线', hidden: true }\"") })
    const { catalog, misplaced } = scan(root)
    expect(misplaced).toHaveLength(1)
    expect(misplaced[0]).toContain('`hidden`')
    expect(misplaced[0]).toContain('pages.config.json')
    // 告警不改行为：v-meta 的值仍然生效。
    expect(pageMenu(catalog)?.visible).toBe(false)
  })

  it('搬进 pages.config.json 后不再告警', () => {
    const root = host(
      { 'p/index.vue': page("v-meta=\"{ parentName: '巡检管理', name: '巡检路线' }\"") },
      { pagesConfig: { pages: { 'p/index': { hidden: true } } } },
    )
    const { catalog, misplaced } = scan(root)
    expect(misplaced).toHaveLength(0)
    expect(pageMenu(catalog)?.visible).toBe(false)
  })
})
