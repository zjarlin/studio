// 门禁的回归测试：九条规则各给最小夹具，坏法确认都能被抓到、合规夹具确认不会误报。
// 用 node:test，与应用无关，随 studio 一起发布。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { checkBackendHalves, checkFeaturePackages, checkHostDependencies, checkInstalledMenus, checkManualForms, checkNoSidecarPageConfig, checkPackageDelivery, checkPageAnchorSettings, checkSingleMenuVisibility, checkTestPlacement, checkTreeKitUsage, readLiveMenuComponents, summarize } from '../index.mjs'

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
  goodPackage(root, 'iot/iot-alert', '@zjarlin/iot-alert-ui')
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
  write(root, 'studio/packages/biz/iot/iot-alert/frontend/views/iot/alert/index.vue', '<template><div /></template>')
  const { problems } = checkFeaturePackages(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /只有 frontend\/views\/ 没有 package\.json/)
})

test('约定优于配置：有 frontend/views 但不写 pages.ts 也是合规页面包', () => {
  const root = fixture()
  // 只写清单与页面目录：没有 `pages.ts`、没有 `exports['./pages']`。
  // 装一个依赖就出菜单，不该要求每个包手抄一行同样内容的入口文件。
  write(root, 'studio/packages/biz/demo/package.json', JSON.stringify({
    name: '@zjarlin/demo-ui',
    version: '0.0.0',
    exports: { '.': './frontend/index.ts', './frontend/*': './frontend/*' }
  }))
  write(root, 'studio/packages/biz/demo/frontend/index.ts', 'export const x = 1')
  write(root, 'studio/packages/biz/demo/frontend/views/demo/index.vue', '<template><div /></template>')
  const { problems } = checkFeaturePackages(root)
  assert.deepEqual(problems, [])
  assert.equal(summarize(root).length, 1)
  assert.equal(summarize(root)[0].pages, null, '没写入口时报告里是 null，而不是被判成缺失')
})

test('有页面目录却导出 pages 但不落到 pages.ts：仍报错', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', JSON.stringify({
    name: '@zjarlin/demo-ui',
    version: '0.0.0',
    exports: { '.': './pages.ts', './pages': './src/pages.ts' }
  }))
  write(root, 'studio/packages/biz/demo/src/pages.ts', pages)
  write(root, 'studio/packages/biz/demo/frontend/views/demo/index.vue', '<template><div /></template>')
  const { problems } = checkFeaturePackages(root)
  assert.ok(problems.some((p) => /必须是 `\.\/pages\.ts`/.test(p)), problems.join('\n'))
})

test('没有页面目录却导出 pages：报「必须落在 views 下」', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', manifest('@zjarlin/demo-ui'))
  write(root, 'studio/packages/biz/demo/pages.ts', pages)
  const { problems } = checkFeaturePackages(root)
  assert.ok(problems.some((p) => /页面必须落在/.test(p)), problems.join('\n'))
})

test('包清单契约：页面入口必须在包根 pages.ts', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/x/package.json', JSON.stringify({ name: '@zjarlin/x', exports: { './pages': './src/pages.ts' } }))
  write(root, 'studio/packages/biz/x/src/pages.ts', pages)
  write(root, 'studio/packages/biz/x/src/views/a.vue', '<template><div /></template>')
  const { problems } = checkFeaturePackages(root)
  assert.ok(problems.some((p) => /必须是 `\.\/pages\.ts`/.test(p)), problems.join('\n'))
})

test('依赖声明：用了 UI 功能包却没写进 package.json', () => {
  const root = fixture()
  goodPackage(root, 'iot/iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'studio/packages/common/infra-ui/ui-data-view/package.json', JSON.stringify({
    name: '@zjarlin/ui-data-view',
    exports: { './table': './frontend/table/index.ts' },
    files: ['package.json', 'frontend']
  }))
  write(root, 'studio/packages/common/infra-ui/ui-data-view/frontend/table/index.ts', 'export const Table = String\n')
  write(
    root,
    'studio/packages/biz/iot/iot-alert/frontend/views/iot/alert/form.vue',
    "import { Table } from '@zjarlin/ui-data-view/table'\n<template><div /></template>"
  )
  const { problems } = checkFeaturePackages(root)
  assert.ok(problems.some((p) => /使用了 @zjarlin\/ui-data-view/.test(p)), problems.join('\n'))
})

