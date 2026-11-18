// 门禁的回归测试：九条规则各给最小夹具，坏法确认都能被抓到、合规夹具确认不会误报。
// 用 node:test，与应用无关，随 studio 一起发布。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { checkFeaturePackages, checkHostDependencies, checkInstalledMenus, checkPageAnchorSettings, readLiveMenuComponents, summarize } from './index.mjs'

const roots = []
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'feature-package-check-'))
  roots.push(root)
  return root
}
const write = (root, rel, content) => {
  const file = join(root, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}
const manifest = (name, extra = {}) =>
  JSON.stringify({ name, version: '0.0.0', exports: { './pages': './pages.ts' }, ...extra })
const pagesIn = (viewsDir) => `export const pages = import.meta.glob('./${viewsDir}/**/*.{vue,tsx}')`
const pages = pagesIn('frontend/views')

function cleanup() {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
}

// 合规的最小页面包：一个切片的页面、api、公开入口都在 `<viewsDir>/<切片>/` 内。
// 本仓统一为功能包布局 `frontend/views`；历史布局 `src/views` 仍被门禁接受，需要时显式传。
function goodPackage(root, dir, name, slice = 'iot/alert', viewsDir = 'frontend/views') {
  write(root, `studio/packages/biz/${dir}/package.json`, manifest(name))
  write(root, `studio/packages/biz/${dir}/pages.ts`, pagesIn(viewsDir))
  write(root, `studio/packages/biz/${dir}/${viewsDir}/${slice}/index.vue`, '<template><div /></template>')
  write(root, `studio/packages/biz/${dir}/${viewsDir}/${slice}/api.ts`, 'export const a = 1')
  write(root, `studio/packages/biz/${dir}/${viewsDir}/${slice}/form.vue`, "import { a } from './api'\n<template><div /></template>")
  write(root, `studio/packages/biz/${dir}/${viewsDir}/${slice}/public.ts`, "export { a } from './api'")
}

test('合规的功能包不报错', () => {
  const root = fixture()
  goodPackage(root, 'iot-alert', '@zjarlin/iot-alert-ui')
  const { problems } = checkFeaturePackages(root)
  assert.deepEqual(problems, [])
  assert.equal(summarize(root).length, 1)
})

test('功能包布局：页面在 frontend/views 同样合规', () => {
  const root = fixture()
  goodPackage(root, 'runtime-crud', '@zjarlin/runtime-crud-ui', 'runtime/data', 'frontend/views')
  const { problems } = checkFeaturePackages(root)
  assert.deepEqual(problems, [])
  assert.equal(summarize(root).length, 1)
  assert.equal(summarize(root)[0].viewsDirective, 'frontend/views')
})

test('历史布局：页面在 src/views 仍被接受（不因统一迁移而误报）', () => {
  const root = fixture()
  goodPackage(root, 'legacy-page', '@zjarlin/legacy-page-ui', 'legacy/demo', 'src/views')
  const { problems } = checkFeaturePackages(root)
  assert.deepEqual(problems, [])
  assert.equal(summarize(root)[0].viewsDirective, 'src/views')
})

test('纯后端包：没有页面目录、也不导出 ./pages，不算缺陷', () => {
  const root = fixture()
  // 功能包的后端半边：shared + backend + tests，没有前端页面。
  write(root, 'studio/packages/biz/runtime-crud/package.json', JSON.stringify({
    name: '@zjarlin/runtime-crud',
    exports: { '.': './backend/index.ts', './backend': './backend/index.ts', './shared': './shared/index.ts' }
  }))
  write(root, 'studio/packages/biz/runtime-crud/backend/index.ts', 'export const x = 1')
  write(root, 'studio/packages/biz/runtime-crud/shared/index.ts', 'export const y = 2')
  const { problems } = checkFeaturePackages(root)
  assert.deepEqual(problems, [])
  assert.equal(summarize(root).length, 0)
})

test('半成品包：只有 frontend/views 没有 package.json', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/iot-alert/frontend/views/iot/alert/index.vue', '<template><div /></template>')
  const { problems } = checkFeaturePackages(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /只有 frontend\/views\/ 没有 package\.json/)
})

