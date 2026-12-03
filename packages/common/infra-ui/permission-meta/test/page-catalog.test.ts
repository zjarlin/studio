// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PAGE_VIEWS_DIRS, discoverPagePackages, viewsDirOf } from '../frontend/page-packages.ts'
import { collectMenuCatalog } from '../frontend/menu-catalog.ts'
import { filterInstalledMenus } from '../frontend/installed-menus.ts'
import { collectVueFiles } from '../frontend/vite.ts'

const roots: string[] = []
function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'page-catalog-'))
  roots.push(root)
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'test-host', dependencies: { 'chosen': '1' } }))
  for (const name of ['chosen', 'unused']) {
    const pkg = path.join(root, 'node_modules', name)
    mkdirSync(path.join(pkg, 'src/views'), { recursive: true })
    writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name, exports: { './pages': './pages.ts' } }))
    writeFileSync(path.join(pkg, 'pages.ts'), "export const pages = import.meta.glob('./src/views/**/*.vue')")
    // 目录 URL 由页面自己的 `parent` 钉住（没有旁路配置表）：`parentName: 'Items', parent: '/items'`。
    writeFileSync(path.join(pkg, 'src/views/index.vue'), `<template><div v-meta:id="stable" v-meta="{ page: true, name: '${name}', path: '/items/${name}', parentName: 'Items', parent: '/items', order: 2 }" /></template>`)
  }
  return root
}
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))

describe('页面包的两种目录布局', () => {
  /** 在 `<root>/node_modules/<name>` 造一个页面包：`viewsDir` 决定页面落在哪种布局下。 */
  function addPackage(root: string, name: string, viewsDir: string, component = 'index') {
    const pkg = path.join(root, 'node_modules', name)
    const pageFile = path.join(pkg, viewsDir, `${component}.vue`)
    mkdirSync(path.dirname(pageFile), { recursive: true })
    writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name, exports: { './pages': './pages.ts' } }))
    writeFileSync(path.join(pkg, 'pages.ts'), `export const pages = import.meta.glob('./${viewsDir}/**/*.vue')`)
    // 目录 URL 钉在页面自己的 `parent` 上，测试因此不需要 pinyin-pro，也不需要旁路配置。
    writeFileSync(
      pageFile,
      `<template><div v-meta:id="${name}" v-meta="{ page: true, name: '${name}', parentName: 'Items', parent: '/items' }" /></template>`,
    )
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'test-host', dependencies: { [name]: '1' } }))
  }

  it('frontend/views 的功能包布局同样被识别，组件路径不带 src 前缀', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'page-catalog-'))
    roots.push(root)
    addPackage(root, 'feature-pkg', 'frontend/views', 'water/plant/index')
    const packages = discoverPagePackages(root)
    expect(packages).toHaveLength(1)
    expect(packages[0]?.views.endsWith(path.join('frontend', 'views'))).toBe(true)
    expect(viewsDirOf(packages[0]!.views)).toBe('frontend/views')
    // 组件路径相对页面目录推导：`water/plant/index` 与后端菜单 component 逐字一致。
    expect(collectMenuCatalog(root, packages).menus.find((menu) => menu.type === 2)?.component).toBe('water/plant/index')
  })

  it('两种布局同时存在时优先 src/views，历史包行为不变', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'page-catalog-'))
    roots.push(root)
    addPackage(root, 'legacy-pkg', 'src/views')
    mkdirSync(path.join(root, 'node_modules/legacy-pkg/frontend/views'), { recursive: true })
    const packages = discoverPagePackages(root)
    expect(packages[0]?.views.endsWith(path.join('src', 'views'))).toBe(true)
    expect(viewsDirOf(packages[0]!.views)).toBe('src/views')
  })

  it('目录段只认白名单，路径里带 views 字样不会误判', () => {
    expect(PAGE_VIEWS_DIRS).toEqual(['src/views', 'frontend/views'])
    expect(viewsDirOf('/tmp/x/frontend/views')).toBe('frontend/views')
    expect(viewsDirOf('/tmp/x/src/views')).toBe('src/views')
    // 只有一个没有页面目录的包（纯后端包）时不会走到这里；兜底保持历史值。
    expect(viewsDirOf('/tmp/x/src')).toBe('src/views')
  })
})