test('平行目录：frontend/api 只服务一个切片 = 功能被拆成两处', () => {
  const root = fixture()
  goodPackage(root, 'iot/iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'studio/packages/biz/iot/iot-alert/frontend/api/alert.ts', 'export const x = 1')
  write(
    root,
    'studio/packages/biz/iot/iot-alert/frontend/views/iot/alert/form.vue',
    "import { x } from '../../../api/alert'\n<template><div /></template>"
  )
  const { problems } = checkFeaturePackages(root)
  assert.ok(problems.some((p) => /功能被拆成两处/.test(p)), problems.join('\n'))
})

test('跨切片直连：只能引对端 public.ts', () => {
  const root = fixture()
  goodPackage(root, 'iot/iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'studio/packages/biz/iot/iot-alert/frontend/views/iot/rule/index.vue', '<template><div /></template>')
  write(root, 'studio/packages/biz/iot/iot-alert/frontend/views/iot/rule/inner.ts', 'export const y = 2')
  write(
    root,
    'studio/packages/biz/iot/iot-alert/frontend/views/iot/alert/form.vue',
    "import { y } from '../rule/inner'\n<template><div /></template>"
  )
  const { problems } = checkFeaturePackages(root)
  assert.ok(problems.some((p) => /跨功能切片 iot\/rule/.test(p)), problems.join('\n'))
})

test('悬空引用：搬家没改完的路径', () => {
  const root = fixture()
  goodPackage(root, 'iot/iot-alert', '@zjarlin/iot-alert-ui')
  write(
    root,
    'studio/packages/biz/iot/iot-alert/frontend/views/iot/alert/form.vue',
    "import { z } from '../legacy/gone'\n<template><div /></template>"
  )
  const { problems } = checkFeaturePackages(root)
  assert.ok(problems.some((p) => /解析不到文件/.test(p)), problems.join('\n'))
})

// —— 第七条：后端下发 ≠ 前端能渲染 ——
//
// 这是真实踩过的坏法：告警/规则已经拆成独立功能包，宿主却没加依赖。
// 目录齐全、构建全绿、CI 全绿，只有点菜单时是空页。

// 一个「宿主 + 一个页面包」的最小夹具：宿主装与不装由 withDependency 决定。
function hostFixture(root, { withDependency = true } = {}) {
  goodPackage(root, 'iot/iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'studio/packages/biz/iot/iot-alert/frontend/views/iot/alert/config/index.vue', '<template><div /></template>')
  write(root, 'studio/packages/biz/iot/iot-alert/frontend/views/iot/alert/record/index.vue', '<template><div /></template>')
  const dependencies = withDependency ? { '@zjarlin/iot-alert-ui': 'file:../studio/packages/biz/iot/iot-alert' } : {}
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

test('白名单放行（宿主历史写法）也按同一套判定', () => {
  const root = fixture()
  goodPackage(root, 'iot/iot-alert', '@zjarlin/iot-alert-ui')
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
// 某宿主的 main 曾引用 @zjarlin/axios-configuration，而 studio 的 pin 停在
// 那个包被合入之前：干净检出上 bun install --frozen-lockfile 直接失败，本地因 node_modules 残留而看不出来。

test('宿主依赖指向 studio 里不存在的目录：报出且点明 pin 可能没升', () => {
  const root = fixture()
  write(root, 'ui/package.json', JSON.stringify({
    dependencies: { '@zjarlin/axios-configuration': 'file:../studio/packages/common/infra-ui/axios-configuration' }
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

// —— 第九条：页面锚点的字段必须在注册表里，共享目录必须在源码里钉住 URL ——
//
// 早期版本要求页面锚点「只写名字」，其余字段进宿主的目录表与包根的页面覆盖表；
// 那套旁路配置已经整层删除（同一份事实散在两个文件里，改一个 URL 要看两处），
// 于是这一条只剩两件事：
//   A. 页面锚点里出现的键必须是 `meta-fields.ts` 注册过的字段 —— 字段清单从那个文件抽取，
//      单一事实源；未登记就报错并指路 `registerMetaField()`。
//   B. 由 ≥2 个包供页面的中文目录，必须有一个页面用 `parent` 钉住 URL。没有旁路表兜底之后，
//      这是「拆包不改 URL」的唯一保证；那一页跟着它的包下线，URL 就退回中文名拼音，
//      `system_menu` 里按 URL 认领的旧目录行会停用，目录上的角色授权一并丢失。

// 注册表直接读真实文件：门禁与测试共用同一份字段清单，夹具自己编一份就测不到真规则。
const REGISTRY_SOURCE = readFileSync(
  join(import.meta.dirname, '..', '..', '..', 'packages', 'common', 'infra-ui', 'permission-meta', 'frontend', 'catalog', 'meta-fields.ts'),
  'utf8'
)

function anchorPackage(root, dir, name, entries) {
  write(root, 'studio/packages/common/infra-ui/permission-meta/frontend/catalog/meta-fields.ts', REGISTRY_SOURCE)
  write(root, `studio/packages/biz/${dir}/package.json`, manifest(name))
  write(root, `studio/packages/biz/${dir}/pages.ts`, pages)
  for (const [rel, meta] of entries) {
    const content = meta.includes('v-meta=') || meta.startsWith('<') ? meta : `<template><div v-meta="{ ${meta} }" /></template>`
    write(root, `studio/packages/biz/${dir}/frontend/views/${rel}`, content)
  }
}

test('合规：两包共享「系统管理」，某页用 parent 钉了 URL，字段全在注册表里', () => {
  const root = fixture()
  anchorPackage(root, 'system-user', '@zjarlin/system-user', [
    ['system/user/index.vue', "parentName: '系统管理', parent: '/system', name: '用户管理'"]
  ])
  anchorPackage(root, 'system-role', '@zjarlin/system-role', [
    ['system/role/index.vue', "parentName: '系统管理', name: '角色管理'"]
  ])
  assert.deepEqual(checkPageAnchorSettings(root).problems, [])
})

test('共享目录的页面在同一个顶层文件夹里：URL 由文件夹决定，不需要 parent', () => {
  const root = fixture()
  anchorPackage(root, 'system-user', '@zjarlin/system-user', [
    ['system/user/index.vue', "parentName: '系统管理', name: '用户管理'"]
  ])
  anchorPackage(root, 'system-role', '@zjarlin/system-role', [
    ['system/role/index.vue', "parentName: '系统管理', name: '角色管理'"]
  ])
  assert.deepEqual(checkPageAnchorSettings(root).problems, [])
})

test('共享目录的页面分散在不同顶层文件夹：推不出共同 URL，报出目录名、包名与页面样例', () => {
  const root = fixture()
  anchorPackage(root, 'system-user', '@zjarlin/system-user', [
    ['system/user/index.vue', "parentName: '系统管理', name: '用户管理'"]
  ])
  // 另一页放在 `admin/` 下：两页没有共同的上级文件夹，目录 URL 会退回中文名拼音。
  anchorPackage(root, 'system-role', '@zjarlin/system-role', [
    ['admin/role/index.vue', "parentName: '系统管理', name: '角色管理'"]
  ])
  const { problems } = checkPageAnchorSettings(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /目录「系统管理」/)
  assert.match(problems[0], /admin\//)
  assert.match(problems[0], /system\//)
  assert.match(problems[0], /parent/)
})

test('单包独占的目录没写 parent 也不报（包不在，页面也不在，URL 不会漂）', () => {
  const root = fixture()
  anchorPackage(root, 'demo', '@zjarlin/demo', [
    ['demo/screen/index.vue', "parentName: '示例', name: '示例屏幕'"],
    ['demo/other/index.vue', "parentName: '示例', name: '另一个示例'"]
  ])
  assert.deepEqual(checkPageAnchorSettings(root).problems, [])
})

test('同一目录的两页写了不同的 parent：报冲突，而不是后写的赢', () => {
  const root = fixture()
  anchorPackage(root, 'system-user', '@zjarlin/system-user', [
    ['system/user/index.vue', "parentName: '系统管理', parent: '/system', name: '用户管理'"]
  ])
  anchorPackage(root, 'system-role', '@zjarlin/system-role', [
    ['system/role/index.vue', "parentName: '系统管理', parent: '/sys', name: '角色管理'"]
  ])
  const { problems } = checkPageAnchorSettings(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /目录「系统管理」的 URL 冲突/)
  assert.match(problems[0], /\/system/)
  assert.match(problems[0], /\/sys/)
})

test('页面锚点写了未登记的字段：报错并指路 registerMetaField', () => {
  const root = fixture()
  anchorPackage(root, 'demo', '@zjarlin/demo', [
    ['demo/screen/index.vue', "parentName: '示例', name: '示例屏幕', mobilScreen: true"]
  ])
  const { problems } = checkPageAnchorSettings(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /`mobilScreen`/)
  assert.match(problems[0], /registerMetaField/)
  // 报错文案要给出可用字段，免得再猜一遍。
  assert.match(problems[0], /mobileScreen/)
})

test('组件选项字段（mobileScreen）写在页面锚点：报错并指路 defineOptions', () => {
  const root = fixture()
  anchorPackage(root, 'field', '@zjarlin/field', [
    ['field/task/index.vue', "parentName: '现场作业', name: '现场任务', mobileScreen: true"]
  ])
  const { problems } = checkPageAnchorSettings(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /组件选项字段 `mobileScreen`/)
  assert.match(problems[0], /defineOptions/)
})

test('组件选项字段（layout / mobileFooter / keepAlive）写在页面锚点：逐个报出', () => {
  const root = fixture()
  anchorPackage(root, 'shape', '@zjarlin/shape', [
    ['shape/a/index.vue', "parentName: '示例', name: '甲', layout: 'mobile'"],
    ['shape/b/index.vue', "parentName: '示例', name: '乙', mobileFooter: true"],
    ['shape/c/index.vue', "parentName: '示例', name: '丙', keepAlive: false"]
  ])
  const { problems } = checkPageAnchorSettings(root)
  assert.equal(problems.length, 3)
  for (const field of ['layout', 'mobileFooter', 'keepAlive']) {
    assert.ok(problems.some((p) => p.includes(`组件选项字段 \`${field}\``)), `缺少 ${field} 的报错`)
  }
})

test('组件选项字段写进 defineOptions：页面锚点干净，不报', () => {
  const root = fixture()
  anchorPackage(root, 'shape', '@zjarlin/shape', [
    [
      'shape/a/index.vue',
      "<script setup>\ndefineOptions({ layout: 'mobile', mobileFooter: true, keepAlive: false })\n</script>\n" +
        "<template><div v-meta=\"{ parentName: '示例', name: '甲' }\" /></template>"
    ]
  ])
  assert.deepEqual(checkPageAnchorSettings(root).problems, [])
})

test('注册表没标 componentOwned 的字段照旧放行（不是所有页面字段都归组件）', () => {
  const root = fixture()
  anchorPackage(root, 'demo', '@zjarlin/demo', [
    ['demo/screen/index.vue', "parentName: '示例', name: '示例屏幕', path: '/demo/screen', hidden: true"]
  ])
  assert.deepEqual(checkPageAnchorSettings(root).problems, [])
})

test('组件归属是注册表上的标记：给自定义字段标 componentOwned 也立刻被门禁认', () => {
  // 名单若在门禁里硬编码，这条会失败。判据必须是 `meta-fields.ts` 的 `componentOwned` ——
  // 否则加一个新形状字段要改三处，漏一处就是「采集器认、门禁不认」。
  const root = fixture()
  anchorPackage(root, 'demo', '@zjarlin/demo', [
    ['demo/screen/index.vue', "parentName: '示例', name: '示例屏幕', sceneShell: 'wide'"]
  ])
  const registry = REGISTRY_SOURCE.replace(
    '  // ---- 后端菜单配置 ----',
    "  sceneShell: { type: 'string', summary: '测试用的形状字段', componentOwned: true },\n\n  // ---- 后端菜单配置 ----"
  )
  assert.notEqual(registry, REGISTRY_SOURCE, '夹具没改到注册表')
  write(root, 'studio/packages/common/infra-ui/permission-meta/frontend/catalog/meta-fields.ts', registry)
  const { problems } = checkPageAnchorSettings(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /组件选项字段 `sceneShell`/)
  assert.match(problems[0], /defineOptions/)
})

test('字段说明里出现成对花括号（文档示例）不会把字段体切错', () => {
  // `matchingBrace` 若不跳字符串，摘要里那句 `defineOptions({ … })` 就会让括号配对错位，
  // 症状是「后一个字段的标记读到前一个字段上」—— 表现为门禁随机漏报或误报。
  const root = fixture()
  anchorPackage(root, 'demo', '@zjarlin/demo', [
    ['demo/screen/index.vue', "parentName: '示例', name: '示例屏幕', mobileFooter: true"]
  ])
  const registry = REGISTRY_SOURCE.replace(
    '  // ---- 后端菜单配置 ----',
    "  quoted: { type: 'string', summary: '示例里写 `defineOptions({ name: \'X\' })` 的成对花括号' },\n\n  // ---- 后端菜单配置 ----"
  )
  write(root, 'studio/packages/common/infra-ui/permission-meta/frontend/catalog/meta-fields.ts', registry)
  const { problems } = checkPageAnchorSettings(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /组件选项字段 `mobileFooter`/)
})

test('页面锚点把字段值当键写：单独指路「是不是漏了引号」', () => {
  const root = fixture()
  anchorPackage(root, 'demo', '@zjarlin/demo', [
    ['demo/screen/index.vue', "parentName: '示例', name: '示例屏幕', boolean: true"]
  ])
  const { problems } = checkPageAnchorSettings(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /像字段值而不是字段名/)
})

test('旧名 group：报错并指路 parentName', () => {
  const root = fixture()
  anchorPackage(root, 'system-role', '@zjarlin/system-role', [
    ['system/role/index.vue', "group: '系统管理', name: '角色管理'"]
  ])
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
      "import Btn from './buttons.vue'\n<template><div v-meta=\"{ parentName: '系统管理', parent: '/system', name: '用户管理' }\">" +
        "<el-button v-meta=\"{ name: '新增', permission: 'system:user:create' }\">新增</el-button></div></template>"
    ]
  ])
  assert.deepEqual(checkPageAnchorSettings(root).problems, [])
})

test('非菜单语义的字段（desc / page / directory）都在注册表里，放行', () => {
  const root = fixture()
  anchorPackage(root, 'demo', '@zjarlin/demo', [
    ['demo/screen/index.vue', "parentName: '示例', name: '示例屏幕', desc: '说明', page: 'list', directory: 'demo'"]
  ])
  assert.deepEqual(checkPageAnchorSettings(root).problems, [])
})

test('注册表文件缺失：点名缺哪个文件，不静默放行', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', manifest('@zjarlin/demo'))
  write(root, 'studio/packages/biz/demo/pages.ts', pages)
  write(root, 'studio/packages/biz/demo/frontend/views/demo/screen/index.vue', '<template><div /></template>')
  assert.throws(() => checkPageAnchorSettings(root), /找不到 v-meta 字段注册表/)
})

// —— 第十二条：源码里禁止出现旁路页面配置 ——
//
// 页面的事实只写在它自己的 `v-meta` 里；`pages.config.json` 那一套（宿主目录表 + 各包页面覆盖）
// 曾让「改 .vue 没反应」，已整层删除。这里固化成静态检查，防止它以任何形式复活。

test('干净仓库：没有任何 pages.config 文件或引用，不报', () => {
  const root = fixture()
  goodPackage(root, 'iot/iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'ui/src/main.ts', "import catalog from 'virtual:page-catalog'\nexport const x = catalog\n")
  write(root, 'ui/src/pages.json', JSON.stringify({ ok: true }))
  assert.deepEqual(checkNoSidecarPageConfig(root).problems, [])
})

test('旁路配置文件复活：点名文件与正确落点', () => {
  const root = fixture()
  goodPackage(root, 'iot/iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'ui/pages.config.json', JSON.stringify({ directories: {} }))
  write(root, 'studio/packages/biz/iot/iot-alert/pages.config.json', JSON.stringify({ pages: {} }))
  const { problems } = checkNoSidecarPageConfig(root)
  assert.equal(problems.length, 2)
  assert.ok(problems.some((p) => p.includes('ui/pages.config.json')))
  assert.ok(problems.some((p) => p.includes('studio/packages/biz/iot/iot-alert/pages.config.json')))
  for (const p of problems) assert.match(p, /v-meta/)
})

test('源码里还在读这份配置：删了文件也要报，不留静默死路径', () => {
  const root = fixture()
  goodPackage(root, 'iot/iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'ui/src/settings.ts', "export const file = 'pages.config.json'\n")
  write(root, 'studio/packages/biz/iot/iot-alert/pages.ts', "// 读 pages.config.json\nexport const pages = {}\n")
  const { problems } = checkNoSidecarPageConfig(root)
  assert.equal(problems.length, 2)
  assert.ok(problems.every((p) => /不允许引用/.test(p)))
})

test('文档里写这个名字不受限：解释「为什么不要这么做」必须能提到它', () => {
  const root = fixture()
  goodPackage(root, 'iot/iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'docs/features/v-meta-config/README.md', '曾经的 pages.config.json 已删除\n')
  write(root, 'studio/packages/biz/iot/iot-alert/README.md', '不再有 pages.config.json\n')
  assert.deepEqual(checkNoSidecarPageConfig(root).problems, [])
})

test('构建产物与 node_modules 不参与判定', () => {
  const root = fixture()
  goodPackage(root, 'iot/iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'ui/dist/notes.ts', "export const f = 'pages.config.json'\n")
  write(root, 'ui/node_modules/dep/index.ts', "export const f = 'pages.config.json'\n")
  assert.deepEqual(checkNoSidecarPageConfig(root).problems, [])
})

// —— 第十三条：树操作统一走 tree-kit ——

/** 造一个落在门禁扫描范围内的文件。 */
const treeScopeFile = (root, rel, content) => write(root, `studio/packages/system/system-user/backend/${rel}`, content)

test('树操作：用了 tree-kit 的文件不再查手写模式', () => {
  const root = fixture()
  treeScopeFile(root, 'tree.ts',
    "import { listToTree } from '@zjarlin/tree-kit/shared'\n" +
    'const childrenByParent = new Map()\n')
  assert.deepEqual(checkTreeKitUsage(root).problems, [])
})

test('树操作：手写「父 → 子」分组表被拦', () => {
  const root = fixture()
  treeScopeFile(root, 'tree.ts', 'export function build(rows) {\n  const childrenByParent = new Map()\n}\n')
  const { problems } = checkTreeKitUsage(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /分组表/)
  assert.match(problems[0], /tree-kit/)
})

test('树操作：手写递归建树被拦', () => {
  const root = fixture()
  treeScopeFile(root, 'tree.ts', 'const buildNode = (row) => ({ ...row })\n')
  assert.match(checkTreeKitUsage(root).problems[0] ?? '', /递归建树/)
})

test('树操作：`node.children.push()` 被拦，但拼请求体数组不算', () => {
  const root = fixture()
  treeScopeFile(root, 'a.ts', 'parent.children.push(node)\n')
  assert.match(checkTreeKitUsage(root).problems[0] ?? '', /挂子节点/)

  const ok = fixture()
  // `children.push(childOf(...))` 是在拼请求体数组，与树无关（menu-write.ts 就是这种）。
  treeScopeFile(ok, 'b.ts', 'children.push(childOf(element))\n')
  assert.deepEqual(checkTreeKitUsage(ok).problems, [])
})

test('树操作：测试文件与扫描范围外的文件不受限', () => {
  const root = fixture()
  treeScopeFile(root, 'tests/tree.test.ts', 'const buildNode = (row) => row\n')
  write(root, 'studio/packages/biz/scada/scada-editor/frontend/graphics/x.ts', 'const buildNode = (n) => n\n')
  assert.deepEqual(checkTreeKitUsage(root).problems, [])
})

// —— 第十四条：菜单显隐只有一个判据（后端 `visible` / 源码 `hidden`） ——

/** 造一个落在菜单语义扫描范围内的文件。 */
const menuScopeFile = (root, rel, content) =>
  write(root, `studio/packages/common/ui-kit/frontend/features/navigation/${rel}`, content)

test('菜单显隐：干净仓库不报，侧栏抽屉按屏宽收起不算违规', () => {
  const root = fixture()
  menuScopeFile(root, 'catalog.mjs',
    'export const isMenuVisible = (row) => ![false, 0, \'false\', \'0\'].includes(row?.visible)\n')
  // 「窄屏收起侧栏」是壳的外观，不是菜单显隐；只看同一行里既有 isMobile 又有 filter 的组合。
  write(root, 'studio/packages/plugin-foundation/std-studio/frontend/plugins/layout/AdminLayout.vue',
    '<script setup>\nconst collapsed = computed(() => settings.collapsed && !isMobile.value)\n</script>\n')
  assert.deepEqual(checkSingleMenuVisibility(root).problems, [])
})

test('菜单显隐：只对一端生效的字段被拦，文案指向唯一判据', () => {
  for (const field of ['mobileHidden', 'hideOnMobile', 'desktopOnly', 'mobileVisible']) {
    const root = fixture()
    menuScopeFile(root, 'types.ts', `export interface Row { ${field}?: boolean }\n`)
    const { problems } = checkSingleMenuVisibility(root)
    assert.equal(problems.length, 1, field)
    assert.match(problems[0], new RegExp('`' + field + '`'))
    assert.match(problems[0], /visible/)
    assert.match(problems[0], /MENU_ITEMS/)
    assert.match(problems[0], /MOBILE_NAV_SLOT/)
  }
})

test('菜单显隐：按屏宽过滤菜单被拦，纯屏宽判断不误伤', () => {
  const root = fixture()
  // 真实坏法：同一行里既看屏宽又过滤菜单（「手机上只留三项」这类自作主张）。
  menuScopeFile(root, 'useMenuNavigation.ts',
    'const rows = menus.filter((row) => row.visible)\nconst visible = rows.filter((row) => !isMobile || row.mobile)\n')
  const { problems } = checkSingleMenuVisibility(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /按屏宽过滤/)
  assert.match(problems[0], /isMobile/)

  // 同一文件里屏宽与 filter 不在同一行：不报（那是两件独立的事）。
  const ok = fixture()
  menuScopeFile(ok, 'useMenuNavigation.ts',
    'const isMobile = ref(false)\nconst rows = menus.filter((row) => row.visible)\n')
  assert.deepEqual(checkSingleMenuVisibility(ok).problems, [])
})

test('菜单显隐：测试文件与扫描范围外的文件不受限', () => {
  const root = fixture()
  write(root, 'studio/packages/common/ui-kit/frontend/features/navigation/catalog.test.mjs',
    "const row = { mobileHidden: true }\n")
  write(root, 'studio/packages/biz/scada/scada-editor/frontend/graphics/mobileHidden.ts', 'export const d = 1\n')
  assert.deepEqual(checkSingleMenuVisibility(root).problems, [])
})

// —— 第十九条：字段录入表单一律由契约渲染 ——
//
// 四个方向必测：手写录入表单被抓、搜索栏放行、白名单放行、`MetadataForm` 自己放行。
// 少了「搜索栏放行」这一条，63 个列表页会一起变红，而人只会把白名单加满。
test('手写录入表单：非白名单的 `<el-form>` 即报', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/foo-ui/frontend/views/foo/FooForm.vue',
    '<template><Dialog><el-form :model="form"><el-form-item prop="name" /></el-form></Dialog></template>\n')
  const { problems, checked } = checkManualForms(root)
  assert.equal(checked, 1)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /FooForm\.vue/)
  assert.match(problems[0], /MetadataForm/)
  assert.match(problems[0], /manual-form-whitelist/)
})

test('手写录入表单：`:inline="true"` 的搜索栏放行', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/foo-ui/frontend/views/foo/index.vue',
    '<template><el-form :inline="true" :model="query"><el-form-item prop="name" /></el-form></template>\n')
  assert.deepEqual(checkManualForms(root).problems, [])
})

test('手写录入表单：白名单文件放行（含待迁移）', () => {
  const root = fixture()
  // 直接从真实白名单里取一条，避免「白名单改了、用例没跟上」。
  const rel = 'studio/packages/system/system-user/frontend/views/system/role/RoleAssignMenuForm.vue'
  write(root, rel, '<template><el-form :model="form"><el-form-item prop="x" /></el-form></template>\n')
  assert.deepEqual(checkManualForms(root).problems, [])
})

test('手写录入表单：`MetadataForm` 自己放行（它渲染的是 avue-form）', () => {
  const root = fixture()
  const rel = 'studio/packages/common/infra/runtime-crud/frontend/MetadataForm.vue'
  write(root, rel, '<template><avue-form :option="tableOption" /></template>\n')
  write(root, 'studio/packages/biz/foo-ui/frontend/views/foo/FooView.vue',
    '<template><MetadataForm :option="option" /></template>\n')
  assert.deepEqual(checkManualForms(root).problems, [])
})

test.after(() => cleanup())

// —— 第十五条：测试文件必须在 `tests/` / `test/` 目录 ——
//
// 这条规则的回归只需要两个方向：与源码同目录的测试要被抓到，`tests/` 里的测试不能误报。
test('测试文件必须放在 tests/ 目录：与源码同目录即报', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/foo-ui/frontend/scene.test.mjs', "import test from 'node:test'\n")
  write(root, 'studio/packages/biz/foo-ui/frontend/scene.mjs', 'export const a = 1\n')
  const { problems, checked } = checkTestPlacement(root)
  assert.equal(checked, 1)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /scene\.test\.mjs/)
  assert.match(problems[0], /tests\//)
})

test('测试文件必须放在 tests/ 目录：tests 与 test 两种目录名都不报', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/foo-ui/tests/scene.test.mjs', "import test from 'node:test'\n")
  write(root, 'studio/packages/common/bar/test/widget.test.ts', "import test from 'node:test'\n")
  write(root, 'ui/test/paging.test.mjs', "import test from 'node:test'\n")
  const { problems } = checkTestPlacement(root)
  assert.deepEqual(problems, [])
})

test('测试文件必须放在 tests/ 目录：__tests__ 也算合规目录', () => {
  const root = fixture()
  write(root, 'studio/packages/common/bar/__tests__/widget.test.tsx', 'export {}\n')
  assert.deepEqual(checkTestPlacement(root).problems, [])
})

test('测试文件必须放在 tests/ 目录：源码里的 .spec.ts 同样违规', () => {
  const root = fixture()
  write(root, 'ui/scripts/helper.spec.ts', 'export {}\n')
  const { problems } = checkTestPlacement(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /helper\.spec\.ts/)
})

// —— 第十八条：包根不留开发脚手架，制品不含测试与 tsconfig ——
//
// 两类事故都发生过：`PreviewWrapper.vue` 这类脚手架按宿主目录形状解析，搬进业务包后
// 既没人 typecheck（包 tsconfig 只 include 半边），又会被 `npm pack` 发出去；
// 不写 `files` 时 npm 连 `tests/` 和 `tsconfig.json` 一起打包。
const packagedOk = (root, rel, extra = {}) =>
  write(root, `studio/packages/biz/${rel}/package.json`,
    JSON.stringify({ name: `@zjarlin/${rel.replace(/\//g, '-')}-ui`, version: '0.0.0', files: ['package.json', 'frontend', '!tests'], ...extra }))

test('制品交付：包根出现预览脚手架即报（按文件名，不看内容）', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/iot/iot-alert/PreviewWrapper.vue', '<template><div /></template>')
  write(root, 'studio/packages/biz/iot/iot-alert/package.json',
    JSON.stringify({ name: '@zjarlin/iot-alert-ui', version: '0.0.0', files: ['package.json', 'frontend'] }))
  const { problems } = checkPackageDelivery(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /PreviewWrapper\.vue/)
  assert.match(problems[0], /component-shots/)
})

test('制品交付：`link-host-modules.mjs` 与 `preview.config.ts` 同样算脚手架', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/iot/iot-device/link-host-modules.mjs', 'export {}\n')
  write(root, 'studio/packages/biz/iot/iot-device/preview.config.ts', 'export default {}\n')
  write(root, 'studio/packages/biz/iot/iot-device/package.json',
    JSON.stringify({ name: '@zjarlin/iot-device-ui', version: '0.0.0', files: ['package.json', 'frontend'] }))
  const { problems } = checkPackageDelivery(root)
  assert.equal(problems.length, 2)
  assert.match(problems[0], /preview\.config\.ts/)
  assert.match(problems[1], /link-host-modules\.mjs/)
})

test('制品交付：缺少 files 白名单即报（按源码发布的包必须自己说清交付面）', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', JSON.stringify({ name: '@zjarlin/demo-ui', version: '0.0.0' }))
  const { problems } = checkPackageDelivery(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /缺少 `files` 白名单/)
  assert.match(problems[0], /tsconfig\.json/)
})

test('制品交付：正向白名单会扫进 tests/ 且没排除即报', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/tests/widget.test.ts', 'export {}\n')
  write(root, 'studio/packages/biz/demo/package.json',
    JSON.stringify({ name: '@zjarlin/demo-ui', version: '0.0.0', files: ['package.json', '*'] }))
  const { problems } = checkPackageDelivery(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /没有排除 `tests\/`/)
  assert.match(problems[0], /"!tests"/)
})

test('制品交付：精确白名单不覆盖 tests/ 时不必写 `!`；显式排除也通过', () => {
  const root = fixture()
  // A. `dist` / `README.md` 这种精确白名单根本扫不到 tests/ —— 不需要多余的 `!tests`。
  packagedOk(root, 'a')
  write(root, 'studio/packages/biz/a/tests/widget.test.ts', 'export {}\n')
  // B. 正向条目覆盖到 tests/ 时，`!tests` 与 `!**/tests` 都算排除。
  write(root, 'studio/packages/biz/b/tests/widget.test.ts', 'export {}\n')
  write(root, 'studio/packages/biz/b/package.json',
    JSON.stringify({ name: '@zjarlin/b-ui', version: '0.0.0', files: ['frontend', '!**/tests'] }))
  assert.deepEqual(checkPackageDelivery(root).problems, [])
})

test('制品交付：没有 package.json 的目录不算检查对象（交给第二条报）', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/empty/frontend/index.vue', '<template><div /></template>')
  assert.deepEqual(checkPackageDelivery(root).problems, [])
})

// —— 第十七条：装了后端半边，就必须出现在生成物里 ——
//
// 三个生成器的判据是「宿主装了哪些包」= `ui/package.json` ∪ `backend-ts/package.json`
// 的直接依赖。于是接新包只写 `ui` 一处；但这层推导坏起来是静的：bun workspaces 会把
// 成员 hoist 到根 `node_modules`，漏掉一个包时 `import '@zjarlin/x/controllers'` 照样
// 解析成功，症状是端点静默 404（`system-logger` 就这样丢过四个）。

const manifestWith = (name, exports) => JSON.stringify({ name, version: '0.0.0', exports })

function backendHalfFixture({ uiDeps, backendDeps, generatedControllers }) {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', manifestWith('@zjarlin/demo-ui', {
    './pages': './pages.ts',
    './controllers': './backend/controllers.ts'
  }))
  write(root, 'ui/package.json', JSON.stringify({ dependencies: uiDeps }))
  write(root, 'backend-ts/package.json', JSON.stringify({ dependencies: backendDeps }))
  write(root, 'backend-ts/generated/controllers.generated.ts',
    `export const CONTROLLER_PACKAGES = [\n${generatedControllers.map((n) => `  "${n}",`).join('\n')}\n] as const\n`)
  return root
}

