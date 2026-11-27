// 第十一条门禁的回归测试：坏法确认被抓到，合规写法与三类「形状相似但不是它」的写法确认不误报。
//
// 这三条误报都真实发生过（2026-11-17 写这条门禁时）：
//   1. `--import ./scripts/scada/register-dependencies.mjs` 的值也是 `.mjs`，被当成入口；
//   2. 别名表的说明注释里写着 `import ... from '<某个浅别名>'` 当例子；
//   3. 只引别名表做比对的脚本根本没加载 studio 源码，不该要求加载器。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { checkHostScripts, findStudioAliasUse } from '../host-scripts.mjs'

const roots = []
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'host-scripts-'))
  roots.push(root)
  return root
}
process.on('exit', () => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

function write(root, rel, content) {
  const file = join(root, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}

const ALIASES = [
  ['@canvas-kernel/', 'studio/packages/common/components/canvas-kernel/frontend/'],
  ['@scada-kernel/', 'studio/packages/biz/scada/scada-kernel/frontend/']
]
const LOADER = 'node --import ./scripts/scada/register-dependencies.mjs'

/** 最小宿主：`ui/package.json` + 加载器存根 + 一个「用了别名」的 studio 模块。 */
function host(scripts) {
  const root = fixture()
  write(root, 'ui/package.json', JSON.stringify({ scripts }))
  write(root, 'ui/scripts/scada/register-dependencies.mjs', 'export {}\n')
  write(root, 'ui/scripts/scada/resolve-dependencies.mjs', 'export {}\n')
  write(root, 'studio/packages/biz/foo/src/scene.mjs', "import { x } from '@canvas-kernel/core/y.mjs'\nexport const v = x\n")
  write(root, 'studio/packages/common/components/canvas-kernel/frontend/core/y.mjs', 'export const x = 1\n')
  return root
}

test('裸 node 加载 studio 源码 → 报缺加载器', () => {
  const root = host({ 'test:x': 'node scripts/verify-x.mjs' })
  write(root, 'ui/scripts/verify-x.mjs', "import '../../studio/packages/biz/foo/src/scene.mjs'\n")
  const { problems, guarded } = checkHostScripts(root, { aliases: ALIASES })
  assert.equal(guarded, 1)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /test:x/)
  assert.match(problems[0], /register-dependencies\.mjs/)
})

test('带 --import 加载器 → 不报错（加载器自己的 .mjs 不算入口）', () => {
  const root = host({ 'test:x': `${LOADER} scripts/verify-x.mjs` })
  write(root, 'ui/scripts/verify-x.mjs', "import '../../studio/packages/biz/foo/src/scene.mjs'\n")
  const { problems, guarded } = checkHostScripts(root, { aliases: ALIASES })
  assert.equal(guarded, 1)
  assert.deepEqual(problems, [])
})

test('别名在传递闭包里（入口只引中间文件）也要求加载器', () => {
  const root = host({ 'test:x': 'node scripts/verify-x.mjs' })
  write(root, 'ui/scripts/verify-x.mjs', "import './helpers/deep.mjs'\n")
  write(root, 'ui/scripts/helpers/deep.mjs', "export * from './deeper.mjs'\n")
  // 深度是三层：`ui/scripts/helpers/` → 仓库根，写成 `../../` 会落到 `ui/studio/`（解析不到就静默断链）。
  write(root, 'ui/scripts/helpers/deeper.mjs', "import '../../../studio/packages/biz/foo/src/scene.mjs'\n")
  const { problems } = checkHostScripts(root, { aliases: ALIASES })
  assert.equal(problems.length, 1)
})

test('不碰 studio 源码的脚本不要求加载器', () => {
  const root = host({ 'verify:docs': 'node docs/tools/check-docs.mjs' })
  write(root, 'docs/tools/check-docs.mjs', "import { readFileSync } from 'node:fs'\n")
  const { problems, guarded } = checkHostScripts(root, { aliases: ALIASES })
  assert.equal(guarded, 0)
  assert.deepEqual(problems, [])
})

test('注释里的别名示例不算真实引用', () => {
  const root = host({ 'test:x': 'node scripts/verify-x.mjs' })
  // 两条注释都用**当前别名表里真实存在**的前缀：行注释守 `//` 分支、块注释守 `/* */` 分支。
  // 示例若改用已退役的别名（`@page-agent` 已并入 `system-agent`），这条断言会退化成恒真 ——
  // 解析不出别名本来就不会算命中，剥离逻辑坏了也照样绿。
  write(
    root,
    'ui/scripts/verify-x.mjs',
    "// 例子：import { build } from '@scada-kernel/graphics/scene.mjs'\n/* import x from '@canvas-kernel/core/y.mjs' */\nexport const ok = 1\n"
  )
  const { problems, guarded } = checkHostScripts(root, { aliases: ALIASES })
  assert.equal(guarded, 0)
  assert.deepEqual(problems, [])
})

test('字符串里的 // 不被当成注释起点', () => {
  const root = host({ 'test:x': 'node scripts/verify-x.mjs' })
  // 若把 `https://` 误判成注释，后面的 import 会被吞掉，这条就查不出依赖。
  write(
    root,
    'ui/scripts/verify-x.mjs',
    "const url = 'https://example.com/a'\nimport '../../studio/packages/biz/foo/src/scene.mjs'\nexport default url\n"
  )
  const { problems } = checkHostScripts(root, { aliases: ALIASES })
  assert.equal(problems.length, 1)
})

test('入口文件不存在 → 单独报，不当成缺加载器', () => {
  const root = host({ 'test:x': 'node scripts/verify-missing.mjs' })
  const { problems } = checkHostScripts(root, { aliases: ALIASES })
  assert.equal(problems.length, 1)
  assert.match(problems[0], /文件不存在/)
})

test('相对 import 断链会在 diagnostics 里留证，不会被当成「没有依赖」', () => {
  const root = host({ 'test:x': 'node scripts/verify-x.mjs' })
  // 升错一层（`ui/scripts/` 上溯两级才到仓库根，这里写一级）——闭包断在中间文件之外。
  write(root, 'ui/scripts/verify-x.mjs', "import './helpers/deep.mjs'\n")
  write(root, 'ui/scripts/helpers/deep.mjs', "import '../nope/missing.mjs'\n")
  const { problems, guarded, unresolved } = checkHostScripts(root, { aliases: ALIASES })
  assert.equal(guarded, 0)
  assert.deepEqual(problems, [])
  assert.equal(unresolved.length, 1)
  assert.match(unresolved[0], /test:x/)
  assert.match(unresolved[0], /nope\/missing\.mjs/)
  assert.match(unresolved[0], /helpers\/deep\.mjs/)
})

test('findStudioAliasUse 直接调用给出可定位的命中点', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/foo/src/scene.mjs', "import { x } from '@scada-kernel/y.mjs'\nexport const v = x\n")
  const hit = findStudioAliasUse(join(root, 'studio/packages/biz/foo/src/scene.mjs'), ['@scada-kernel/'])
  assert.equal(hit?.spec, '@scada-kernel/y.mjs')
  assert.match(hit.file, /scene\.mjs$/)
})
