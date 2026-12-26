// 模板与脚手架的回归测试。
//
// 没有这层测试，模板会退化成「一份写得挺好看的字符串」：它照样能渲染、能写盘，
// 只是生成的包在 `tsc` 里报十几条 TS2307，而没人知道是哪一处写错了。所以这里
// 判的是**可机械判定**的四件事：
//
//   1. 四类半边都渲染得出来，且没有占位符残留；
//   2. 清单里的每一条依赖都能在渲染结果里找到对应的 `import`（「最小」= 不多写）；
//   3. 渲染结果里每个裸包名 import 都在清单里声明过（「最小」= 不少写）；
//   4. 内部包写 `workspace:*`、外部包写具名 `catalog:<组>` —— 这是 `boundaries.mjs`
//      的硬判据（写 `catalog:<组>` 给 `@zjarlin/*` 会被判红）。
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { KINDS, PLACEHOLDERS, REQUIRED, placeholdersIn, renderKind } from '../templates.mjs'
import { kebabOfName, pascalOf, plan } from '../index.mjs'

const OPTIONS = {
  name: '@zjarlin/demo-ui',
  pascal: 'Demo',
  kebab: 'demo',
  description: '演示包：最小功能模板的渲染结果。',
  title: '演示',
  route: '/demo/demo',
  slice: 'demo'
}

const render = (kind, overrides = {}) => renderKind(kind, { ...OPTIONS, ...overrides })

/** 从源码里收裸包名（相对路径与 `node:` / `bun:` 都不算）。 */
function bareImports(files) {
  const out = new Map() // name -> Set(相对路径)
  for (const [file, content] of Object.entries(files)) {
    if (!/\.(ts|tsx|vue|mjs)$/.test(file)) continue
    // 多行 import（`import {\n  A,\n} from 'x'`）也要认：模板里的 `ApiController` 那条
    // 就是折行写的，单行正则会把 `@zjarlin/platform-http` 当成「只声明没 import」。
    // `[^'"]*?` 只跨过单条语句的绑定列表，遇到引号就停，不会把下一条 import 吞进来。
    for (const match of content.matchAll(/(?:^|\n)[ \t]*import[^'"]*?from\s+['"]([^'"]+)['"]/g)) {
      const spec = match[1]
      if (spec.startsWith('.') || spec.startsWith('node:') || spec.startsWith('bun:')) continue
      const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]
      if (!out.has(name)) out.set(name, new Set())
      out.get(name).add(file)
    }
  }
  return out
}

/**
 * 工具链与类型依赖：不进源码 `import`，但必须声明。
 *
 * - `typescript` / `vue-tsc`：`scripts.typecheck` 的执行者；
 * - `@types/bun`：`tsconfig` 的 `types: ["bun"]` 指的就是它（提供 `node:` 与 `Bun` 全局），
 *   源码里看不到 `import '@types/bun'`；
 * - `vue` / `element-plus`（仅 `devDependencies`）：peer 只声明「宿主提供」，但包内
 *   `vue-tsc` 必须能真的解析到它们才能检查 SFC。
 */
const TOOLCHAIN = new Set(['typescript', 'vue-tsc', '@types/bun', 'vue', 'element-plus'])

test('四类半边都渲染得出来，且没有占位符残留', () => {
  for (const kind of KINDS) {
    const files = render(kind)
    assert.ok(Object.keys(files).length >= 5, `${kind}: 文件太少`)
    assert.deepEqual(placeholdersIn(files), [], `${kind}: 有占位符残留`)
    for (const token of [...PLACEHOLDERS, '__PASCAL__', '__KEBAB__', '__MODEL__']) {
      for (const [file, content] of Object.entries(files)) {
        assert.ok(!file.includes(token) && !content.includes(token), `${kind}: ${file} 残留 ${token}`)
      }
    }
  }
})