test('后端半边：只写在 ui 依赖里也算装上，生成物里有它就通过', () => {
  const root = backendHalfFixture({
    uiDeps: { '@zjarlin/demo-ui': 'workspace:*' },
    backendDeps: {},
    generatedControllers: ['@zjarlin/demo-ui']
  })
  const { problems, checked } = checkBackendHalves(root)
  assert.deepEqual(problems, [])
  assert.equal(checked, 1)
})

test('后端半边：装了但生成物里没有 → 报错（生成器判据被改窄 / 忘了重跑）', () => {
  const root = backendHalfFixture({
    uiDeps: { '@zjarlin/demo-ui': 'workspace:*' },
    backendDeps: {},
    generatedControllers: []
  })
  const { problems } = checkBackendHalves(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /@zjarlin\/demo-ui/)
  assert.match(problems[0], /controllers\.generated\.ts/)
  assert.match(problems[0], /404/)
})

test('后端半边：生成物里有、但依赖已删 → 报错（要重新生成）', () => {
  const root = backendHalfFixture({
    uiDeps: {},
    backendDeps: {},
    generatedControllers: ['@zjarlin/demo-ui']
  })
  const { problems } = checkBackendHalves(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /已经不在宿主依赖里/)
  assert.match(problems[0], /bundle:all/)
})

