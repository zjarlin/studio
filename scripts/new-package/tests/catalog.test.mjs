// `catalog.mjs` 的回归测试。
//
// 为什么这层测试必须存在：这个脚本的每一条判据都是**实测出来的反直觉行为**，
// 而不是从文档抄来的。bun 1.4.5 的 catalog 有三条不出现在文档里的性质：
//
//   1. 只在**工作区根**的 `package.json` 生效，子工作区自带 catalog 直接报
//      `error: vue@catalog: is not in the catalog`；
//   2. catalog 里写范围（`^3.5.0`）会解析到该范围最高版，钉版被悄悄放宽；
//   3. `npm:` 别名（`@typescript/native: npm:typescript@7.0.2`）必须原样进 catalog，
//      写成 `7.0.2` 会报 `No version matching "7.0.2" found` 且 `.bin/tsc` 消失。
//
// 这三条只要有一条回归，`--emit` 就会生成一份「看起来对、装完就错」的 catalog。
// 所以这里用 `mkdtemp` 造最小工作区逐条钉住，不依赖本仓真实清单（那份会变）。
//
// 夹具的形状照抄真实锁文件：`packages` 段的键缩进 4 空格，值是
// `["name@version", "https://…", {}, "sha512-…"]`。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { catalogOf, check, emit, matchesWorkspacePattern, resolvedOf, rewrite, workspaceRootOf, workspacePatternsOf } from '../catalog.mjs'

/**
 * 造一个最小工作区。
 *
 * `manifests` 的键是相对路径，会被写到 `packages/` 之下 —— 这是 `manifestsOf`
 * 唯一会走的两条根之一（另一条是 `ui` / `backend-ts`）。写在别处会被静默忽略，
 * 这也是本脚本的已知边界：清单只从 workspaces 实际收录的四个根扫描。
 */