test('清单只声明渲染结果真的 import 的包（不多写）', () => {
  for (const kind of KINDS) {
    const files = render(kind)
    const manifest = JSON.parse(files['package.json'])
    const declared = new Set([
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.peerDependencies ?? {}),
      ...Object.keys(manifest.devDependencies ?? {})
    ])
    const imported = new Set(bareImports(files).keys())
    for (const name of declared) {
      if (TOOLCHAIN.has(name)) continue
      // `element-plus` 是**指令**用法（`v-loading`），不产生 import；`vue` 的 `ref` 会。
      // 这类「宿主全局注册的组件 / 指令」只能靠人读，所以留一条显式白名单并写明理由。
      if (kind !== 'shared' && (name === 'element-plus' || name === '@zjarlin/ui-kit')) continue
      assert.ok(imported.has(name), `${kind}: 声明了 ${name} 但源码没 import 它（不是「最小」）`)
    }
  }
})

test('渲染结果里每个裸 import 都在清单里声明过（不少写）', () => {
  for (const kind of KINDS) {
    const files = render(kind)
    const manifest = JSON.parse(files['package.json'])
    const declared = new Set([
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.peerDependencies ?? {}),
      ...Object.keys(manifest.devDependencies ?? {})
    ])
    for (const [name, where] of bareImports(files)) {
      assert.ok(declared.has(name), `${kind}: ${[...where].join(', ')} import 了 ${name}，但清单没声明`)
    }
  }
})

test('内包一律 workspace:*,外部包一律具名 catalog:<组>', () => {
  for (const kind of KINDS) {
    const manifest = JSON.parse(render(kind)['package.json'])
    for (const field of ['dependencies', 'peerDependencies', 'devDependencies', 'optionalDependencies']) {
      for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
        if (name.startsWith('@zjarlin/')) {
          // `boundaries.mjs` 只对 peer 断言这一条，但三条字段统一写法更不容易出错。
          assert.equal(spec, 'workspace:*', `${kind}.${field}["${name}"] 应为 workspace:*，实为 ${spec}`)
        } else {
          const expected = field === 'peerDependencies' ? 'catalog:peer' : name === 'vue' || name === 'element-plus' ? 'catalog:frontend' : 'catalog:tooling'
          assert.equal(spec, expected, `${kind}.${field}["${name}"] 应为 ${expected}，实为 ${spec}`)
        }
      }
    }
  }
})

test('peer 与 peerDependenciesMeta 同序同名（少一条就等于「必须由宿主装」）', () => {
  for (const kind of KINDS) {
    const manifest = JSON.parse(render(kind)['package.json'])
    const peers = Object.keys(manifest.peerDependencies ?? {})
    const meta = Object.keys(manifest.peerDependenciesMeta ?? {})
    assert.deepEqual(meta.sort(), peers.sort(), `${kind}: peer 与 meta 不一致`)
    for (const name of peers) {
      assert.equal(manifest.peerDependenciesMeta[name].optional, true, `${kind}: ${name} 必须是 optional`)
    }
  }
})

test('ui-backend 产出两份 program，且边界不重叠', () => {
  const files = render('ui-backend')
  assert.ok(files['tsconfig.json'], '缺后端 program')
  assert.ok(files['tsconfig.ui.json'], '缺前端 program')
  const backend = JSON.parse(files['tsconfig.json'].replace(/^\s*\/\/.*$/gm, ''))
  const ui = JSON.parse(files['tsconfig.ui.json'].replace(/^\s*\/\/.*$/gm, ''))
  assert.deepEqual(backend.include, ['backend/**/*.ts', 'shared/index.ts', 'tests/**/*.ts'])
  assert.ok(backend.exclude.includes('shared/api.ts'), '后端 program 不该看见浏览器适配器')
  assert.ok(ui.exclude.includes('backend'), '前端 program 不该看见后端实现')
  assert.deepEqual(backend.compilerOptions.types, ['bun'])
  assert.deepEqual(ui.compilerOptions.types, ['bun', 'vite/client'])
  // `emitDecoratorMetadata` 必须**不出现**：Bun 按进程级 tsconfig 决定，包级开了也没用，
  // 而依赖它会得到「包内 tsc 通过、宿主启动时报 missing metadata」。
  assert.equal(backend.compilerOptions.emitDecoratorMetadata, undefined)
  assert.equal(ui.compilerOptions.emitDecoratorMetadata, undefined)
  assert.equal(backend.compilerOptions.experimentalDecorators, true)
})

