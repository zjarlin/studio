// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { discoverPagePackages } from '../src/page-packages.ts'
import { collectMenuCatalog } from '../src/menu-catalog.ts'
import { filterInstalledMenus } from '../src/installed-menus.ts'
import { collectVueFiles } from '../src/vite.ts'

const roots: string[] = []
function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'page-catalog-'))
  roots.push(root)
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'test-host', dependencies: { 'chosen': '1' } }))
  // 目录 URL 归宿主：页面锚点只写 parentName，目录表写在这里。
  writeFileSync(path.join(root, 'pages.config.json'), JSON.stringify({ directories: { Items: '/items' } }))
  for (const name of ['chosen', 'unused']) {
    const pkg = path.join(root, 'node_modules', name)
    mkdirSync(path.join(pkg, 'src/views'), { recursive: true })
    writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name, exports: { './pages': './pages.ts' } }))
    writeFileSync(path.join(pkg, 'pages.ts'), "export const pages = import.meta.glob('./src/views/**/*.vue')")
    writeFileSync(path.join(pkg, 'src/views/index.vue'), `<template><div v-meta:id="stable" v-meta="{ page: true, name: '${name}', path: '/items/${name}', parentName: 'Items', order: 2 }" /></template>`)
  }
  return root
}
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))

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
