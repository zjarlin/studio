// 包级边界门禁的回归测试：四条规则各给最小夹具，坏法确认被抓到、合规夹具确认不误报。
//
// 为什么单独一个文件：`index.test.mjs` 覆盖的是「带 src/views 的页面包」那九条，
// 这里的四条对**没有页面**的能力包（kernel / host / widgets / fbd / cad / editor / agent / flow）
// 同样适用，夹具要能造出「没有 views 的包」，与页面包夹具的形状不同，混在一起读会乱。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { checkPackageBoundaries } from '../boundaries.mjs'

const roots = []
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'package-boundaries-'))
  roots.push(root)
  return root
}
const write = (root, rel, content) => {
  const file = join(root, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}

/** 一个合规的能力包：清单齐、只写 peer、导出目标都在。 */
function pkg(root, dir, name, { peer = {}, exports = {}, description = '示例能力包：只做一件事' } = {}) {
  write(
    root,
    `studio/packages/${dir}/package.json`,
    JSON.stringify({
      name,
      version: '0.1.0',
      private: true,
      type: 'module',
      description,
      exports: { '.': './src/index.mjs', './src/*': './src/*', ...exports },
      peerDependencies: peer
    })
  )
  write(root, `studio/packages/${dir}/src/index.mjs`, 'export const value = 1\n')
}

// 别名表：把两个夹具包的别名指到各自的 src/，长别名在前。
const ALIASES = [
  ['@foo-core/', 'studio/packages/biz/foo-core/src/']
]
function check(root, packages) {
  return checkPackageBoundaries(root, { packages, aliases: ALIASES })
}
const CORE = { dir: 'biz/foo-core', name: '@zjarlin/foo-core' }
const UI = { dir: 'biz/foo-ui', name: '@zjarlin/foo-ui' }

function goodPair(root) {
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core')
  pkg(root, 'biz/foo-ui', '@zjarlin/foo-ui', { peer: { '@zjarlin/foo-core': 'workspace:*' } })
  write(root, 'studio/packages/biz/foo-ui/src/use.mjs', "import { value } from '@foo-core/index.mjs'\nexport const v = value\n")
}

test('合规的两个能力包不报错', () => {
  const root = fixture()
  goodPair(root)
  const { problems, packages, edges } = check(root, [CORE, UI])
  assert.deepEqual(problems, [])
  assert.equal(packages, 2)
  assert.equal(edges, 1)
})

// —— 第一条：包清单契约 ——

test('清单缺 private / type：各报一条', () => {
  const root = fixture()
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core')
  const file = join(root, 'studio/packages/biz/foo-core/package.json')
  writeFileSync(file, JSON.stringify({ name: '@zjarlin/foo-core', version: '0.1.0', exports: { '.': './src/index.mjs', './src/*': './src/*' } }))
  const { problems } = check(root, [CORE])
  assert.ok(problems.some((p) => /"private": true/.test(p)), problems.join('\n'))
  assert.ok(problems.some((p) => /"type": "module"/.test(p)), problems.join('\n'))
})

test('exports 指向不存在的文件：报出键与旧目标（改名后忘了同步）', () => {
  const root = fixture()
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core', { exports: { './scene': './src/renamed-away.mjs' } })
  const { problems } = check(root, [CORE])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /exports\["\.\/scene"\]/)
  assert.match(problems[0], /renamed-away\.mjs/)
})

test('exports 缺 "." 或缺 "./src/*"：各报一条', () => {
  const root = fixture()
  write(
    root,
    'studio/packages/biz/foo-core/package.json',
    JSON.stringify({ name: '@zjarlin/foo-core', version: '0.1.0', private: true, type: 'module', description: '示例', exports: { './scene': './src/index.mjs' } })
  )
  write(root, 'studio/packages/biz/foo-core/src/index.mjs', 'export const v = 1\n')
  const { problems } = check(root, [CORE])
  assert.ok(problems.some((p) => /缺少 `"\."` 入口/.test(p)), problems.join('\n'))
  assert.ok(problems.some((p) => /"\.\/src\/\*": "\.\/src\/\*"/.test(p)), problems.join('\n'))
})

