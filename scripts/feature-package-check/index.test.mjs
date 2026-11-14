// 门禁的回归测试：八个坏法各给一个最小夹具，确认都能被抓到；
// 再给一个合规夹具，确认不会误报。用 node:test，与应用无关，随 studio 一起发布。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { checkFeaturePackages, checkHostDependencies, checkInstalledMenus, checkSharedDirectoryAnchors, readLiveMenuComponents, summarize } from './index.mjs'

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
const pages = "export const pages = import.meta.glob('./src/views/**/*.{vue,tsx}')"

function cleanup() {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
}

// 合规的最小页面包：一个切片的页面、api、公开入口都在 src/views/<切片>/ 内。
function goodPackage(root, dir, name, slice = 'iot/alert') {
  write(root, `studio/packages/biz/${dir}/package.json`, manifest(name))
  write(root, `studio/packages/biz/${dir}/pages.ts`, pages)
  write(root, `studio/packages/biz/${dir}/src/views/${slice}/index.vue`, '<template><div /></template>')
  write(root, `studio/packages/biz/${dir}/src/views/${slice}/api.ts`, 'export const a = 1')
  write(root, `studio/packages/biz/${dir}/src/views/${slice}/form.vue`, "import { a } from './api'\n<template><div /></template>")
  write(root, `studio/packages/biz/${dir}/src/views/${slice}/public.ts`, "export { a } from './api'")
}

test('合规的功能包不报错', () => {
  const root = fixture()
  goodPackage(root, 'iot-alert', '@zjarlin/iot-alert-ui')
  const { problems } = checkFeaturePackages(root)
  assert.deepEqual(problems, [])
  assert.equal(summarize(root).length, 1)
})

test('半成品包：只有 src/views 没有 package.json', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/iot-alert/src/views/iot/alert/index.vue', '<template><div /></template>')
  const { problems } = checkFeaturePackages(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /只有 src\/views\/ 没有 package\.json/)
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
    'studio/packages/biz/iot-alert/src/views/iot/alert/form.vue',
    "import request from '@ui-kit/http'\n<template><div /></template>"
  )
  const { problems } = checkFeaturePackages(root)
  assert.ok(problems.some((p) => /使用了 @zjarlin\/ui-kit/.test(p)), problems.join('\n'))
})