describe('约定优于配置：目录即页面包', () => {
  /** 造一个**没有** `pages.ts`、也没有 `exports['./pages']` 的包，只有 `frontend/views`。 */
  function barePackage(root: string, name: string, component = 'index') {
    const pkg = path.join(root, 'node_modules', name)
    mkdirSync(path.join(pkg, 'frontend/views'), { recursive: true })
    writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name, exports: { '.': './frontend/index.ts' } }))
    writeFileSync(
      path.join(pkg, 'frontend/views', `${component}.vue`),
      `<template><div v-meta="{ name: '${name}', parentName: 'Items' }" /></template>`,
    )
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'test-host', dependencies: { [name]: '1' } }))
  }

  it('只有 frontend/views、没有 pages.ts 也被发现，入口留空由插件按目录装配', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'page-catalog-'))
    roots.push(root)
    barePackage(root, 'bare-page')
    const packages = discoverPagePackages(root)
    expect(packages).toHaveLength(1)
    expect(packages[0]?.name).toBe('bare-page')
    expect(packages[0]?.entry).toBeUndefined()
    expect(packages[0]?.views.endsWith(path.join('frontend', 'views'))).toBe(true)
    // 菜单照样采集得到：锚点来自页面本身，不依赖入口文件。
    expect(collectMenuCatalog(root, packages).menus.map((menu) => menu.name)).toEqual(['bare-page', 'Items'])
  })

  it('写了 pages.ts 仍然生效：显式入口可以收窄页面集合', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'page-catalog-'))
    roots.push(root)
    barePackage(root, 'narrow-page')
    const pkg = path.join(root, 'node_modules/narrow-page')
    writeFileSync(path.join(pkg, 'pages.ts'), 'export const pages = import.meta.glob("./frontend/views/only/**/*.vue")')
    writeFileSync(
      path.join(pkg, 'package.json'),
      JSON.stringify({ name: 'narrow-page', exports: { './pages': './pages.ts' } }),
    )
    expect(discoverPagePackages(root)[0]?.entry).toBe(path.join(pkg, 'pages.ts'))
  })

  it('没有页面目录也没有 pages 的包不是页面包（纯后端包不误报）', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'page-catalog-'))
    roots.push(root)
    mkdirSync(path.join(root, 'node_modules/pure-backend/backend'), { recursive: true })
    writeFileSync(
      path.join(root, 'node_modules/pure-backend/package.json'),
      JSON.stringify({ name: 'pure-backend', exports: { '.': './backend/index.ts' } }),
    )
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'test-host', dependencies: { 'pure-backend': '1' } }))
    expect(discoverPagePackages(root)).toEqual([])
  })
})

