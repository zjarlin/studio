// 死代码门禁的回归测试。
//
// 判据必须能被证明「抓得住」，也必须能被证明「不误报」：
//   * 抓得住 —— 只有测试引用的文件要被报成死代码（这正是当初 `sampling-period.ts` 的形状：
//     实现只服务它自己的测试，改坏它没有任何生产症状）；
//   * 不误报 —— `import.meta.glob`、`exports` 契约、结构性入口、路径字面量引用都不是
//     `import` 语句，少认一种就会把活文件判死，于是下一个人开始给门禁加例外。
//
// 夹具目录形如宿主检出（`studio/packages/common/<pkg>/…`）：`collectPackageDirs` 只把
// 「桶 / 域 → 包」这一层当包，平铺在 `studio/packages/<x>` 的目录不会被收进包索引。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import {
  ENTRY_EXPORTS,
  ENTRY_PATTERNS,
  checkDeadCode,
  formatProblems,
  globToRegExp,
  isTestFile
} from '../index.mjs'

const roots = []
/**
 * 宿主检出形状的夹具：`studio/packages` + `ui/` + `backend-ts/`。
 *
 * 后两个不是摆设 —— 门禁在单独检出 studio 时会**拒绝运行**（消费者的证据全在宿主侧，
 * 缺了它只能产出一堆假死代码），所以夹具必须先把宿主形状立起来。
 */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'dead-code-'))
  roots.push(root)
  mkdirSync(join(root, 'studio/packages'), { recursive: true })
  write(root, 'ui/package.json', JSON.stringify({ name: 'fixture-ui', private: true }))
  write(root, 'backend-ts/package.json', JSON.stringify({ name: 'fixture-backend', private: true }))
  return root
}
const write = (root, rel, content) => {
  const file = join(root, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
  return file
}
const pkg = (root, rel, manifest) => write(root, `${rel}/package.json`, JSON.stringify(manifest))
process.on('exit', () => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

/** 结果里的死文件（仓库根相对），便于断言集合而不是顺序。 */
const deadFiles = (result) => result.dead.map((item) => item.file).sort()
const unreachable = (result, file) => result.dead.find((item) => item.file === file)

test('抓得住：静态 import 链上的都活着，链外的报死', () => {
  const root = fixture()
  write(root, 'backend-ts/src/main.ts', "import '../../studio/packages/common/appkit/frontend/a.ts'\n")
  write(root, 'studio/packages/common/appkit/frontend/a.ts', "import './b.ts'\nexport const a = 1\n")
  write(root, 'studio/packages/common/appkit/frontend/b.ts', 'export const b = 1\n')
  write(root, 'studio/packages/common/appkit/frontend/orphan.ts', 'export const orphan = 1\n')

  const result = checkDeadCode(root)
  assert.equal(result.nodes, 4)
  assert.deepEqual(deadFiles(result), ['studio/packages/common/appkit/frontend/orphan.ts'])
  assert.deepEqual(result.unresolved, [])
  // `backend-ts/src/main.ts` 由 package.json 脚本按路径启动，天然没有 import 语句。
  assert.ok(result.entrySeeds.some((seed) => seed.file === 'backend-ts/src/main.ts'))
})

test('抓得住：只有测试引用的文件算死代码，并带上引用点', () => {
  const root = fixture()
  write(
    root,
    'backend-ts/src/main.ts',
    "import '../../studio/packages/common/appkit/frontend/live.ts'\n"
  )
  write(root, 'studio/packages/common/appkit/frontend/live.ts', 'export const live = 1\n')
  write(root, 'studio/packages/common/appkit/frontend/only-test.ts', 'export const onlyTest = 1\n')
  write(
    root,
    'studio/packages/common/appkit/tests/only-test.test.ts',
    "import { onlyTest } from '../frontend/only-test.ts'\nimport { live } from '../frontend/live.ts'\nvoid onlyTest\nvoid live\n"
  )

  const result = checkDeadCode(root)
  const dead = unreachable(result, 'studio/packages/common/appkit/frontend/only-test.ts')
  assert.ok(dead, '只有测试引用的实现必须报死')
  assert.equal(dead.testRefs.length, 1)
  assert.equal(dead.testRefs[0].from, 'studio/packages/common/appkit/tests/only-test.test.ts')
  // 生产也有引用的文件不受测试牵连。
  assert.equal(unreachable(result, 'studio/packages/common/appkit/frontend/live.ts'), undefined)
  // 测试文件自己不是节点，也不会被当成死代码报出来。
  assert.ok(!deadFiles(result).some((file) => file.includes('tests/')))
})

test('抓得住：同一处引用只记一笔（说明符同时也是字符串字面量）', () => {
  const root = fixture()
  write(root, 'backend-ts/src/main.ts', 'export const boot = 1\n')
  write(root, 'studio/packages/common/appkit/frontend/only-test.ts', 'export const onlyTest = 1\n')
  // `import '…/only-test.ts'` 里的说明符本身就是 StringLiteral：按 import 记一次、
  // 按「路径字面量引用」又记一次，很自然会出现两条一模一样的 `←` 行。
  write(root, 'studio/packages/common/appkit/tests/only.test.ts', "import '../frontend/only-test.ts'\n")

  const dead = unreachable(checkDeadCode(root), 'studio/packages/common/appkit/frontend/only-test.ts')
  assert.ok(dead)
  assert.equal(dead.testRefs.length, 1, `同一处引用只该记一笔，实际 ${JSON.stringify(dead.testRefs)}`)
})

test('不误报：先扫到的测试引用不会被后扫的文件清掉', () => {
  const root = fixture()
  // 文件名字母序把 `a-…` 排在前面：它的 testRefs 先被记录，`z-main` 之后才扫到。
  write(root, 'studio/packages/common/appkit/frontend/only-test.ts', 'export const onlyTest = 1\n')
  write(root, 'studio/packages/common/appkit/tests/a-first.test.ts', "import '../frontend/only-test.ts'\n")
  write(root, 'backend-ts/src/main.ts', 'export const boot = 1\n')

  const dead = unreachable(checkDeadCode(root), 'studio/packages/common/appkit/frontend/only-test.ts')
  assert.ok(dead)
  assert.equal(dead.testRefs.length, 1, '引用点被别的文件清空了')
  assert.equal(dead.testRefs[0].from, 'studio/packages/common/appkit/tests/a-first.test.ts')
})

test('抓得住：测试文件同样按 `tests/` 目录与 `.spec.` 后缀识别', () => {
  assert.equal(isTestFile('a/b/tests/x.ts'), true)
  assert.equal(isTestFile('a/b/test/x.ts'), true)
  assert.equal(isTestFile('a/b/__tests__/x.ts'), true)
  assert.equal(isTestFile('a/b/x.spec.ts'), true)
  assert.equal(isTestFile('a/b/x.test.mjs'), true)
  // 名字里带 test 但不是测试目录的不算。
  assert.equal(isTestFile('a/b/contest.ts'), false)
  assert.equal(isTestFile('a/b/latest.ts'), false)
})

test('不误报：动态 import / require / new URL 都是真实装载', () => {
  const root = fixture()
  write(
    root,
    'backend-ts/src/main.ts',
    [
      "import '../../studio/packages/common/appkit/frontend/lazy.ts'",
      "import '../../studio/packages/common/appkit/frontend/cjs.ts'",
      "import '../../studio/packages/common/appkit/frontend/worker-owner.ts'",
      ''
    ].join('\n')
  )
  write(root, 'studio/packages/common/appkit/frontend/lazy.ts', "export const load = () => import('./async.ts')\n")
  write(root, 'studio/packages/common/appkit/frontend/async.ts', 'export const asyncValue = 1\n')
  write(root, 'studio/packages/common/appkit/frontend/cjs.ts', "const impl = require('./required.js')\nvoid impl\n")
  write(root, 'studio/packages/common/appkit/frontend/required.ts', 'export const required = 1\n')
  write(
    root,
    'studio/packages/common/appkit/frontend/worker-owner.ts',
    "export const workerUrl = new URL('./job.worker.mjs', import.meta.url)\n"
  )
  write(root, 'studio/packages/common/appkit/frontend/job.worker.mjs', 'self.onmessage = () => {}\n')

  const result = checkDeadCode(root)
  assert.deepEqual(deadFiles(result), [])
  assert.deepEqual(result.unresolved, [])
})

test('抓得住：`.js` 与 `.mjs` 说明符在源码树里按同名源码解析', () => {
  const root = fixture()
  write(
    root,
    'backend-ts/src/main.ts',
    [
      "import '../../studio/packages/common/appkit/frontend/by-ts.js'",
      "import '../../studio/packages/common/appkit/frontend/by-mjs.mjs'",
      ''
    ].join('\n')
  )
  write(root, 'studio/packages/common/appkit/frontend/by-ts.ts', 'export const byTs = 1\n')
  write(root, 'studio/packages/common/appkit/frontend/by-mjs.mjs', 'export const byMjs = 1\n')

  const result = checkDeadCode(root)
  assert.deepEqual(deadFiles(result), [])
  assert.deepEqual(result.unresolved, [])
})

test('不误报：目录说明符按 `index.*` 收敛，Vite 的 `?raw` / `?worker&url` 后缀先剥掉', () => {
  const root = fixture()
  write(
    root,
    'backend-ts/src/main.ts',
    [
      "import '../../studio/packages/common/appkit/frontend/sub'",
      "import '../../studio/packages/common/appkit/frontend/asset.ts?worker&url'",
      "import '../../studio/packages/common/appkit/frontend/spec.json?raw'",
      ''
    ].join('\n')
  )
  write(root, 'studio/packages/common/appkit/frontend/sub/index.ts', 'export const sub = 1\n')
  write(root, 'studio/packages/common/appkit/frontend/asset.ts', 'export const asset = 1\n')
  write(root, 'studio/packages/common/appkit/frontend/spec.json', '{}\n')

  const result = checkDeadCode(root)
  assert.deepEqual(deadFiles(result), [])
  assert.deepEqual(result.unresolved, [])
})

test('不误报：`import.meta.glob` 把页面文件标成可达（含花括号写法）', () => {
  const root = fixture()
  write(
    root,
    'backend-ts/src/main.ts',
    "import '../../studio/packages/common/appkit/frontend/router.ts'\n"
  )
  write(
    root,
    'studio/packages/common/appkit/frontend/router.ts',
    [
      "export const pages = import.meta.glob('./views/**/*.{vue,tsx}')",
      "export const lazy = import.meta.glob(['./extra/*.vue'])",
      ''
    ].join('\n')
  )
  write(root, 'studio/packages/common/appkit/frontend/views/home/Home.vue', '<template><div/></template>\n')
  write(root, 'studio/packages/common/appkit/frontend/views/home/Home.tsx', 'export const Home = () => null\n')
  write(root, 'studio/packages/common/appkit/frontend/extra/Panel.vue', '<template><div/></template>\n')
  // 不匹配 glob 的同级文件仍要靠 import 边证明自己活着。
  write(root, 'studio/packages/common/appkit/frontend/views/stray.mjs', 'export const stray = 1\n')

  const result = checkDeadCode(root)
  assert.deepEqual(deadFiles(result), ['studio/packages/common/appkit/frontend/views/stray.mjs'])
})

test('不误报：`exports` 的字面目标与装载契约子路径都是入口', () => {
  const root = fixture()
  pkg(root, 'studio/packages/common/appkit', {
    name: '@fixture/demo',
    exports: {
      '.': './frontend/index.ts',
      './di': './frontend/di.ts',
      './controllers': './frontend/controllers.ts'
    }
  })
  write(root, 'studio/packages/common/appkit/frontend/index.ts', 'export const demo = 1\n')
  write(root, 'studio/packages/common/appkit/frontend/di.ts', 'export const providers = []\n')
  write(root, 'studio/packages/common/appkit/frontend/controllers.ts', 'export const CONTROLLERS = []\n')
  write(root, 'studio/packages/common/appkit/frontend/orphan.ts', 'export const orphan = 1\n')

  const result = checkDeadCode(root)
  assert.deepEqual(deadFiles(result), ['studio/packages/common/appkit/frontend/orphan.ts'])
  for (const file of ['index.ts', 'di.ts', 'controllers.ts']) {
    assert.ok(
      result.entrySeeds.some((seed) => seed.file === `studio/packages/common/appkit/frontend/${file}`),
      `${file} 应由 exports 契约保活`
    )
  }
  // 清单里登记过的契约键必须真的在 ENTRY_EXPORTS 里（少一条 = 端点静默 404 / 插件静默不装）。
  assert.ok(ENTRY_EXPORTS.has('./di'))
  assert.ok(ENTRY_EXPORTS.has('./controllers'))
})

test('不误报：`exports` 的通配目标把目录下的公开文件整片保活', () => {
  const root = fixture()
  pkg(root, 'studio/packages/common/appkit', {
    name: '@fixture/demo',
    exports: {
      '.': './frontend/index.ts',
      './backend/*': './backend/*.ts'
    }
  })
  write(root, 'studio/packages/common/appkit/frontend/index.ts', 'export const demo = 1\n')
  write(root, 'studio/packages/common/appkit/backend/local.ts', 'export const local = 1\n')
  write(root, 'studio/packages/common/appkit/backend/remote.ts', 'export const remote = 1\n')
  // 嵌套一层不在通配面里：`./backend/*` 只覆盖目录直属文件。
  write(root, 'studio/packages/common/appkit/backend/inner/hidden.ts', 'export const hidden = 1\n')

  const result = checkDeadCode(root)
  assert.deepEqual(deadFiles(result), ['studio/packages/common/appkit/backend/inner/hidden.ts'])
})

test('不误报：按包名与 `ui/tsconfig.json` 别名引用都能解析到源码', () => {
  const root = fixture()
  write(
    root,
    'backend-ts/src/main.ts',
    [
      "import '@fixture/demo'",
      "import '@fixture/demo/shared'",
      "import '@fx/aliased'",
      ''
    ].join('\n')
  )
  pkg(root, 'studio/packages/common/appkit', {
    name: '@fixture/demo',
    exports: {
      '.': './frontend/index.ts',
      './shared': './shared/index.ts'
    }
  })
  write(root, 'studio/packages/common/appkit/frontend/index.ts', 'export const demo = 1\n')
  write(root, 'studio/packages/common/appkit/shared/index.ts', 'export const shared = 1\n')
  write(root, 'studio/packages/common/fx/frontend/aliased.ts', 'export const aliased = 1\n')
  write(
    root,
    'ui/tsconfig.json',
    JSON.stringify({ compilerOptions: { paths: { '*': ['./node_modules/*'], '@fx/*': ['../studio/packages/common/fx/frontend/*'] } } })
  )

  const result = checkDeadCode(root)
  assert.deepEqual(deadFiles(result), [])
  assert.deepEqual(result.unresolved, [])
})

test('不误报：结构性入口（`pages.ts` / `main.ts`）与构建配置不是「没人 import」', () => {
  for (const [pattern] of ENTRY_PATTERNS) assert.ok(pattern instanceof RegExp)
  const root = fixture()
  write(root, 'studio/packages/common/appkit/frontend/pages.ts', 'export const pages = []\n')
  write(root, 'ui/src/main.ts', "import '../../studio/packages/common/appkit/frontend/pages.ts'\n")

  const result = checkDeadCode(root)
  assert.deepEqual(deadFiles(result), [])
  assert.ok(result.entrySeeds.some((seed) => seed.file === 'studio/packages/common/appkit/frontend/pages.ts'))
  assert.ok(result.entrySeeds.some((seed) => seed.file === 'ui/src/main.ts'))
})

test('不误报：非节点文件（宿主 `vite.config.ts` / 后端脚本）引用节点等于保活', () => {
  const root = fixture()
  write(root, 'studio/packages/common/appkit/frontend/only-from-config.ts', 'export const fromConfig = 1\n')
  write(
    root,
    'ui/vite.config.ts',
    // `ui/` 只比仓库根深一层：`../../` 会跑到根之外，这里必须是 `../`。
    "import '../studio/packages/common/appkit/frontend/only-from-config.ts'\n"
  )
  write(root, 'studio/packages/common/appkit/frontend/orphan.ts', 'export const orphan = 1\n')

  const result = checkDeadCode(root)
  assert.deepEqual(deadFiles(result), ['studio/packages/common/appkit/frontend/orphan.ts'])
})

test('不误报：按路径字面量引用（符号编译器读 `…/X.vue`）也算活', () => {
  const root = fixture()
  write(root, 'backend-ts/src/main.ts', 'export const boot = 1\n')
  write(
    root,
    'backend-ts/scripts/page-symbols.ts',
    "const SOURCES = ['studio/packages/common/appkit/frontend/Symbol.vue']\nvoid SOURCES\n"
  )
  write(root, 'studio/packages/common/appkit/frontend/Symbol.vue', '<template><div/></template>\n')
  write(root, 'studio/packages/common/appkit/frontend/orphan.vue', '<template><div/></template>\n')

  const result = checkDeadCode(root)
  assert.deepEqual(deadFiles(result), ['studio/packages/common/appkit/frontend/orphan.vue'])
})

test('不误报：`.vue` 的 `<script setup>` 里的 import 也算边', () => {
  const root = fixture()
  write(root, 'ui/src/main.ts', "import '../../studio/packages/common/appkit/frontend/Page.vue'\n")
  write(
    root,
    'studio/packages/common/appkit/frontend/Page.vue',
    [
      '<script setup lang="ts">',
      "import { helper } from './helper.ts'",
      'void helper',
      '</script>',
      '<template><div/></template>',
      ''
    ].join('\n')
  )
  write(root, 'studio/packages/common/appkit/frontend/helper.ts', 'export const helper = 1\n')
  write(root, 'studio/packages/common/appkit/frontend/orphan.ts', 'export const orphan = 1\n')

  const result = checkDeadCode(root)
  assert.deepEqual(deadFiles(result), ['studio/packages/common/appkit/frontend/orphan.ts'])
})

test('不误报：示例工程 / 独立 demo / 工具脚本目录不是包源码', () => {
  const root = fixture()
  write(root, 'backend-ts/src/main.ts', 'export const boot = 1\n')
  for (const dir of ['examples', 'standalone', 'demo', 'proof', 'scripts', 'docs', 'tools']) {
    write(root, `studio/packages/common/appkit/${dir}/tool.mjs`, 'export const tool = 1\n')
  }
  write(root, 'studio/packages/common/appkit/frontend/generated.generated.ts', 'export const generated = 1\n')
  write(root, 'studio/packages/common/appkit/frontend/types.d.ts', 'export type T = 1\n')
  write(root, 'studio/packages/common/appkit/frontend/class.ts', 'export class K {}\n')

  const result = checkDeadCode(root)
  // 只有真正的人写源码进节点集；其余一个都不该被报死（它们压根不属于这个门禁）。
  assert.equal(result.nodes, 2)
  assert.deepEqual(deadFiles(result), ['studio/packages/common/appkit/frontend/class.ts'])
})

test('不误报：干净检出缺 generated 产物不算解析失败，生成目录里的拼错仍然红', () => {
  const root = fixture()
  write(
    root,
    'backend-ts/src/main.ts',
    "import '../generated/migrations.bundle.ts'\nimport '../generated/migrations.bundel.ts'\n"
  )

  const result = checkDeadCode(root)
  // 生成物（*.bundle.ts / *.generated.ts）在干净检出里不存在是正常状态；
  // 文件名拼错则不是生成物，必须照常报 unresolved。
  assert.deepEqual(
    result.unresolved.map((item) => item.spec),
    ['../generated/migrations.bundel.ts']
  )
})

test('分析自身可信：仓内说明符解析不到时单列 unresolved（门禁一样红）', () => {
  const root = fixture()
  // scope 从包索引现取：正因为仓里有 `@fixture/*` 的包，`@fixture/nope` 才判定为「仓内
  // 说明符拼错 / 包被删」，而不是「第三方依赖」。没有这个包时门禁无从判断，静默是正确的。
  pkg(root, 'studio/packages/common/appkit', { name: '@fixture/demo', exports: { '.': './frontend/index.ts' } })
  write(root, 'studio/packages/common/appkit/frontend/index.ts', 'export const demo = 1\n')
  write(
    root,
    'backend-ts/src/main.ts',
    [
      "import './missing.ts'",
      "import '@fixture/nope'",
      "import '@fixture/demo/shared'",
      "import 'vue'",
      "import './main.ts'",
      ''
    ].join('\n')
  )
  write(root, 'backend-ts/src/extra.ts', 'export const extra = 1\n')

  const result = checkDeadCode(root)
  const specs = result.unresolved.map((item) => item.spec).sort()
  // 相对路径、本仓 scope 里的未知包、本仓包缺失的子路径都要报；第三方（vue）与自引用不报。
  assert.deepEqual(specs, ['./missing.ts', '@fixture/demo/shared', '@fixture/nope'])
  const text = formatProblems(result)
  assert.match(text, /解析不到/)
  // 解析不到不能吞掉死代码结论：extra.ts 仍然被报出来。
  assert.deepEqual(deadFiles(result), ['backend-ts/src/extra.ts'])
})

test('不误报：测试文件里的解析失败不报（测试会故意指向产物与沙箱路径）', () => {
  const root = fixture()
  write(root, 'backend-ts/src/main.ts', 'export const boot = 1\n')
  write(
    root,
    'studio/packages/common/appkit/tests/broken.test.mjs',
    "import '../../../node_modules/missing/lib/index.js'\n"
  )

  const result = checkDeadCode(root)
  assert.deepEqual(result.unresolved, [])
})

test('formatProblems：死代码文案写明「测试引用不算引用」并给出删法', () => {
  const root = fixture()
  write(root, 'backend-ts/src/main.ts', 'export const boot = 1\n')
  write(root, 'backend-ts/src/dead.ts', 'export const dead = 1\n')

  const text = formatProblems(checkDeadCode(root))
  assert.match(text, /零生产引用文件 1 个/)
  assert.match(text, /测试引用不算引用/)
  assert.match(text, /backend-ts\/src\/dead\.ts/)
  assert.match(text, /删掉它/)
  // 通过时必须是空串，CLI 靠这个判绿。
  const clean = fixture()
  write(clean, 'backend-ts/src/main.ts', 'export const boot = 1\n')
  assert.equal(formatProblems(checkDeadCode(clean)), '')
})

test('分析自身可信：扫描根为空时抛错，不静默绿灯', () => {
  const root = mkdtempSync(join(tmpdir(), 'dead-code-empty-'))
  roots.push(root)
  assert.throws(() => checkDeadCode(root, { allowNonHostCheckout: true }), /扫描根为空/)
})

test('分析自身可信：studio 单独检出（缺 ui/ 与 backend-ts/）直接拒跑，不给假死代码', () => {
  const root = mkdtempSync(join(tmpdir(), 'dead-code-standalone-'))
  roots.push(root)
  write(root, 'packages/common/appkit/frontend/index.ts', 'export const demo = 1\n')

  // 默认拒跑：这里的「零引用」全是缺消费者造成的假象，照报告删就是删真代码。
  assert.throws(() => checkDeadCode(root), /不是宿主检出/)
  // 报错必须给出可执行的下一步，而不是只说「不行」。
  assert.throws(() => checkDeadCode(root), /node studio\/scripts\/dead-code-check\/cli\.mjs/)
  // 逃生口只给「分析密度」这类已知不需要宿主证据的调用方。
  const result = checkDeadCode(root, { allowNonHostCheckout: true })
  assert.equal(result.nodes, 1)
})

test('globToRegExp：`**` 可匹配零层，`*` 不跨目录', () => {
  const deep = globToRegExp('/r/views/**/*.vue')
  assert.equal(deep.test('/r/views/A.vue'), true)
  assert.equal(deep.test('/r/views/a/b/A.vue'), true)
  assert.equal(deep.test('/r/views/a/b/A.ts'), false)
  const flat = globToRegExp('/r/views/*.vue')
  assert.equal(flat.test('/r/views/A.vue'), true)
  assert.equal(flat.test('/r/views/a/A.vue'), false)
})