test('写了 dependencies / devDependencies：只允许 peerDependencies', () => {
  const root = fixture()
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core', { peer: { vue: '^3.5.0' } })
  const file = join(root, 'studio/packages/biz/foo-core/package.json')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  manifest.dependencies = { vue: '^3.5.0' }
  writeFileSync(file, JSON.stringify(manifest))
  const { problems } = check(root, [CORE])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /只允许 `peerDependencies`/)
  assert.match(problems[0], /dependencies/)
})

test('仓库内依赖写具体版本而不是 workspace:*：报错', () => {
  const root = fixture()
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core')
  pkg(root, 'biz/foo-ui', '@zjarlin/foo-ui', { peer: { '@zjarlin/foo-core': '^0.1.0' } })
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /workspace:\*/)
})

// —— 第二条：跨包相对路径 ——

test('跨包相对路径：报出目标包并指路别名', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'studio/packages/biz/foo-ui/src/bad.mjs', "import { value } from '../../foo-core/src/index.mjs'\nexport const v = value\n")
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /跨包相对路径 → biz\/foo-core/)
  assert.match(problems[0], /@foo-core\//)
  assert.match(problems[0], /bad\.mjs:1/)
})

test('包内相对路径不报（同一个包内部随便写）', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'studio/packages/biz/foo-core/src/inner.mjs', "import { value } from '../index.mjs'\nexport const v = value\n")
  assert.deepEqual(check(root, [CORE, UI]).problems, [])
})

test('测试文件的跨包相对路径放行，但只能落在对方源码目录内', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'studio/packages/biz/foo-ui/src/use.test.mjs', "import { value } from '../../foo-core/src/index.mjs'\n")
  assert.deepEqual(check(root, [CORE, UI]).problems, [])
  write(root, 'studio/packages/biz/foo-ui/src/leak.test.mjs', "import m from '../../foo-core/package.json'\n")
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /测试只能相对引用对方源码目录（`frontend\/` 或 `src\/`）/)
})

test('跨仓库相对路径（落到 studio 之外）一律报错', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'backend/src/x.mjs', 'export default 1\n')
  // 目标在仓库根，`studio/packages/biz/foo-ui/src/` 之上有 5 层（foo-ui / biz / packages / studio / 根）。
  write(root, 'studio/packages/biz/foo-ui/src/outside.mjs', "import x from '../../../../../backend/src/x.mjs'\nexport const v = x\n")
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /跨仓库相对路径/)
})

test('与 JVM 共用源码也不能用跨目录转发模块', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'studio/lib/biz/demo/src/main/resources/demo-runtime/assets.mjs', 'export const assets = 1\n')
  write(root, 'studio/packages/biz/foo-core/src/runtime/assets.mjs', "export * from '../../../../../lib/biz/demo/src/main/resources/demo-runtime/assets.mjs'\n")
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /跨仓库相对路径/)
})

test('转发到宿主后端源码同样不能跨目录', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'backend/src/shared.mjs', 'export const shared = 1\n')
  write(root, 'studio/packages/biz/foo-core/src/runtime/assets.mjs', "export * from '../../../../../../backend/src/shared.mjs'\n")
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /跨仓库相对路径/)
})

// —— 第三条：伸手进别人 src/* ——

test('包名 + 源码目录深路径：报「伸手进源码目录」，指路 exports', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'studio/packages/biz/foo-ui/src/deep.mjs', "import { value } from '@zjarlin/foo-core/src/index.mjs'\nexport const v = value\n")
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /伸手进了 biz\/foo-core 的源码目录（`frontend\/` 或 `src\/`）/)
  assert.match(problems[0], /exports/)
})

test('包名 + 具名导出入口：合规', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'studio/packages/biz/foo-core/src/scene.mjs', 'export const scene = 1\n')
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core', { exports: { './scene': './src/scene.mjs' } })
  write(root, 'studio/packages/biz/foo-ui/src/ok.mjs', "import { scene } from '@zjarlin/foo-core/scene'\nexport const v = scene\n")
  write(root, 'studio/packages/biz/foo-core/src/index.mjs', 'export const value = 1\n')
  assert.deepEqual(check(root, [CORE, UI]).problems, [])
})

