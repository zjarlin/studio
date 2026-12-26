// 命名门禁的回归测试：每条规则一个最小坏样本 + 一个合规样本。
// 没有这层测试，门禁会退化成「永远通过」——它的判据全是正则，最容易悄悄写错。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { checkNaming, kebabOf } from '../index.mjs'

const roots = []
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'naming-check-'))
  roots.push(root)
  return root
}
const write = (root, rel, content = '') => {
  const file = join(root, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}
const cleanup = () => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
}

test('kebabOf：Pascal 与连续大写都转 kebab', () => {
  assert.equal(kebabOf('DictTag'), 'dict-tag')
  assert.equal(kebabOf('NavigationMenu'), 'navigation-menu')
  assert.equal(kebabOf('Scada3d'), 'scada3d')
  assert.equal(kebabOf('AIOBanner'), 'aio-banner')
})

test('合规包与组件不报错', () => {
  const root = fixture()
  write(root, 'studio/packages/common/ui-kit/package.json', JSON.stringify({ name: '@zjarlin/ui-kit' }))
  write(root, 'studio/packages/common/ui-kit/frontend/components/dict-tag/DictTag.vue', "<script setup>defineOptions({ name: 'DictTag' })</script>")
  const { problems, packages, componentDirs, componentFiles } = checkNaming(root)
  cleanup()
  assert.deepEqual(problems, [])
  assert.equal(packages, 1)
  assert.equal(componentDirs, 1)
  assert.equal(componentFiles, 1)
})

test('包名用大驼峰 → 点名（`name` 与目录名各报一次）', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/iotAlert/package.json', JSON.stringify({ name: '@zjarlin/iotAlert-ui' }))
  const { problems } = checkNaming(root)
  cleanup()
  // 两处都要报：`name` 决定 import 说明符，目录名决定 `file:` 依赖与 `--filter`。
  assert.equal(problems.length, 2)
  assert.ok(problems.some((p) => /包名 `@zjarlin\/iotAlert-ui` 不是 kebab-case/.test(p)))
  assert.ok(problems.some((p) => /包所在目录 `iotAlert` 不是 kebab-case/.test(p)))
})

test('`name` 合规但包目录名大驼峰 → 单独点名', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/IotAlertUi/package.json', JSON.stringify({ name: '@zjarlin/iot-alert' }))
  const { problems } = checkNaming(root)
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /包所在目录 `IotAlertUi` 不是 kebab-case/)
})

test('包名与目录名都合规但不相等 → 点名', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/scada-2d/package.json', JSON.stringify({ name: '@zjarlin/scada-editor' }))
  const { problems } = checkNaming(root)
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /包名 `@zjarlin\/scada-editor` 与所在目录 `scada-2d` 不一致/)
})

test('已登记例外 `@zjarlin/plugin-sdk` 住在 `std-plugin-sdk/` 不报错', () => {
  const root = fixture()
  write(root, 'studio/packages/plugin-foundation/std-plugin-sdk/package.json', JSON.stringify({ name: '@zjarlin/plugin-sdk' }))
  const { problems } = checkNaming(root)
  cleanup()
  assert.deepEqual(problems, [])
})

test('包分组目录里的子包不被当成组件目录（`packages/common/components/canvas-kernel`）', () => {
  const root = fixture()
  write(
    root,
    'studio/packages/common/components/canvas-kernel/package.json',
    JSON.stringify({ name: '@zjarlin/canvas-kernel' })
  )
  const { problems, componentDirs } = checkNaming(root)
  cleanup()
  assert.deepEqual(problems, [])
  assert.equal(componentDirs, 0)
})

test('包名带下划线 / 大写 scope 都算不合格', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/a/package.json', JSON.stringify({ name: '@Zjarlin/iot_alert' }))
  const { problems } = checkNaming(root)
  cleanup()
  assert.equal(problems.length, 1)
})

test('组件目录用大驼峰 → 点名（这正是迁移前的 ui-kit 形态）', () => {
  const root = fixture()
  write(root, 'studio/packages/common/ui-kit/frontend/components/DictTag/DictTag.vue', "<script setup>defineOptions({ name: 'DictTag' })</script>")
  const { problems } = checkNaming(root)
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /组件目录 `DictTag` 不是 kebab-case/)
})

test('high-level 分组里的组件目录同样要求 kebab', () => {
  const root = fixture()
  write(
    root,
    'studio/packages/common/ui-kit/frontend/components/high-level/RouteFallback/RouteFallback.vue',
    "<script setup>defineOptions({ name: 'RouteFallback' })</script>"
  )
  const { problems } = checkNaming(root)
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /high-level\/RouteFallback/)
})

test('分组目录本身不当作组件目录（high-level 允许 kebab 且不必有同名 .vue）', () => {
  const root = fixture()
  write(root, 'studio/packages/common/ui-kit/frontend/components/high-level/README.md', '# high-level\n')
  const { problems, componentDirs } = checkNaming(root)
  cleanup()
  assert.deepEqual(problems, [])
  assert.equal(componentDirs, 0)
})