test('平行目录：src/api 只服务一个切片 = 功能被拆成两处', () => {
  const root = fixture()
  goodPackage(root, 'iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'studio/packages/biz/iot-alert/src/api/alert.ts', 'export const x = 1')
  write(
    root,
    'studio/packages/biz/iot-alert/src/views/iot/alert/form.vue',
    "import { x } from '../../../api/alert'\n<template><div /></template>"
  )
  const { problems } = checkFeaturePackages(root)
  assert.ok(problems.some((p) => /功能被拆成两处/.test(p)), problems.join('\n'))
})

test('跨切片直连：只能引对端 public.ts', () => {
  const root = fixture()
  goodPackage(root, 'iot-alert', '@zjarlin/iot-alert-ui')
  write(root, 'studio/packages/biz/iot-alert/src/views/iot/rule/index.vue', '<template><div /></template>')
  write(root, 'studio/packages/biz/iot-alert/src/views/iot/rule/inner.ts', 'export const y = 2')
  write(
    root,
    'studio/packages/biz/iot-alert/src/views/iot/alert/form.vue',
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
    'studio/packages/biz/iot-alert/src/views/iot/alert/form.vue',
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
  write(root, 'studio/packages/biz/iot-alert/src/views/iot/alert/config/index.vue', '<template><div /></template>')
  write(root, 'studio/packages/biz/iot-alert/src/views/iot/alert/record/index.vue', '<template><div /></template>')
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

// —— 第九条：跨包共享的目录，每个页面都要自带 parent ——
//
// 目录 URL 只由「写了 parent 的那一页」钉住，其余页面只写 parentName。目录被多个包共用时，
// 钉 URL 的那一页一旦跟着它的包下线，目录就退回中文名拼音：旧目录停用、目录上的角色授权丢失、
// 下面的页面从侧栏消失。实测（真实快照）不装 system-user → 系统管理 滑到 /xi-tong-guan-li。

function sharedDirPackage(root, dir, name, entries) {
  write(root, `studio/packages/biz/${dir}/package.json`, manifest(name))
  write(root, `studio/packages/biz/${dir}/pages.ts`, pages)
  for (const [rel, meta] of entries) {
    write(root, `studio/packages/biz/${dir}/src/views/${rel}`, `<template><div v-meta="{ ${meta} }" /></template>`)
  }
}

test('共享目录里有一页没写 parent：报出并点名页面', () => {
  const root = fixture()
  sharedDirPackage(root, 'sys-a', '@zjarlin/sys-a', [
    ['system/user/index.vue', "parent: '/system', parentName: '系统管理', name: '用户管理'"]
  ])
  sharedDirPackage(root, 'sys-b', '@zjarlin/sys-b', [
    ['system/role/index.vue', "parentName: '系统管理', name: '角色管理'"]
  ])
  const { problems } = checkSharedDirectoryAnchors(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /目录「系统管理」/)
  assert.match(problems[0], /system\/role\/index/)
  assert.match(problems[0], /角色授权/)
})

test('共享目录每个页面都写了 parent：不报', () => {
  const root = fixture()
  sharedDirPackage(root, 'sys-a', '@zjarlin/sys-a', [
    ['system/user/index.vue', "parent: '/system', parentName: '系统管理', name: '用户管理'"]
  ])
  sharedDirPackage(root, 'sys-b', '@zjarlin/sys-b', [
    ['system/role/index.vue', "parent: '/system', parentName: '系统管理', name: '角色管理'"]
  ])
  assert.deepEqual(checkSharedDirectoryAnchors(root).problems, [])
})

test('单包独占的目录不强制 parent（包不在，页面也不在，URL 不会漂）', () => {
  const root = fixture()
  sharedDirPackage(root, 'demo', '@zjarlin/demo', [
    ['demo/screen/index.vue', "parentName: '示例', name: '示例屏幕'"],
    ['demo/other/index.vue', "parentName: '示例', name: '另一个示例'"]
  ])
  assert.deepEqual(checkSharedDirectoryAnchors(root).problems, [])
})

test('共享目录写了两个不同的 parent：报冲突', () => {
  const root = fixture()
  sharedDirPackage(root, 'sys-a', '@zjarlin/sys-a', [
    ['system/user/index.vue', "parent: '/system', parentName: '系统管理', name: '用户管理'"]
  ])
  sharedDirPackage(root, 'sys-b', '@zjarlin/sys-b', [
    ['system/role/index.vue', "parent: '/base', parentName: '系统管理', name: '角色管理'"]
  ])
  const { problems } = checkSharedDirectoryAnchors(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /多个不同的 parent/)
})

test('group 是 parentName 的同义旧名，同样参与判定', () => {
  const root = fixture()
  sharedDirPackage(root, 'sys-a', '@zjarlin/sys-a', [
    ['system/user/index.vue', "parent: '/system', parentName: '系统管理', name: '用户管理'"]
  ])
  sharedDirPackage(root, 'sys-b', '@zjarlin/sys-b', [
    ['system/role/index.vue', "group: '系统管理', name: '角色管理'"]
  ])
  const { problems } = checkSharedDirectoryAnchors(root)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /system\/role\/index/)
})

test('按钮上的 v-meta 没有 parentName，不会被算成目录页', () => {
  const root = fixture()
  sharedDirPackage(root, 'sys-a', '@zjarlin/sys-a', [
    ['system/user/index.vue', "parent: '/system', parentName: '系统管理', name: '用户管理'"]
  ])
  write(
    root,
    'studio/packages/biz/sys-a/src/views/system/user/index.vue',
    "import Btn from './Btn.vue'\n<template><div v-meta=\"{ parent: '/system', parentName: '系统管理', name: '用户管理' }\" /></template>"
  )
  sharedDirPackage(root, 'sys-b', '@zjarlin/sys-b', [
    ['system/role/index.vue', "parent: '/system', parentName: '系统管理', name: '角色管理'"]
  ])
  write(
    root,
    'studio/packages/biz/sys-b/src/views/system/role/buttons.vue',
    '<template><el-button v-meta="{ name: \'新增\', permission: \'system:role:create\' }">新增</el-button></template>'
  )
  assert.deepEqual(checkSharedDirectoryAnchors(root).problems, [])
})

test.after(() => cleanup())