describe('依赖与菜单声明', () => {
  it('只扫描显式依赖，不因 node_modules 中存在另一个包就安装它', () => {
    const root = fixture()
    const packages = discoverPagePackages(root)
    expect(packages.map((pkg) => pkg.name)).toEqual(['chosen'])
    const catalog = collectMenuCatalog(root, packages)
    expect(catalog.menus.map((menu) => menu.name)).toEqual(['chosen', 'Items'])
    expect(catalog.menus[0]).toMatchObject({ metaId: 'chosen:stable', component: 'index', path: 'chosen' })
    expect(collectMenuCatalog(root, packages)).toEqual(catalog)
  })
  it('宿主可组合 pages 与生成 views，身份保持同一个应用', () => {
    const root = fixture()
    for (const directory of ['src/pages/water', 'src/views/generated']) {
      mkdirSync(path.join(root, directory), { recursive: true })
      const name = path.basename(directory)
      writeFileSync(path.join(root, directory, 'index.vue'), `<template><div v-meta:id="${name}" v-meta="{ page: true, name: '${name}', path: '/${name}' }" /></template>`)
    }
    const catalog = collectMenuCatalog(root, discoverPagePackages(root), ['src/pages', 'src/views'])
    expect(catalog.packages).toEqual(['chosen', 'test-host'])
    expect(catalog.menus.filter((menu) => menu.packageName === 'test-host').map((menu) => menu.component).sort()).toEqual(['generated/index', 'water/index'])
  })
  it('删除依赖后，目录和页面声明一起退出', () => {
    const root = fixture()
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'test-host', dependencies: {} }))
    expect(collectMenuCatalog(root, discoverPagePackages(root)).menus).toEqual([])
  })
  it('不同包不能给同一目录声明不同默认名称', () => {
    const root = fixture()
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'test-host', dependencies: { chosen: '1', unused: '1' } }))
    const file = path.join(root, 'node_modules/unused/src/views/index.vue')
    // 第二个包不能靠配置改目录（目录表只归宿主），但页面里显式声明目录仍是合法写法：
    // 它用 `/items` 这个 URL 却叫另一个中文名，必须报冲突而不是静默抢走目录。
    writeFileSync(file, `<template><div v-meta="{ directory: true, name: 'Conflict', path: '/items' }" /></template>`)
    expect(() => collectMenuCatalog(root, discoverPagePackages(root))).toThrow('目录声明冲突')
  })
  it('页面允许省略 v-meta:id：身份由组件路径推导，改名不换身份', () => {
    const root = fixture()
    const file = path.join(root, 'node_modules/chosen/src/views/index.vue')
    writeFileSync(file, `<template><div v-meta="{ page: true, name: 'Page', path: '/page' }" /></template>`)
    expect(collectMenuCatalog(root, discoverPagePackages(root)).menus.find((menu) => menu.type === 2)?.metaId).toBe(
      'chosen:index',
    )
    // 只改中文名，身份不变（URL 与 metaId 都不动）。
    writeFileSync(file, `<template><div v-meta="{ page: true, name: '改过的名字', path: '/page' }" /></template>`)
    expect(collectMenuCatalog(root, discoverPagePackages(root)).menus.find((menu) => menu.type === 2)?.metaId).toBe(
      'chosen:index',
    )
  })
  it('静态元数据不执行表达式，也不默默接受无效声明', () => {
    const root = fixture()
    const file = path.join(root, 'node_modules/chosen/src/views/index.vue')
    writeFileSync(file, `<template><div v-meta="{ page: true, name: 'Broken', path: 'relative' }" /></template>`)
    expect(() => collectMenuCatalog(root, discoverPagePackages(root))).toThrow('绝对 path')
  })
  it('宿主 src/pages/examples 照常采集，独立示例工程按 package.json 排除', () => {
    const root = fixture()
    // 宿主的业务页面目录恰好叫 examples：不能因为名字被整目录跳过。
    mkdirSync(path.join(root, 'src/pages/examples'), { recursive: true })
    writeFileSync(
      path.join(root, 'src/pages/examples/crud.vue'),
      `<template><div v-meta:id="examples-crud" v-meta="{ page: true, name: '普通 CRUD', path: '/examples/crud' }" /></template>`,
    )
    // 独立示例工程：有自己的 package.json 与 v-meta，混进宿主会制造重复锚点。
    mkdirSync(path.join(root, 'examples/src'), { recursive: true })
    writeFileSync(path.join(root, 'examples/package.json'), JSON.stringify({ name: 'standalone-demo' }))
    writeFileSync(
      path.join(root, 'examples/src/App.vue'),
      `<template><div v-meta:id="standalone" v-meta="{ page: true, name: '示例', path: '/standalone' }" /></template>`,
    )

    const files = collectVueFiles(root, ['.'])
    expect(files).toContain('src/pages/examples/crud.vue')
    expect(files).not.toContain('examples/src/App.vue')

    const catalog = collectMenuCatalog(root, discoverPagePackages(root), ['src/pages'])
    expect(catalog.menus.filter((menu) => menu.packageName === 'test-host').map((menu) => menu.component)).toEqual(['examples/crud'])
  })
  it('菜单过滤保留隐藏页面，裁剪未安装页面及空目录，不改原树', () => {
    const menus = [
      { path: '/items', children: [{ path: 'chosen', component: 'index', visible: false }, { path: 'unused', component: 'unused' }] },
      { path: '/empty', children: [{ path: 'missing', component: 'missing' }] },
    ]
    const result = filterInstalledMenus(menus, new Set(['index']))
    expect(result).toEqual([{ path: '/items', children: [{ path: 'chosen', component: 'index', visible: false }] }])
    expect(menus[0]!.children).toHaveLength(2)
  })
})