test('后端半边：纯前端包不参与判定（不需要出现在生成物里）', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', manifestWith('@zjarlin/demo-ui', {
    './pages': './pages.ts',
    './frontend/*': './frontend/*'
  }))
  write(root, 'ui/package.json', JSON.stringify({ dependencies: { '@zjarlin/demo-ui': 'workspace:*' } }))
  write(root, 'backend-ts/package.json', JSON.stringify({ dependencies: {} }))
  write(root, 'backend-ts/generated/controllers.generated.ts', 'export const CONTROLLER_PACKAGES = []\n')
  const { problems, checked } = checkBackendHalves(root)
  assert.deepEqual(problems, [])
  assert.equal(checked, 0)
})

test('后端半边：纯后端包只写在 backend-ts 依赖里，同样放行', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/mail/package.json', manifestWith('@zjarlin/mail', {
    './controllers': './backend/controllers.ts'
  }))
  write(root, 'ui/package.json', JSON.stringify({ dependencies: {} }))
  write(root, 'backend-ts/package.json', JSON.stringify({ dependencies: { '@zjarlin/mail': 'workspace:*' } }))
  write(root, 'backend-ts/generated/controllers.generated.ts', 'export const CONTROLLER_PACKAGES = [\n  "@zjarlin/mail",\n]\n')
  assert.deepEqual(checkBackendHalves(root).problems, [])
})

test('后端半边：生成物还没生成时不判定（那条链由契约用例守）', () => {
  const root = backendHalfFixture({
    uiDeps: { '@zjarlin/demo-ui': 'workspace:*' },
    backendDeps: {},
    generatedControllers: []
  })
  rmSync(join(root, 'backend-ts/generated/controllers.generated.ts'))
  assert.deepEqual(checkBackendHalves(root).problems, [])
})