test('组件文件名用小写连字符 → 点名', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/PreviewWrapper.vue', '<template><div /></template>')
  write(root, 'studio/packages/biz/demo/preview-wrapper.vue', '<template><div /></template>')
  const { problems } = checkNaming(root)
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /组件文件名 `preview-wrapper\.vue` 不是 PascalCase/)
})

test('视图里的 index.vue 放行，index 之外的 kebab 文件名仍被点名', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/iot/views/iot/alert/index.vue', '<template><div /></template>')
  write(root, 'studio/packages/biz/iot/views/iot/alert/detail.vue', '<template><div /></template>')
  const { problems } = checkNaming(root)
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /detail\.vue/)
})

test('defineOptions 的 name 与文件名不一致 → 点名', () => {
  const root = fixture()
  write(
    root,
    'studio/packages/common/ui-kit/frontend/components/dict-tag/DictTag.vue',
    "<script setup>defineOptions({ name: 'TagList' })</script>"
  )
  const { problems } = checkNaming(root)
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /与文件名 `DictTag` 不一致/)
})

test('单组件目录的目录名必须是实现文件的 kebab', () => {
  const root = fixture()
  write(root, 'studio/packages/common/ui-kit/frontend/components/tag-list/DictTag.vue', '<template><div /></template>')
  const { problems } = checkNaming(root)
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /不是同一名字/)
})

test('多组件目录（命名空间）不要求与某个文件同名', () => {
  const root = fixture()
  write(root, 'studio/packages/system/system-agent/frontend/components/ai-agent-chat/AiAgentChatPanel.vue', '<template><div /></template>')
  write(root, 'studio/packages/system/system-agent/frontend/components/ai-agent-chat/AiAgentChatLauncher.vue', '<template><div /></template>')
  const { problems } = checkNaming(root)
  cleanup()
  assert.deepEqual(problems, [])
})

test('system-services 里的模块目录用大驼峰 → 点名（目录名会进 import 说明符）', () => {
  const root = fixture()
  write(root, 'studio/packages/common/ui-kit/frontend/system-services/system/sms/smsChannel/index.ts', 'export {}\n')
  const { problems, identifierDirs } = checkNaming(root)
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /目录名 `smsChannel` 含大写字母/)
  // `system`、`system/sms`、`system/sms/smsChannel` 三层都算目录名，一并计数。
  assert.equal(identifierDirs, 3)
})

test('system-services 的 kebab 模块目录合规（含多层领域分组）', () => {
  const root = fixture()
  write(root, 'studio/packages/common/ui-kit/frontend/system-services/system/sms/sms-channel/index.ts', 'export {}\n')
  const { problems } = checkNaming(root)
  cleanup()
  assert.deepEqual(problems, [])
})

test('组件目录只由第 2 条点名，第 5 条不重复报同一件事', () => {
  const root = fixture()
  write(root, 'studio/packages/common/ui-kit/frontend/components/DictTag/DictTag.vue', '<template><div /></template>')
  const { problems } = checkNaming(root)
  cleanup()
  // 报两遍不增加信息：kebab 比「不含大写」更严，第 5 条只留给 system-services 与 views。
  assert.equal(problems.length, 1)
  assert.match(problems[0], /组件目录 `DictTag` 不是 kebab-case/)
})

test('views 目录也按第 5 条查：大驼峰页面目录点名（它就是 system_menu.component 的值）', () => {
  const root = fixture()
  write(
    root,
    'studio/packages/system/system-logger/frontend/views/infra/apiAccessLog/index.vue',
    '<template><div /></template>'
  )
  const { problems } = checkNaming(root)
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /目录名 `apiAccessLog` 含大写字母/)
  assert.match(problems[0], /system_menu\.component/)
})

test('views 里的 kebab 页面目录合规（含多层领域分组）', () => {
  const root = fixture()
  write(
    root,
    'studio/packages/system/system-logger/frontend/views/infra/api-access-log/index.vue',
    '<template><div /></template>'
  )
  write(
    root,
    'studio/packages/system/system-logger/frontend/views/infra/api-access-log/ApiAccessLogDetail.vue',
    '<template><div /></template>'
  )
  write(
    root,
    'studio/packages/biz/iot/iot-device/frontend/views/iot/device-data/index.vue',
    '<template><div /></template>'
  )
  const { problems } = checkNaming(root)
  cleanup()
  assert.deepEqual(problems, [])
})

test('views 里 index.vue 之外的 kebab 文件名仍按第 3 条点名', () => {
  const root = fixture()
  write(
    root,
    'studio/packages/system/system-logger/frontend/views/infra/api-access-log/index.vue',
    '<template><div /></template>'
  )
  write(
    root,
    'studio/packages/system/system-logger/frontend/views/infra/api-access-log/api-access-log-detail.vue',
    '<template><div /></template>'
  )
  const { problems } = checkNaming(root)
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /api-access-log-detail\.vue/)
})

test('node_modules / dist 里的东西不参与检查', () => {
  const root = fixture()
  write(root, 'studio/packages/common/ui-kit/node_modules/x/package.json', JSON.stringify({ name: 'BadName' }))
  write(root, 'studio/packages/common/ui-kit/dist/Bad/thing.vue', '<template><div /></template>')
  const { problems } = checkNaming(root)
  cleanup()
  assert.deepEqual(problems, [])
})