test('包名 + 具名入口恰好落在源码目录名下：合规（exports 里显式声明就是公开 API）', () => {
  // `@zjarlin/cordis-ext/frontend/vue` 是最典型的反例：它的物理目录叫 `frontend/`，
  // 但清单里 `"./frontend/vue": "./frontend/vue.ts"` 是对方主动公开的具名入口。
  // 判据只能是 exports，不能是「路径里出现 frontend/ 就当伸手」。
  const root = fixture()
  goodPair(root)
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core', { exports: { './frontend/vue': './src/vue.ts' } })
  write(root, 'studio/packages/biz/foo-core/src/vue.ts', 'export const scene = 1\n')
  write(root, 'studio/packages/biz/foo-ui/src/ok.mjs', "import { scene } from '@zjarlin/foo-core/frontend/vue'\nexport const v = scene\n")
  assert.deepEqual(check(root, [CORE, UI]).problems, [])
})

test('包名 + 通配到源码目录：仍报「伸手进源码目录」（通配等于目录即边界）', () => {
  const root = fixture()
  goodPair(root)
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core', { exports: { './frontend/*': './src/*' } })
  write(root, 'studio/packages/biz/foo-core/src/vue.ts', 'export const scene = 1\n')
  write(root, 'studio/packages/biz/foo-ui/src/bad.mjs', "import { scene } from '@zjarlin/foo-core/frontend/vue'\nexport const v = scene\n")
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /伸手进了 biz\/foo-core 的源码目录/)
})

test('用了别人的能力却没写 peer：报出提供方与包名', () => {
  const root = fixture()
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core')
  pkg(root, 'biz/foo-ui', '@zjarlin/foo-ui')
  write(root, 'studio/packages/biz/foo-ui/src/undeclared.mjs', "import { value } from '@zjarlin/foo-core'\nexport const v = value\n")
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /依赖了 `@zjarlin\/foo-core`，但本包 peerDependencies 没声明/)
})

test('裸依赖没声明：报出包名', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'studio/packages/biz/foo-ui/src/lodash.mjs', "import debounce from 'lodash.debounce'\nexport default debounce\n")
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /使用了 `lodash\.debounce` 但本包 peerDependencies 没声明/)
})

test('node: 内置模块与测试文件里的裸依赖不参与判定', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'studio/packages/biz/foo-core/src/fs.mjs', "import { readFile } from 'node:fs/promises'\nexport default readFile\n")
  write(root, 'studio/packages/biz/foo-ui/src/x.test.mjs', "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('x', () => assert.ok(1))\n")
  assert.deepEqual(check(root, [CORE, UI]).problems, [])
})

// —— 第二条的补充：`.vue` 模板/样式引用与 `.css` 的 `@import` ——
//
// 这四条夹具守的是「构建期真的去读盘」的引用。历史缺陷：拆包后 `scada-widgets` 的
// `<style src="../../graphics/scada-theme.css">` 指向一个不存在的文件，`vue-tsc` 看不见、
// 静态 import 扫描也看不见，直到 182 上 `vite build` 报 ENOENT 才暴露。

test('<style src> 解析不到文件：报 ENOENT 风险，不说成"悬空 import"', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'studio/packages/biz/foo-ui/src/Widget.vue',
    '<template><div /></template>\n<style src="../../graphics/theme.css" />\n')
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /Widget\.vue:2 -> \.\.\/\.\.\/graphics\/theme\.css/)
  assert.match(problems[0], /模板\/样式引用解析不到文件/)
  assert.match(problems[0], /ENOENT/)
})

test('<style src> 指向别的包：与 JS import 同一条规则（跨包相对路径）', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'studio/packages/biz/foo-core/src/theme.css', ':root { --x: 1px }\n')
  write(root, 'studio/packages/biz/foo-ui/src/Widget.vue',
    '<template><div /></template>\n<style scoped src="../../foo-core/src/theme.css"></style>\n')
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /跨包相对路径 → biz\/foo-core/)
  assert.match(problems[0], /@foo-core\//)
})

test('<style src> 走别名：不报，并计入包级依赖边', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'studio/packages/biz/foo-core/src/theme.css', ':root { --x: 1px }\n')
  write(root, 'studio/packages/biz/foo-ui/src/Widget.vue',
    '<template><div /></template>\n<style src="@foo-core/theme.css" />\n')
  const { problems, edges } = check(root, [CORE, UI])
  assert.deepEqual(problems, [])
  // `edges` 是**去重后的包对**数：JS import 与样式引用指向同一对包，只算一条边，
  // 但两次引用都要被解析到（否则悬空文件会被悄悄放过）。
  assert.equal(edges, 1)
})

test('.css 的 @import 解析不到文件：报一条', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'studio/packages/biz/foo-ui/src/theme.css', "@import './tokens.css';\n:root { --x: 1px }\n")
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /theme\.css:1 -> \.\/tokens\.css/)
  assert.match(problems[0], /模板\/样式引用解析不到文件/)
})

test('裸包名的样式入口不误报：声明了 peer 就放行', () => {
  const root = fixture()
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core')
  pkg(root, 'biz/foo-ui', '@zjarlin/foo-ui', { peer: { '@zjarlin/foo-core': 'workspace:*', '@wangeditor/editor': '^5.1.23' } })
  write(root, 'studio/packages/biz/foo-ui/src/Widget.vue',
    '<template><div /></template>\n<style src="@wangeditor/editor/dist/css/style.css"></style>\n')
  const { problems } = check(root, [CORE, UI])
  assert.deepEqual(problems, [])
})

test('裸包名的样式入口没声明 peer：报出包名（与 JS import 同一判据）', () => {
  const root = fixture()
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core')
  pkg(root, 'biz/foo-ui', '@zjarlin/foo-ui', { peer: { '@zjarlin/foo-core': 'workspace:*' } })
  write(root, 'studio/packages/biz/foo-ui/src/Widget.vue',
    '<template><div /></template>\n<style src="@wangeditor/editor/dist/css/style.css"></style>\n')
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /使用了 `@wangeditor\/editor` 但本包 peerDependencies 没声明/)
})

test('<template src> 指向不存在的片段：同样报出来', () => {
  const root = fixture()
  goodPair(root)
  write(root, 'studio/packages/biz/foo-ui/src/Widget.vue',
    '<template src="./view.html"></template>\n<script setup lang="ts"></script>\n')
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /view\.html/)
  assert.match(problems[0], /模板\/样式引用解析不到文件/)
})

// —— 第四条：包级成环 ——

test('两包互相依赖：报出环上的包名', () => {
  const root = fixture()
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core', { peer: { '@zjarlin/foo-ui': 'workspace:*' } })
  pkg(root, 'biz/foo-ui', '@zjarlin/foo-ui', { peer: { '@zjarlin/foo-core': 'workspace:*' } })
  write(root, 'studio/packages/biz/foo-core/src/back.mjs', "import { v } from '@zjarlin/foo-ui'\nexport const b = v\n")
  write(root, 'studio/packages/biz/foo-ui/src/use.mjs', "import { value } from '@zjarlin/foo-core'\nexport const v = value\n")
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /包级成环/)
  assert.match(problems[0], /biz\/foo-core/)
  assert.match(problems[0], /biz\/foo-ui/)
  assert.match(problems[0], /scada-kernel/)
})

test('经平台包中转的间接环也要抓到', () => {
  const root = fixture()
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core', { peer: { '@zjarlin/kit': 'workspace:*' } })
  write(root, 'studio/packages/common/kit/package.json', JSON.stringify({
    name: '@zjarlin/kit', version: '0.1.0', private: true, type: 'module',
    exports: { '.': './src/index.ts' }
  }))
  write(root, 'studio/packages/common/kit/src/index.ts', "export * from '@zjarlin/foo-core'\n")
  write(root, 'studio/packages/biz/foo-core/src/use.mjs', "import { k } from '@zjarlin/kit'\nexport const v = k\n")
  const { problems } = check(root, [CORE])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /包级成环/)
  assert.match(problems[0], /common\/kit/)
})

test('单向链（core ← ui ← shell）不报', () => {
  const root = fixture()
  goodPair(root)
  pkg(root, 'biz/foo-shell', '@zjarlin/foo-shell', { peer: { '@zjarlin/foo-ui': 'workspace:*' } })
  write(root, 'studio/packages/biz/foo-shell/src/index.mjs', "import { v } from '@zjarlin/foo-ui'\nexport const s = v\n")
  const { problems } = check(root, [CORE, UI, { dir: 'biz/foo-shell', name: '@zjarlin/foo-shell' }])
  assert.deepEqual(problems, [])
})

// —— 第四条：成环判定必须无视注释里出现的 import ——
//
// 事故背景（2026-11-24）：`ui-kit → system-permission` 的上行边删掉之后，门禁仍然报
// `plugin-market ↔ ui-kit ↔ system-permission` 三包环。原因是扫描器用正则匹配
// `from '…'`，把 `cordis-host.d.ts` 里那句**解释性注释**
// （`// 以前这里 import type {} from '@zjarlin/system-permission/cordis-plugin'`）
// 当成了真边。文档不能因为提到包名就被判成依赖，所以扫描改成了 TS AST。

test('注释里的 import 不算包级边（不制造假环）', () => {
  const root = fixture()
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core', { peer: { '@zjarlin/foo-ui': 'workspace:*' } })
  pkg(root, 'biz/foo-ui', '@zjarlin/foo-ui', { peer: { '@zjarlin/foo-core': 'workspace:*' } })
  // ui 真的只用 core（单向）；反方向只出现在注释里 —— 这不是环。
  write(root, 'studio/packages/biz/foo-ui/src/use.mjs', "import { value } from '@zjarlin/foo-core'\nexport const v = value\n")
  write(
    root,
    'studio/packages/biz/foo-core/src/doc.d.ts',
    [
      "// 反例注释：以前这里 `import type {} from '@zjarlin/foo-ui'`，已经删了。",
      '// 下面这条也不是代码：',
      "// export * from '@zjarlin/foo-ui'",
      'export interface Doc { readonly note: string }',
      ''
    ].join('\n')
  )
  // 再加一条普通 JS 注释与块注释，覆盖两种注释形态。
  write(
    root,
    'studio/packages/biz/foo-core/src/index.mjs',
    "/* import { v } from '@zjarlin/foo-ui' */\nexport const value = 1\n"
  )
  const { problems } = check(root, [CORE, UI])
  assert.deepEqual(problems, [])
})