test('backend 与 shared 的 program 面向服务端，shared 是零全局的纯契约', () => {
  const bak = JSON.parse(render('backend')['tsconfig.json'].replace(/^\s*\/\/.*$/gm, ''))
  assert.deepEqual(bak.compilerOptions.types, ['bun'])
  const sh = JSON.parse(render('shared')['tsconfig.json'].replace(/^\s*\/\/.*$/gm, ''))
  assert.deepEqual(sh.compilerOptions.types, [], 'shared 半边不许拿到 Bun 全局，否则绑死在服务端')
  assert.equal(sh.compilerOptions.experimentalDecorators, undefined)
})

test('页面包不生成 pages.ts：页面由目录约定发现', () => {
  for (const kind of ['ui', 'ui-backend']) {
    const files = render(kind)
    const exports = JSON.parse(files['package.json']).exports
    assert.equal(exports['.'], './frontend/index.ts')
    assert.equal(exports['./pages'], undefined, '约定发现：不再要求手写 pages.ts')
    assert.equal(exports['./frontend/*'], './frontend/*')
    assert.equal(files['pages.ts'], undefined, '生成物里不该再有 pages.ts')
    assert.ok(files['frontend/index.ts'] !== undefined, 'frontend/index.ts 是可 import 的稳定出口')
    // 页面文件仍然按切片落在 frontend/views（这才是唯一的页面契约）。
    assert.ok(Object.keys(files).some((file) => file.startsWith('frontend/views/')), '页面塔按目录约定生成')
  }
  const backendExports = JSON.parse(render('backend')['package.json']).exports
  assert.equal(backendExports['.'], './backend/index.ts')
  const sharedExports = JSON.parse(render('shared')['package.json']).exports
  assert.equal(sharedExports['.'], './shared/index.ts')
})

test('渲染参数缺失即抛错，而不是留下半个包', () => {
  for (const key of REQUIRED) {
    const options = { ...OPTIONS }
    delete options[key]
    assert.throws(() => renderKind('ui', options), new RegExp(key), `缺 ${key} 时没抛错`)
  }
  assert.throws(() => renderKind('nope', OPTIONS), /未知 kind/)
})

test('kebabOfName / pascalOf / plan 的判据', () => {
  assert.equal(kebabOfName('@zjarlin/system-post-ui'), 'system-post')
  assert.equal(kebabOfName('@zjarlin/demo'), 'demo')
  assert.equal(pascalOf('system-post'), 'SystemPost')
  assert.equal(pascalOf('demo'), 'Demo')
  assert.deepEqual(plan({ ...OPTIONS, dir: '/tmp/x/demo-ui', kind: 'ui' }), [])
  assert.match(plan({ ...OPTIONS, dir: '', kind: 'ui' }).join('\n'), /--dir/)
  assert.match(plan({ ...OPTIONS, dir: '/tmp/x/demo-ui', kind: 'ui', name: 'no-scope' }).join('\n'), /scope/)
  assert.match(plan({ ...OPTIONS, dir: '/tmp/x/demo-ui', kind: 'ui', route: 'demo/demo' }).join('\n'), /`\/` 开头/)
  assert.match(plan({ ...OPTIONS, dir: '/tmp/x/demo-ui', kind: 'ui', slice: 'Demo' }).join('\n'), /kebab/)
  assert.match(plan({ ...OPTIONS, dir: '/tmp/x/other', kind: 'ui' }).join('\n'), /必须与包名 `@zjarlin\/demo-ui` 一致/)
})