test('包清单契约：页面入口必须在包根 pages.ts', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/x/package.json', JSON.stringify({ name: '@zjarlin/x', exports: { './pages': './src/pages.ts' } }))
  write(root, 'studio/packages/biz/x/src/pages.ts', pages)
  write(root, 'studio/packages/biz/x/src/views/a.vue', '<template><div /></template>')
  const { problems } = checkFeaturePackages(root)
  assert.ok(problems.some((p) => /必须是 `\.\/pages\.ts`/.test(p)), problems.join('\n'))
})

test('依赖声明：用了 @ui-kit 却没写进 package.json', () => {
  const root = fixture()
  goodPackage(root, 'iot-alert', '@zjarlin/iot-alert-ui')
  write(
    root,
    'studio/packages/biz/iot-alert/frontend/views/iot/alert/form.vue',
    "import request from '@ui-kit/http'\n<template><div /></template>"
  )
  const { problems } = checkFeaturePackages(root)
  assert.ok(problems.some((p) => /使用了 @zjarlin\/ui-kit/.test(p)), problems.join('\n'))
})

test('平行目录：frontend/api 只服务一个切片 = 功能被拆成两处', () => {
  const root = fixture()
  goodPackage(root, 'iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'studio/packages/biz/iot-alert/frontend/api/alert.ts', 'export const x = 1')
  write(
    root,
    'studio/packages/biz/iot-alert/frontend/views/iot/alert/form.vue',
    "import { x } from '../../../api/alert'\n<template><div /></template>"
  )
  const { problems } = checkFeaturePackages(root)
  assert.ok(problems.some((p) => /功能被拆成两处/.test(p)), problems.join('\n'))
})

test('跨切片直连：只能引对端 public.ts', () => {
  const root = fixture()
  goodPackage(root, 'iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'studio/packages/biz/iot-alert/frontend/views/iot/rule/index.vue', '<template><div /></template>')
  write(root, 'studio/packages/biz/iot-alert/frontend/views/iot/rule/inner.ts', 'export const y = 2')
  write(
    root,
    'studio/packages/biz/iot-alert/frontend/views/iot/alert/form.vue',
    "import { y } from '../rule/inner'\n<template><div /></template>"
  )
  const { problems } = checkFeaturePackages(root)
  assert.ok(problems.some((p) => /跨功能切片 iot\/rule/.test(p)), problems.join('\n'))
})

test('悬空引用：搬家没改完的路径', () => {
  const root = fixture()
  goodPackage(root, 'iot-alert', '@zjarlin/iot-alert-ui')
  write(
    root,
    'studio/packages/biz/iot-alert/frontend/views/iot/alert/form.vue',
    "import { z } from '../legacy/gone'\n<template><div /></template>"
  )
  const { problems } = checkFeaturePackages(root)
  assert.ok(problems.some((p) => /解析不到文件/.test(p)), problems.join('\n'))
})

// —— 第七条：后端下发 ≠ 前端能渲染 ——
//
// 这是 water-treatment 的真实坏法：告警/规则已经拆成独立功能包，宿主却没加依赖。
// 目录齐全、构建全绿、CI 全绿，只有点菜单时是空页。

// 一个「宿主 + 一个页面包」的最小夹具：宿主装与不装由 withDependency 决定。
function hostFixture(root, { withDependency = true } = {}) {
  goodPackage(root, 'iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'studio/packages/biz/iot-alert/frontend/views/iot/alert/config/index.vue', '<template><div /></template>')
  write(root, 'studio/packages/biz/iot-alert/frontend/views/iot/alert/record/index.vue', '<template><div /></template>')
  const dependencies = withDependency ? { '@zjarlin/iot-alert-ui': 'file:../studio/packages/biz/iot-alert' } : {}
  write(root, 'ui/package.json', JSON.stringify({ name: 'host', dependencies }))
  write(root, 'backend/src/main/resources/db/migration/V20260101_000000__seed.sql', [
    'UPDATE "system_menu" SET "status" = 1, "visible" = TRUE',
    'WHERE "type" = 2 AND "component" IN (\'iot/alert/config/index\', \'iot/alert/record/index\');'
  ].join(' '))
}

test('宿主没装提供页面的包：后端下发也白搭', () => {
  const root = fixture()
  hostFixture(root, { withDependency: false })
  const { problems } = checkInstalledMenus(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /@zjarlin\/iot-alert-ui/)
  assert.match(problems[0], /iot\/alert\/config\/index/)
  assert.match(problems[0], /点进去是空页/)
})

test('宿主装了提供页面的包：不报', () => {
  const root = fixture()
  hostFixture(root, { withDependency: true })
  assert.deepEqual(checkInstalledMenus(root).problems, [])
})

test('宿主自己的页面永远算已安装', () => {
  const root = fixture()
  write(root, 'ui/package.json', JSON.stringify({ name: 'host', dependencies: {} }))
  write(root, 'ui/src/pages/home/index.vue', '<template><div /></template>')
  write(
    root,
    'backend/src/main/resources/db/migration/V20260101_000000__seed.sql',
    'UPDATE "system_menu" SET "visible" = TRUE WHERE "component" = \'home/index\';'
  )
  assert.deepEqual(checkInstalledMenus(root).problems, [])
})

test('没有提供方的 component 不猜归属（生成的本地页面）', () => {
  const root = fixture()
  write(root, 'ui/package.json', JSON.stringify({ name: 'host', dependencies: {} }))
  write(
    root,
    'backend/src/main/resources/db/migration/V20260101_000000__seed.sql',
    'UPDATE "system_menu" SET "visible" = TRUE WHERE "component" = \'generated/IotDevice/index\';'
  )
  assert.deepEqual(checkInstalledMenus(root).problems, [])
})

test('后续迁移停用过的 component 不再算下发', () => {
  const root = fixture()
  hostFixture(root, { withDependency: false })
  write(
    root,
    'backend/src/main/resources/db/migration/V20260102_000000__retire.sql',
    'UPDATE "system_menu" SET "status" = 0, "visible" = FALSE ' +
      "WHERE \"component\" IN ('iot/alert/config/index', 'iot/alert/record/index');"
  )
  assert.deepEqual(checkInstalledMenus(root).problems, [])
})

test('白名单放行（water-treatment 写法）也按同一套判定', () => {
  const root = fixture()
  goodPackage(root, 'iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'ui/package.json', JSON.stringify({ name: 'host', dependencies: {} }))
  write(
    root,
    'backend/src/main/resources/db/migration/V20260101_000000__whitelist.sql',
    'UPDATE "system_menu" SET "status" = 0 WHERE "type" = 2 AND NOT ("component" LIKE \'iot/%\');'
  )
  const { problems } = checkInstalledMenus(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /@zjarlin\/iot-alert-ui/)
})

test('迁移重放只认准动了显隐状态的语句', () => {
  const root = fixture()
  write(
    root,
    'backend/src/main/resources/db/migration/V20260101_000000__a.sql',
    'UPDATE "system_menu" SET "sort" = 1 WHERE "component" = \'iot/a/index\';'
  )
  write(
    root,
    'backend/src/main/resources/db/migration/V20260102_000000__b.sql',
    'UPDATE "system_menu" SET "visible" = TRUE WHERE "component" = \'iot/b/index\';'
  )
  assert.deepEqual([...readLiveMenuComponents(root)], ['iot/b/index'])
})

// —— 第八条：宿主声明的 studio 依赖必须真实存在 ——
//
// water-treatment 的 main 曾引用 @zjarlin/axios-configuration，而 studio 的 pin 停在
// 那个包被合入之前：干净检出上 npm ci 直接失败，本地因 node_modules 残留而看不出来。

test('宿主依赖指向 studio 里不存在的目录：报出且点明 pin 可能没升', () => {
  const root = fixture()
  write(root, 'ui/package.json', JSON.stringify({
    dependencies: { '@zjarlin/axios-configuration': 'file:../studio/packages/common/axios-configuration' }
  }))
  const { problems } = checkHostDependencies(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /@zjarlin\/axios-configuration/)
  assert.match(problems[0], /没有这个目录/)
})

test('宿主依赖声明的包名与目录里的 name 不一致：报出', () => {
  const root = fixture()
  write(root, 'studio/packages/common/ui-kit/package.json', JSON.stringify({ name: '@zjarlin/other' }))
  write(root, 'ui/package.json', JSON.stringify({
    dependencies: { '@zjarlin/ui-kit': 'file:../studio/packages/common/ui-kit' }
  }))
  const { problems } = checkHostDependencies(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /name 是 `@zjarlin\/other`/)
})

test('非 file: 依赖与 studio 外的路径不归本条判定', () => {
  const root = fixture()
  write(root, 'ui/package.json', JSON.stringify({
    dependencies: { vue: '^3.5.0', '@zjarlin/local': 'file:../somewhere-else' }
  }))
  assert.deepEqual(checkHostDependencies(root).problems, [])
})

for (const [directory, packageName] of [
  ['devtools', '@zjarlin/devtools'],
  ['element-picker', '@zjarlin/element-picker']
]) {
  for (const spec of [`@studio/common/${directory}/src/runtime`, `${packageName}/runtime`, `@studio/common/${directory}`]) {
    for (const source of ['ui/src/main.ts', 'ui/vite.config.ts']) {
      test(`宿主依赖声明：${source} 的 ${spec} 缺声明必须报错，补声明后通过`, () => {
        const root = fixture()
        write(root, source, `import '${spec}'`)
        write(root, 'ui/package.json', JSON.stringify({ dependencies: {} }))
        const { problems } = checkHostDependencies(root)
        assert.equal(problems.length, 1)
        assert.ok(problems[0].includes(packageName))
        assert.match(problems[0], /未声明/)
        write(root, 'ui/package.json', JSON.stringify({ dependencies: { [packageName]: '0.0.0' } }))
        assert.deepEqual(checkHostDependencies(root).problems, [])
      })
    }
  }
}

test('相似别名不是 devtools 包，不误报', () => {
  const root = fixture()
  write(root, 'ui/package.json', JSON.stringify({ dependencies: {} }))
  write(root, 'ui/src/main.ts', "import '@studio/common/devtools-extra/runtime'")
  assert.deepEqual(checkHostDependencies(root).problems, [])
})

// —— 第九条：页面锚点只写名字 + 共享目录在宿主目录表登记 ——
//
// `v-meta` 只写 `parentName` + `name`：目录 URL 归宿主 `ui/pages.config.json` 的 `directories`，
// 退役开关 / 路径归包根 `pages.config.json` 的 `pages`。目录若由某一页的 `parent` 钉住，
// 那一页跟着它的包下线，URL 就退回中文名拼音：旧目录停用、目录授权丢失、下面页面从侧栏消失。

function anchorPackage(root, dir, name, entries) {
  write(root, `studio/packages/biz/${dir}/package.json`, manifest(name))
  write(root, `studio/packages/biz/${dir}/pages.ts`, pages)
  for (const [rel, meta] of entries) {
    const content = meta.includes("v-meta=") || meta.startsWith('<') ? meta : `<template><div v-meta="{ ${meta} }" /></template>`
    write(root, `studio/packages/biz/${dir}/frontend/views/${rel}`, content)
  }
}
const hostDirectories = (root, directories) =>
  write(root, 'ui/pages.config.json', JSON.stringify({ directories }))

test('合规：两包共享「系统管理」，宿主目录表已登记，页面只写 parentName + name', () => {
  const root = fixture()
  anchorPackage(root, 'system-user', '@zjarlin/system-user', [
    ['system/user/index.vue', "parentName: '系统管理', name: '用户管理'"]
  ])
  anchorPackage(root, 'system-role', '@zjarlin/system-role', [
    ['system/role/index.vue', "parentName: '系统管理', name: '角色管理'"]
  ])
  hostDirectories(root, { 系统管理: '/system' })
  assert.deepEqual(checkPageAnchorSettings(root).problems, [])
})

test('共享目录未在宿主目录表登记：报出目录名、包名与页面样例', () => {
  const root = fixture()
  anchorPackage(root, 'system-user', '@zjarlin/system-user', [
    ['system/user/index.vue', "parentName: '系统管理', name: '用户管理'"]
  ])
  anchorPackage(root, 'system-role', '@zjarlin/system-role', [
    ['system/role/index.vue', "parentName: '系统管理', name: '角色管理'"]
  ])
  hostDirectories(root, {})
  const { problems } = checkPageAnchorSettings(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /目录「系统管理」/)
  assert.match(problems[0], /system\/role/)
  assert.match(problems[0], /system-user/)
  assert.match(problems[0], /directories/)
})

test('单包独占的目录未登记也不报（包不在，页面也不在，URL 不会漂）', () => {
  const root = fixture()
  anchorPackage(root, 'demo', '@zjarlin/demo', [
    ['demo/screen/index.vue', "parentName: '示例', name: '示例屏幕'"],
    ['demo/other/index.vue', "parentName: '示例', name: '另一个示例'"]
  ])
  hostDirectories(root, {})
  assert.deepEqual(checkPageAnchorSettings(root).problems, [])
})

test('页面写了 parent：报错，并指路本包 pages 配置', () => {
  const root = fixture()
  anchorPackage(root, 'system-user', '@zjarlin/system-user', [
    ['system/user/index.vue', "parent: '/system', parentName: '系统管理', name: '用户管理'"]
  ])
  hostDirectories(root, { 系统管理: '/system' })
  const { problems } = checkPageAnchorSettings(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /system\/user\/index/)
  assert.match(problems[0], /`parent`/)
  assert.match(problems[0], /pages/)
})

test('页面写了 path / hidden：各报一条', () => {
  const root = fixture()
  anchorPackage(root, 'system-user', '@zjarlin/system-user', [
    ['system/user/index.vue', "parentName: '系统管理', name: '用户管理', path: '/system/user', hidden: true"]
  ])
  hostDirectories(root, { 系统管理: '/system' })
  const { problems } = checkPageAnchorSettings(root)
  assert.equal(problems.length, 2)
  assert.ok(problems.some((p) => /`path`/.test(p)), problems.join('\n'))
  assert.ok(problems.some((p) => /`hidden`/.test(p)), problems.join('\n'))
})

test('旧名 group：报错并指路 parentName', () => {
  const root = fixture()
  anchorPackage(root, 'system-role', '@zjarlin/system-role', [
    ['system/role/index.vue', "group: '系统管理', name: '角色管理'"]
  ])
  hostDirectories(root, { 系统管理: '/system' })
  const { problems } = checkPageAnchorSettings(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /system\/role\/index/)
  assert.match(problems[0], /group/)
  assert.match(problems[0], /parentName/)
})

test('按钮上的 v-meta 带 permission：页面锚点合规时不被误报', () => {
  const root = fixture()
  anchorPackage(root, 'system-user', '@zjarlin/system-user', [
    [
      'system/user/index.vue',
      "import Btn from './buttons.vue'\n<template><div v-meta=\"{ parentName: '系统管理', name: '用户管理' }\">" +
        "<el-button v-meta=\"{ name: '新增', permission: 'system:user:create' }\">新增</el-button></div></template>"
    ]
  ])
  anchorPackage(root, 'system-role', '@zjarlin/system-role', [
    ['system/role/index.vue', "parentName: '系统管理', name: '角色管理'"]
  ])
  hostDirectories(root, { 系统管理: '/system' })
  assert.deepEqual(checkPageAnchorSettings(root).problems, [])
})

test('非页面功能字段（desc / id / page / directory）放行，不误报', () => {
  const root = fixture()
  anchorPackage(root, 'demo', '@zjarlin/demo', [
    ['demo/screen/index.vue', "parentName: '示例', name: '示例屏幕', desc: '说明', id: 'demo-screen', page: 'list', directory: 'demo'"]
  ])
  hostDirectories(root, {})
  assert.deepEqual(checkPageAnchorSettings(root).problems, [])
})

test('ui/pages.config.json 是坏 JSON：报一条而不抛错', () => {
  const root = fixture()
  // 单包独占的目录不触发「未登记」，确保这里只留下 JSON 解析这一条。
  anchorPackage(root, 'demo', '@zjarlin/demo', [
    ['demo/screen/index.vue', "parentName: '示例', name: '示例屏幕'"]
  ])
  write(root, 'ui/pages.config.json', '{ "directories": ')
  const { problems } = checkPageAnchorSettings(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /ui\/pages\.config\.json 不是合法 JSON/)
})

test.after(() => cleanup())