test('真的上行 import 仍然判成环（AST 没把门禁改松）', () => {
  const root = fixture()
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core', { peer: { '@zjarlin/foo-ui': 'workspace:*' } })
  pkg(root, 'biz/foo-ui', '@zjarlin/foo-ui', { peer: { '@zjarlin/foo-core': 'workspace:*' } })
  write(root, 'studio/packages/biz/foo-ui/src/use.mjs', "import { value } from '@zjarlin/foo-core'\nexport const v = value\n")
  // `import type` 也算边：打包期会被擦除，但「这个包引用了谁」是源码事实，
  // 环的代价（不能单独安装/测试）与是否擦除无关。
  write(root, 'studio/packages/biz/foo-core/src/back.ts', "import type { U } from '@zjarlin/foo-ui'\nexport type B = U\n")
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /包级成环/)
})

test('动态 import() 与 typeof import() 同样计入包级边', () => {
  const root = fixture()
  pkg(root, 'biz/foo-core', '@zjarlin/foo-core', { peer: { '@zjarlin/foo-ui': 'workspace:*' } })
  pkg(root, 'biz/foo-ui', '@zjarlin/foo-ui', { peer: { '@zjarlin/foo-core': 'workspace:*' } })
  write(root, 'studio/packages/biz/foo-ui/src/use.mjs', "export const load = () => import('@zjarlin/foo-core')\n")
  write(
    root,
    'studio/packages/biz/foo-core/src/types.ts',
    "export type V = typeof import('@zjarlin/foo-ui')\n"
  )
  const { problems } = check(root, [CORE, UI])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /包级成环/)
})

test('清单不是合法 JSON：报一条而不抛错', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/foo-core/package.json', '{ "name": ')
  const { problems } = check(root, [CORE])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /缺少 package\.json，或不是合法 JSON/)
})

test.after(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})