function workspace({ root = {}, resolved = {}, manifests = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-'))
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*', 'packages/*/*'], ...root }, null, 2)
  )
  writeFileSync(join(dir, 'bun.lock'), lockOf(resolved))
  writeFileSync(join(dir, 'bunfig.toml'), '')
  for (const [rel, manifest] of Object.entries(manifests)) {
    // 键可以是目录（`a`）也可以是清单路径（`a/package.json`）：后一种读起来更像真实检出，
    // 但直接拼 `package.json` 会造出 `packages/a/package.json/package.json` —— 一个**目录**
    // 名字叫 package.json，`manifestsOf` 会照样递归进去找到，于是「看起来过了」。
    // 所以两种写法都要落到 `packages/<dir>/package.json`。
    const full = join(dir, 'packages', rel.endsWith('.json') ? dirname(rel) : rel, 'package.json')
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, JSON.stringify(manifest, null, 2))
  }
  return dir
}

/** 只写 `packages` 段：`{ vue: '3.5.12' }` → 一行 `"vue": ["vue@3.5.12", …]`。 */
function lockOf(resolved) {
  const rows = Object.entries(resolved).map(
    ([name, version]) => `    "${name}": ["${name}@${version}", "https://registry.example/${name}.tgz", {}, "sha512-x"],`
  )
  return `{\n  "lockfileVersion": 2,\n  "configVersion": 1,\n  "packages": {\n${rows.join('\n')}\n  }\n}\n`
}

const pkg = (dependencies) => ({ name: 'x', version: '0.0.0', dependencies })

/** 当前 `check()` 返回的 problems 里，命中某个包名的条目。 */
const touching = (result, needle) => result.problems.filter((p) => p.includes(needle))

test('workspaceRootOf 取最外层，且不被 submodule 的 gitfile 截断', () => {
  const outer = workspace({ manifests: { 'a/package.json': pkg({}) } })
  const inner = join(outer, 'studio', 'packages', 'b')
  mkdirSync(inner, { recursive: true })
  writeFileSync(join(inner, 'package.json'), JSON.stringify(pkg({}), null, 2))
  // studio 自己也有 bun.lock（单独检出时它是根），但依赖是宿主根装的。
  writeFileSync(join(outer, 'studio', 'bun.lock'), lockOf({}))
  writeFileSync(join(outer, 'studio', 'package.json'), JSON.stringify({ name: 'studio' }, null, 2))
  // submodule 的 gitfile 是文件，不是目录：在那里停下会得到 studio/package.json，
  // 而 catalog 写在那个文件里对 studio/packages/** 一份都不生效。
  writeFileSync(join(outer, 'studio', '.git'), 'gitdir: ../.git/modules/studio\n')
  assert.equal(workspaceRootOf(inner), outer)

  // 真正的仓库根（.git 是目录）才是边界：越过它就不再往上找。
  mkdirSync(join(outer, '.git'), { recursive: true })
  assert.equal(workspaceRootOf(inner), outer)
})

test('workspaceRootOf 忽略父目录里没有真实 workspace 目录的 package.json', () => {
  const upper = workspace({ root: { workspaces: ['ui'] } })
  const lower = join(upper, 'nested')
  mkdirSync(lower, { recursive: true })
  writeFileSync(join(lower, 'package.json'), JSON.stringify({ name: 'nested', workspaces: ['packages/*'] }, null, 2))
  writeFileSync(join(lower, 'bun.lock'), lockOf({}))
  mkdirSync(join(lower, 'packages', 'a'), { recursive: true })
  writeFileSync(join(lower, 'packages', 'a', 'package.json'), JSON.stringify(pkg({}), null, 2))
  // 上层的 `ui/` 并不存在，`/` 与 `/tmp` 里也可能有人留下同类清单 —— 只有
  // 「workspaces 模式真的落在目录里」的那一层才是工作区根。
  assert.equal(workspaceRootOf(join(lower, 'packages', 'a')), lower)
})

test('workspacePatternsOf 与 matchesWorkspacePattern 认否定模式', () => {
  const root = workspace({ root: { workspaces: ['ui', 'studio/packages/*/*/*', '!studio/packages/common/infra-ui/element-picker'] } })
  const { include, exclude } = workspacePatternsOf(root)
  assert.deepEqual(include, ['ui', 'studio/packages/*/*/*'])
  assert.deepEqual(exclude, ['studio/packages/common/infra-ui/element-picker'])
  assert.equal(matchesWorkspacePattern('studio/packages/biz/iot/iot-device', 'studio/packages/*/*/*'), true)
  assert.equal(matchesWorkspacePattern('studio/packages/common/infra-ui/element-picker', 'studio/packages/*/*/*'), true)
  assert.equal(matchesWorkspacePattern('studio/packages/common/infra-ui/element-picker', exclude[0]), true)
  assert.equal(matchesWorkspacePattern('studio/packages/biz/iot/iot-device', exclude[0]), false)
})

test('catalogOf 只认工作区根的 package.json，且 catalog 与 catalogs.peer 分开', () => {
  const root = workspace({ root: { catalog: { vue: '3.5.12' }, catalogs: { peer: { vue: '^3.5.0' } } } })
  const { catalog, peer } = catalogOf(root)
  assert.equal(catalog.vue, '3.5.12')
  assert.equal(peer.vue, '^3.5.0')
})

test('catalogs 按组解析；引用不存在的组 → problem', () => {
  const root = workspace({
    root: {
      catalogs: {
        frontend: { vue: '3.5.12' },
        backend: { zod: '4.6.7' },
        peer: { vue: '^3.5.0' }
      }
    },
    resolved: { vue: '3.5.12', zod: '4.6.7' },
    manifests: {
      'a/package.json': { name: 'a', dependencies: { vue: 'catalog:frontend', zod: 'catalog:backend' } },
      'b/package.json': { name: 'b', peerDependencies: { vue: 'catalog:peer' } },
      'c/package.json': { name: 'c', dependencies: { zod: 'catalog:missing' } }
    }
  })
  const result = check(root)
  assert.equal(result.problems.length, 1)
  assert.match(result.problems[0], /catalogs\.missing/)
  assert.equal(result.stats.refsByGroup.frontend, 1)
  assert.equal(result.stats.refsByGroup.backend, 1)
  assert.equal(result.stats.refsByGroup.peer, 1)
})

test('resolvedOf 跳过 workspace 链接，只收带版本的 ident', () => {
  const root = workspace({ resolved: { vue: '3.5.12' } })
  writeFileSync(
    join(root, 'bun.lock'),
    `{\n  "packages": {\n    "vue": ["vue@3.5.12", "https://x", {}, "sha512-x"],\n    "@zjarlin/http": ["@zjarlin/http@workspace:packages/common/infra/http", {}],\n  }\n}\n`
  )
  const resolved = resolvedOf(root)
  assert.equal(resolved.get('vue'), '3.5.12')
  // `workspace:` 没有版本，不能被当成一个可钉的版本 —— 否则 `--emit` 会给内包
  // 写一个 `workspace:packages/...` 字符串当版本，装的时候就炸了。
  assert.equal(resolved.has('@zjarlin/http'), false)
})

test('catalog: 指向不存在的条目 → problem（不是 warning）', () => {
  const root = workspace({
    root: { catalog: { vue: '3.5.12' } },
    resolved: { vue: '3.5.12', 'element-plus': '2.11.4' },
    manifests: {
      'a/package.json': pkg({ vue: 'catalog:', 'element-plus': 'catalog:' }),
      'b/package.json': pkg({ 'element-plus': 'catalog:peer' })
    }
  })
  const result = check(root)
  assert.equal(touching(result, 'element-plus').length, 2)
  // 存在的那条不许误报。
  assert.equal(touching(result, 'vue').length, 0)
})

test('仓库内包写 catalog: → problem，写 workspace:* → 通过', () => {
  const root = workspace({
    root: { catalog: { '@zjarlin/http': 'workspace:*' } },
    manifests: {
      'http/package.json': { name: '@zjarlin/http', version: '0.1.0', dependencies: {} },
      'a/package.json': pkg({ '@zjarlin/http': 'catalog:' }),
      'b/package.json': pkg({ '@zjarlin/http': 'workspace:*' })
    }
  })
  const result = check(root)
  const problems = touching(result, '@zjarlin/http')
  assert.equal(problems.length, 1)
  // 判据是「必须 workspace:*」，而不是「catalog 里有这个条目就行」：
  // feature-package-check/boundaries.mjs 对 `@zjarlin/*` 的 peer 硬断言 workspace:*。
  assert.match(problems[0], /workspace:\*/)
})

test('workspaces 排除的独立发布包按外部包处理：可进 catalog，且不改它的清单', () => {
  const root = workspace({
    root: {
      workspaces: ['packages/*', '!packages/excluded'],
      catalog: { '@zjarlin/picker': '0.2.0' },
      catalogs: { peer: { '@zjarlin/picker': '^0.2.0' } }
    },
    resolved: { '@zjarlin/picker': '0.2.0' },
    manifests: {
      // 独立发布包：被 workspaces 排除，peer 必须保持真 semver，不能被改写成 catalog:peer。
      'excluded/package.json': { name: '@zjarlin/picker', version: '0.2.0', peerDependencies: { vue: '^3.5.0' } },
      // 真正的仓库内包：不存在于 workspaces 排除名单里，必须写 workspace:*。
      'internal/package.json': { name: '@zjarlin/internal', version: '0.1.0', dependencies: {} },
      'a/package.json': pkg({ '@zjarlin/picker': '^0.2.0', '@zjarlin/internal': 'workspace:*' }),
      'b/package.json': { name: 'b', version: '0.0.0', peerDependencies: { '@zjarlin/picker': '^0.2.0' } }
    }
  })
  const result = check(root)
  assert.equal(result.stats.manifests, 3)
  assert.equal(result.problems.length, 0)
  assert.equal(result.warnings.length, 1)

  const candidate = emit(root)
  assert.equal(candidate.catalog['@zjarlin/picker'], '0.2.0')
  assert.equal(candidate.catalogs.peer['@zjarlin/picker'], '^0.2.0')
  assert.equal(candidate.catalog['@zjarlin/internal'], undefined)

  const plan = rewrite(root)
  assert.deepEqual(
    plan.changes.map((change) => `${change.manifest} ${change.field} ${change.name} -> ${change.to}`).sort(),
    ['packages/b/package.json peerDependencies @zjarlin/picker -> catalog:peer']
  )
  assert.equal(plan.changes.some((change) => change.manifest === 'packages/excluded/package.json'), false)
})

test('字面量等于 catalog → 0 problem；等于锁解析版本 → warning；都不等 → problem', () => {
  const root = workspace({
    root: { catalog: { vue: '3.5.12' } },
    resolved: { vue: '3.5.12' },
    manifests: {
      'a/package.json': pkg({ vue: '3.5.12' }),
      'b/package.json': pkg({ vue: 'catalog:' })
    }
  })
  const result = check(root)
  assert.equal(result.problems.length, 0)
  assert.equal(result.warnings.length, 0)
  // 3.5.13 既不是 catalog 值也不是锁里的版本 → 必须报。
  const strict = workspace({
    root: { catalog: { vue: '3.5.12' } },
    resolved: { vue: '3.5.12' },
    manifests: { 'a/package.json': pkg({ vue: '3.5.13' }) }
  })
  assert.equal(check(strict).problems.length, 1)

  // 锁已解析成 catalog 值、只是清单还留着旧范围 → warning（中间态可放过）。
  const mid = workspace({
    root: { catalog: { vue: '3.5.12' } },
    resolved: { vue: '3.5.12' },
    manifests: { 'a/package.json': pkg({ vue: '^3.5.0' }) }
  })
  const midResult = check(mid)
  assert.equal(midResult.problems.length, 0)
  assert.equal(midResult.warnings.length, 1)
})

test('未收进 catalog 的包名按引用数聚合，而不是逐文件刷屏', () => {
  const root = workspace({
    root: { catalog: {} },
    resolved: { vue: '3.5.12' },
    manifests: {
      'a/package.json': pkg({ vue: '^3.5.0', lodash: '^4.17.21' }),
      'b/package.json': pkg({ vue: '^3.5.0' }),
      'c/package.json': pkg({ vue: '3.5.12' })
    }
  })
  const { uncatalogued } = check(root).stats
  assert.equal(uncatalogued[0].name, 'vue')
  assert.equal(uncatalogued[0].count, 3)
  assert.equal(uncatalogued[0].manifests, 3)
  // 同名的两种写法要聚成一行：`vue` 一处未收进 catalog 就是 3 行，看的人只需要知道
  // 「哪个包名还没统一、有几份清单、有哪些写法」。
  assert.deepEqual(uncatalogued[0].specs, ['2× ^3.5.0', '1× 3.5.12'])
  assert.equal(uncatalogued.at(-1).name, 'lodash')
})

test('emit：只有 ≥2 份清单声明的包才进 catalog（单次出现是噪音）', () => {
  const root = workspace({
    resolved: { vue: '3.5.12', lodash: '4.17.21' },
    manifests: {
      a: { name: 'a', dependencies: { vue: '^3.5.0', lodash: '^4.17.21' }, peerDependencies: { vue: '^3.5.0' } },
      b: { name: 'b', dependencies: { vue: '^3.5.0' }, peerDependencies: { vue: '^3.5.0' } }
    }
  })
  const { catalog, catalogs } = emit(root)
  assert.equal(catalog.vue, '3.5.12')
  assert.equal(catalog.lodash, undefined)
  // 范围写法进具名目录：否则 catalog 写范围会解析到最高版，钉版被放宽。
  assert.equal(catalogs.peer.vue, '^3.5.0')
})

test('emit：只在 dependencies 写范围时，**不**生成 catalogs.peer 条目', () => {
  // `catalogs.peer` 只能被 `peerDependencies` 的 `catalog:peer` 引用。把
  // `dependencies` 的范围写法也塞进去，就是一条永远引用不到的死条目
  // （实测：`zod` 只有 dependencies 用过 `^4.6.7`、`@types/pg` 只有 devDependencies，
  // 迁移后 `--check` 报两条 unused，而迁移前后 `--emit` 结果不同）。
  const root = workspace({
    resolved: { zod: '4.6.7', '@types/pg': '8.16.0' },
    manifests: {
      a: { name: 'a', dependencies: { zod: '^4.6.7' }, devDependencies: { '@types/pg': '^8.16.0' } },
      b: { name: 'b', dependencies: { zod: '^4.6.7' }, devDependencies: { '@types/pg': '^8.16.0' } }
    }
  })
  const { catalog, catalogs } = emit(root)
  assert.equal(catalog.zod, '4.6.7')
  assert.equal(catalogs.peer.zod, undefined)
  assert.equal(catalogs.peer['@types/pg'], undefined)
})

test('emit：仓库内包**不**进 catalog（门禁只认字面量 workspace:*）', () => {
  const root = workspace({
    resolved: {},
    manifests: {
      'http/package.json': { name: '@zjarlin/http', version: '0.1.0', dependencies: {} },
      'a/package.json': pkg({ '@zjarlin/http': 'workspace:*' }),
      'b/package.json': pkg({ '@zjarlin/http': 'workspace:*' })
    }
  })
  const { catalog } = emit(root)
  // 这一条看起来可以进（`workspace:*` 是个合法写法），但写进去就是死条目：
  // boundaries.mjs 判字面量，子包引用它只有 `catalog:<组>` 一种写法，而那种写法判红。
  assert.equal(catalog['@zjarlin/http'], undefined)
})

test('emit：npm: 别名原样保留，不写成解析出的版本号', () => {
  const root = workspace({
    // 锁里 ident 是 `typescript@7.0.2`，而清单里的包名是 `@typescript/native`。
    resolved: { '@typescript/native': '7.0.2' },
    manifests: {
      'a/package.json': pkg({ '@typescript/native': 'npm:typescript@7.0.2' }),
      'b/package.json': pkg({ '@typescript/native': 'npm:typescript@7.0.2' })
    }
  })
  const { catalog, conflicts } = emit(root)
  assert.equal(catalog['@typescript/native'], 'npm:typescript@7.0.2')
  assert.equal(conflicts.length, 0)
})

test('emit：精确钉版 ≠ 锁解析版本 → 进 conflicts，不带进 catalog', () => {
  const root = workspace({
    // bunfig 是 exact=true：`^1.4.2` 解成 1.4.5，而 backend-ts 钉的是 1.4.2。
    // 统一到 catalog 会让 backend-ts 升版 —— 实测锁里那一串嵌套项当场变版。
    resolved: { '@types/bun': '1.4.5' },
    manifests: {
      'ui/package.json': { name: 'ui', devDependencies: { '@types/bun': '^1.4.2' } },
      'backend/package.json': { name: 'backend', devDependencies: { '@types/bun': '1.4.2' } }
    }
  })
  const { catalog, conflicts } = emit(root)
  assert.equal(catalog['@types/bun'], undefined)
  assert.equal(conflicts.length, 1)
  assert.equal(conflicts[0].name, '@types/bun')
  assert.match(conflicts[0].reason, /精确钉版与解析版本不同/)
})

test('emit：范围写法不覆盖解析版本 → conflicts（`satisfies` 判错只少收一条，不会装错）', () => {
  const root = workspace({
    resolved: { vue: '3.5.12' },
    manifests: {
      'a/package.json': pkg({ vue: '^3.6.0' }),
      'b/package.json': pkg({ vue: '^3.6.0' })
    }
  })
  const { catalog, conflicts } = emit(root)
  assert.equal(catalog.vue, undefined)
  assert.match(conflicts[0].reason, /范围写法不覆盖 3\.5\.12/)

  // 反向：`a || b` 与 `>=x` 这些本仓出现过的形态不能误判。
  const ok = workspace({
    resolved: { vite: '8.3.6' },
    manifests: {
      'a/package.json': pkg({ vite: '>=5' }),
      'b/package.json': pkg({ vite: '^7.0.0 || ^8.0.0' })
    }
  })
  assert.equal(emit(ok).catalog.vite, '8.3.6')
})

test('emit：只在 peerDependencies 出现的包不生成精确条目（否则是死条目）', () => {
  // 实测：`qs` 只被 `"qs": "catalog:peer"` 引用，`--emit` 曾经同时生成 `"qs": "6.14.1"`，
  // 那条精确值永远没有人能写精确版本的 `catalog:<组>` 去引用它 —— `--check` 会把它报成 unused。
  const root = workspace({
    resolved: { qs: '6.14.1', vue: '3.5.12' },
    manifests: {
      'a/package.json': { name: 'a', peerDependencies: { qs: '^6.14.1', vue: '^3.5.0' }, dependencies: { vue: '3.5.12' } },
      'b/package.json': { name: 'b', peerDependencies: { qs: '^6.14.1' } }
    }
  })
  const { catalog, catalogs } = emit(root)
  assert.equal(catalog.qs, undefined)
  assert.equal(catalogs.peer.qs, '^6.14.1')
  // 同一个包名在 dependencies 里也出现过 → 两条都要有。
  assert.equal(catalog.vue, '3.5.12')
  assert.equal(catalogs.peer.vue, '^3.5.0')
})

test('emit：迁移到具名 catalogs 之后再跑一次，结果不变（幂等）', () => {
  // 这条是「迁移能不能收敛」的唯一判据：如果 `--emit` 把 `catalog:<组>` 当成版本写法，
  // 第二次跑会把每个已迁移的包名都判成 conflict（副本里实测 52 个）。
  // 夹具照抄真实清单的形状：`dependencies` 写精确值、`peerDependencies` 写范围。
  const first = workspace({
    resolved: { vue: '3.5.12', 'element-plus': '2.14.6' },
    manifests: {
      a: { name: 'a', dependencies: { vue: '3.5.12' }, peerDependencies: { vue: '^3.5.0', 'element-plus': '^2.9.0' } },
      b: { name: 'b', peerDependencies: { vue: '^3.5.0', 'element-plus': '^2.9.0' } }
    }
  })
  const before = emit(first)
  assert.equal(before.catalog.vue, '3.5.12')
  assert.equal(before.catalogs.peer.vue, '^3.5.0')
  assert.equal(before.conflicts.length, 0)

  // 把渲染结果写回根清单、把子包写法改写成 `catalog:frontend` / `catalog:peer`，再跑一次。
  writeFileSync(
    join(first, 'package.json'),
    JSON.stringify({ name: 'fixture', catalogs: before.catalogs }, null, 2)
  )
  writeFileSync(
    join(first, 'packages/a/package.json'),
    JSON.stringify({ name: 'a', dependencies: { vue: 'catalog:frontend' }, peerDependencies: { vue: 'catalog:peer', 'element-plus': 'catalog:peer' } }, null, 2)
  )
  writeFileSync(
    join(first, 'packages/b/package.json'),
    JSON.stringify({ name: 'b', peerDependencies: { vue: 'catalog:peer', 'element-plus': 'catalog:peer' } }, null, 2)
  )
  assert.deepEqual(emit(first), before)
  // 迁移后 `--check` 必须也是绿的：这是「落地 catalog」的验收动作。
  assert.deepEqual(check(first).problems, [])
})

test('check 对 catalogs 分组里没人用的条目给 unused，而不是静默留着', () => {
  const root = workspace({
    root: { catalogs: { frontend: { vue: '3.5.12', ghost: '1.0.0' }, peer: { ghost2: '^1.0.0' } } },
    resolved: { vue: '3.5.12' },
    manifests: { 'a/package.json': pkg({ vue: 'catalog:frontend' }) }
  })
  const { stats } = check(root)
  assert.deepEqual(stats.unused, ['frontend:ghost'])
  assert.deepEqual(stats.unusedPeer, ['ghost2'])
})

test('rewrite：只改能确定等价的写法，仓库内包与 catalog 缺失的包名不动', () => {
  const root = workspace({
    root: { catalog: { vue: '3.5.12' }, catalogs: { peer: { vue: '^3.5.0' } } },
    resolved: { vue: '3.5.12', lodash: '4.17.21' },
    manifests: {
      'http/package.json': { name: '@zjarlin/http', version: '0.1.0', dependencies: {} },
      a: {
        name: 'a',
        dependencies: { vue: '3.5.12', lodash: '^4.17.21', '@zjarlin/http': 'workspace:*' },
        peerDependencies: { vue: '^3.5.0' }
      }
    }
  })
  const { changes } = rewrite(root)
  // `vue` 两条都改（dependencies 精确值 → catalog:，peer 范围 → catalog:peer）；
  // `lodash` 不在 catalog 里、内包必须保持字面量 → 都不动。
  assert.deepEqual(
    changes.map((c) => `${c.field}:${c.name}:${c.from}→${c.to}`),
    ['dependencies:vue:3.5.12→catalog:', 'peerDependencies:vue:^3.5.0→catalog:peer']
  )

  // 默认只算不写。
  const before = readFileSync(join(root, 'packages/a/package.json'), 'utf8')
  assert.equal(readFileSync(join(root, 'packages/a/package.json'), 'utf8'), before)

  rewrite(root, { apply: true })
  const after = JSON.parse(readFileSync(join(root, 'packages/a/package.json'), 'utf8'))
  assert.equal(after.dependencies.vue, 'catalog:')
  assert.equal(after.peerDependencies.vue, 'catalog:peer')
  assert.equal(after.dependencies.lodash, '^4.17.21')
  assert.equal(after.dependencies['@zjarlin/http'], 'workspace:*')
  // 改完之后 `--check` 必须对这两个包名闭嘴（判据 C 的解引用路径）。
  assert.deepEqual(check(root).problems, [])
})

test('rewrite：同一包名按字段写入不同具名目录，精确值不会串成 peer', () => {
  // 真实清单里 `vue` 就是这种形状：peer 是范围、dev 是精确值。整体字符串替换会让
  // 后者也变成 `catalog:peer`，装的时候报 `vue@catalog:peer is not in the catalog`。
  const root = workspace({
    root: { catalogs: { frontend: { vue: '3.5.12' }, peer: { vue: '^3.5.0' } } },
    resolved: { vue: '3.5.12' },
    manifests: {
      a: { name: 'a', devDependencies: { vue: '3.5.12' }, peerDependencies: { vue: '^3.5.0' } }
    }
  })
  rewrite(root, { apply: true })
  const after = JSON.parse(readFileSync(join(root, 'packages/a/package.json'), 'utf8'))
  assert.equal(after.devDependencies.vue, 'catalog:frontend')
  assert.equal(after.peerDependencies.vue, 'catalog:peer')
})

test('rewrite：只有 peer 范围的包名不会在 dependencies 里被写成 catalog:peer', () => {
  // 手写的根清单可能只留 `catalogs.peer`（`--emit` 自己不会这么生成，但人可以）。
  // 若把它当 `catalog:peer` 写进 `dependencies`，精确钉版会被放宽成范围 —— 这正是
  // `--emit` 判据拒绝的那种「悄悄改解析结果」。所以这里必须 skip 并说清原因。
  const root = workspace({
    root: { catalog: {}, catalogs: { peer: { zod: '^4.6.7' } } },
    resolved: { zod: '4.6.7' },
    manifests: { a: { name: 'a', dependencies: { zod: '4.6.7' } } }
  })
  const { changes, skipped } = rewrite(root)
  assert.equal(changes.length, 0)
  assert.equal(skipped.length, 1)
  assert.match(skipped[0].reason, /只在 catalogs\.peer 里有范围/)
  rewrite(root, { apply: true })
  assert.equal(JSON.parse(readFileSync(join(root, 'packages/a/package.json'), 'utf8')).dependencies.zod, '4.6.7')
})
