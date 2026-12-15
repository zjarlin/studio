#!/usr/bin/env node
// 依赖版本的**单一真源**：`catalog:` 与清单字面量的一致性工具。
//
// 为什么需要它：本仓 101 份包清单、1205 条依赖声明（204 个包名 / 232 种 `name@spec` 组合），
// 其中仍有 1 个包名有不止一种写法（`@types/node`：`22.20.7` 与 `24.19.4`）。
// 数字由 `node studio/scripts/new-package/frequency.mjs` 现算，不是抄来的。谁是对的只能靠
// 比对锁文件；而锁文件是**结果**，不是**决策**。bun 的 `catalog` 把决策挪到根清单一行。
//
// 但 `catalog:` 有两个只有实测才知道的性质（本仓 bun 1.4.5）：
//
//   1. **只在根 `package.json` 生效**。子工作区自带 catalog 直接报
//      `error: vue@catalog: is not in the catalog`。
//   2. **catalog 里的范围会解析到该范围允许的最高版本**。所以给 `peerDependencies`
//      用的范围必须放在**具名目录** `catalogs.peer` 里，否则精确钉版会被悄悄放宽
//      （实测：catalog 写 `^3.5.0`，锁里出现 `vue@3.5.46`）。
//
// 于是本仓的写法固定成两套：
//
//   根 `package.json`
//     "catalog":          { "vue": "3.5.12", … }   ← 精确值，dependencies/devDependencies 用
//     "catalogs": { "peer": { "vue": "^3.5.0", … } } ← 范围，peerDependencies 用 `catalog:peer`
//
// 用法（在仓库根或 studio 根都行）：
//   node studio/scripts/new-package/catalog.mjs --check    # 只读：清单与 catalog 是否还能对上
//   node studio/scripts/new-package/catalog.mjs --emit     # 打印候选 catalog（不写盘）
//
// `--check` 的判据（三条都要成立，缺一条就报出具体位置）：
//   A. 每个 `catalog:` 的包名在根 `catalog` 里存在；
//   B. 每个 `catalog:peer` 的包名在根 `catalogs.peer` 里存在；
//   C. 每个外部包的**字面量**写法等于 catalog 值，或等于锁文件解析出的版本。
//      （允许后者是为了兼容「锁文件还没跟着 catalog 改」的中间态，但要打印出来提醒。）
//
// 退出码：0 一致 / 1 有不一致 / 2 用法错误。
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']

/**
 * 工作区根：往上找「含 bun.lock + package.json」的目录，取**最外层**的那一个。
 *
 * 为什么要「最外层」而不是「最近」：宿主检出里 `studio/` 自己也有 `bun.lock`
 * （studio 单独检出时它是工作区根），但**依赖是宿主根装的**，catalog 也只认宿主根。
 * 取最近会得到 `studio/package.json`，在那里加 catalog 对 `studio/packages/**`
 * 一份都不生效（实测：子工作区的 catalog 直接报 `is not in the catalog`）。
 *
 * 边界是 `.git` **目录**（真正的仓库根）：越过它就出了本仓，外面偶然有一份 `bun.lock`
 * 也不该被当成工作区根。
 *
 * `.git` 是**文件**时不能停：那是 submodule / worktree 的 gitfile。宿主检出里
 * `studio/.git` 就是一个 31 字节的 gitfile 指向 `../.git/modules/studio`，
 * 在那里停下会得到 `studio/package.json` —— 而 catalog 在那个文件里对
 * `studio/packages/**` 一份都不生效（bun 实测：子工作区的 catalog 直接报
 * `is not in the catalog`）。
 */
export function workspaceRootOf(start = HERE) {
  let fallback = null
  let nearestWorkspace = null
  let outermostWorkspace = null
  let bounded = false
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'bun.lock')) && existsSync(join(dir, 'package.json'))) {
      // `fallback` 只是最后兜底：没有声明 workspaces 的目录也能当根。
      fallback = dir
      try {
        const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
        if (Array.isArray(manifest.workspaces)) {
          // 真实检出里 `studio/.git` 是 gitfile（不是目录），宿主的 `.git` 是目录；
          // 碰到目录边界时取**最外层**（宿主根），否则 catalog 写在 studio 根不生效。
          // 没有 `.git` 目录（临时副本 / 测试夹具）时取**最近**的一层：文件系统根目录
          // 与 `/tmp` 可能被人留下带 workspaces 的 package.json + bun.lock，
          // 继续向上找会把「别人家的工作区」当成根（实测 `/` 与 `/tmp` 都有过）。
          nearestWorkspace ??= dir
          outermostWorkspace = dir
        }
      } catch {
        // 清单坏了不在这里报：调用方会在真正读取时得到更具体的错误。
      }
    }
    if (isDirectory(join(dir, '.git'))) {
      bounded = true
      break
    }
    if (dirname(dir) === dir) break
  }
  return (bounded ? outermostWorkspace : null) ?? nearestWorkspace ?? fallback
}

const isDirectory = (path) => {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** 工作区根的 `package.json` —— catalog 只在这里生效。 */
export function catalogOf(root) {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  return {
    manifest,
    catalog: manifest.catalog ?? {},
    peer: manifest.catalogs?.peer ?? {}
  }
}

/** `bun.lock` 的 `packages` 段：`"name": ["name@ver", …]` → name → ver。 */
export function resolvedOf(root) {
  const text = readFileSync(join(root, 'bun.lock'), 'utf8')
  const out = new Map()
  for (const match of text.matchAll(/^\s{4}"([^"]+)": \["([^"]+)"/gm)) {
    const ident = match[2]
    const at = ident.lastIndexOf('@')
    if (at <= 0) continue
    const version = ident.slice(at + 1)
    if (!/^\d/.test(version)) continue // `workspace:*` / 链接没有版本
    if (!out.has(match[1])) out.set(match[1], version)
  }
  return out
}

/**
 * 工作区根 `workspaces` 的收录/排除模式。
 *
 * 没有 `workspaces` 字段时返回 `include: null`，扫描全部候选目录 —— 这是测试夹具
 * 与「单独检出的最小工作区」的兼容路径；真实根清单一律有 `workspaces`。
 */
export function workspacePatternsOf(root) {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  if (!Array.isArray(manifest.workspaces)) return { include: null, exclude: [] }
  const patterns = manifest.workspaces.filter((entry) => typeof entry === 'string')
  return {
    include: patterns.filter((entry) => !entry.startsWith('!')),
    exclude: patterns.filter((entry) => entry.startsWith('!')).map((entry) => entry.slice(1))
  }
}

/** 只实现本仓用到的段级通配：`*` 匹配一段，`**` 匹配任意段。 */
export function matchesWorkspacePattern(dir, pattern) {
  const dirs = dir.split('/').filter(Boolean)
  const parts = pattern.split('/').filter(Boolean)
  const walk = (i, j) => {
    if (j === parts.length) return i === dirs.length
    if (parts[j] === '**') {
      for (let k = i; k <= dirs.length; k += 1) if (walk(k, j + 1)) return true
      return false
    }
    if (i === dirs.length) return false
    if (parts[j] !== '*' && parts[j] !== dirs[i]) return false
    return walk(i + 1, j + 1)
  }
  return walk(0, 0)
}

/**
 * 工作区实际收录的包清单。
 *
 * `workspaces` 的否定模式是**契约的一部分**：`!studio/packages/common/infra-ui/element-picker`
 * 是一个独立发布包（peer 必须写成真 semver，`catalog:` 会原样进 npm 包），
 * 不能按「目录在 studio/packages 下」就算成员。把它当外部包处理，否则
 * `--rewrite` 会改坏它的 `peerDependencies`，而 `--check` 会把宿主对它的正常版本依赖判红。
 */
export function workspaceMembersOf(root) {
  const out = []
  const { include, exclude } = workspacePatternsOf(root)
  const walk = (dir) => {
    if (!existsSync(dir)) return
    for (const entry of readdirSyncSafe(dir)) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIP.has(entry.name)) continue
        walk(full)
      } else if (entry.name === 'package.json') {
        const rel = relative(root, dirname(full)).split('\\').join('/')
        const included = include === null || include.some((pattern) => matchesWorkspacePattern(rel, pattern))
        const excluded = exclude.some((pattern) => matchesWorkspacePattern(rel, pattern))
        if (!included || excluded) continue
        out.push({ file: full, dir: dirname(full), manifest: JSON.parse(readFileSync(full, 'utf8')) })
      }
    }
  }
  for (const base of ['ui', 'backend-ts', 'studio/packages', 'packages']) walk(join(root, base))
  return out.sort((a, b) => a.file.localeCompare(b.file))
}

/** 工作区里所有包清单（只含 workspaces 实际收录的目录）。 */
export function manifestsOf(root) {
  return workspaceMembersOf(root).map((member) => member.file)
}

const SKIP = new Set(['node_modules', 'dist', 'build', 'artifacts', 'target', 'coverage', 'proof', 'examples', 'opener'])
const readdirSyncSafe = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

/**
 * 逐条比对。返回 `{ problems, warnings, stats }`。
 *
 * `problems` 是「必须改」的（catalog 缺条目、内包写错）；`warnings` 是「能跑但要收敛」
 * （字面量还停在旧版本、catalog 里有没人用的条目）。
 */
export function check(root) {
  const problems = []
  const warnings = []
  const { catalog, peer } = catalogOf(root)
  const resolved = resolvedOf(root)
  const members = workspaceMembersOf(root)
  const internal = new Set(members.map((member) => member.manifest.name).filter(Boolean))
  let entries = 0
  let catalogUses = 0
  let peerCatalogUses = 0
  const usedCatalog = new Set()
  const usedPeer = new Set()
  const loose = new Map()

  for (const { file, manifest } of members) {
    const rel = relative(root, file).split('\\').join('/')
    for (const field of FIELDS) {
      for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
        if (typeof spec !== 'string') continue
        entries += 1
        if (spec === 'catalog:' || spec === 'catalog:peer') {
          if (spec === 'catalog:') {
            catalogUses += 1
            usedCatalog.add(name)
          } else {
            peerCatalogUses += 1
            usedPeer.add(name)
          }
          const table = spec === 'catalog:' ? catalog : peer
          const label = spec === 'catalog:' ? 'catalog' : 'catalogs.peer'
          if (!Object.hasOwn(table, name)) {
            problems.push(`${rel} ${field}["${name}"] = ${spec}，但根 package.json 的 ${label} 没有这个条目`)
          }
          // 内包即使 catalog 里有一条（`--emit` 会写 `workspace:*`），也不能用 `catalog:` 引用：
          // `feature-package-check/boundaries.mjs` 判的是**字面量** `workspace:*`，
          // 写成 `catalog:` 会在门禁里判红（实测：78 条 peer 因此全红）。
          if (internal.has(name)) {
            problems.push(`${rel} ${field}["${name}"] = ${spec}：仓库内包必须写 workspace:*（catalog 里那条只是给外部包看的）`)
          }
          continue
        }
        // 内包写死 schema（workspace:* 是唯一正确写法，且不受 catalog 管）。
        if (internal.has(name)) {
          if (!spec.startsWith('workspace:') && !spec.startsWith('file:')) {
            problems.push(`${rel} ${field}["${name}"] = ${spec}：仓库内包必须写 workspace:*`)
          }
          continue
        }
        // 外部包的字面量：要么等于 catalog，要么等于锁解析结果（中间态，给 warning）。
        const pinned = catalog[name]
        if (pinned !== undefined) {
          const actual = resolved.get(name)
          // 三种情况分开处理，因为「现在能跑、将来会漂」和「已经不一致」是两件事：
          //   * 等于 catalog 值：对；
          //   * 等于锁解析版本：范围写法（`^3.5.0` 解析成 3.5.12）或中间态 —— 今天解析成
          //     正确版本，改写成 `catalog:` 只是收敛写法，不该判红；
          //   * 连解析版本都不覆盖（`3.5.13` vs 3.5.12、`^3.6.0` vs 3.5.12）：真不一致。
          if (spec === pinned) continue
          if (spec === actual || (actual !== undefined && satisfies(actual, spec))) {
            warnings.push(`${rel} ${field}["${name}"] = ${spec}：与 catalog 的 ${pinned} 不同，但锁里解析成 ${actual}，可改写成 catalog:`)
          } else {
            problems.push(`${rel} ${field}["${name}"] = ${spec}，catalog 是 ${pinned}，锁解析是 ${actual ?? '(无)'}：改写成 catalog:`)
          }
          continue
        }
        // 不在 catalog 里：按**包名**聚合，不按 (文件, 字段) 逐条。
        // 逐条会刷屏（`vue` 一处未收进 catalog 就是 52 行），而看的人只需要知道
        // 「哪些包名还没统一、为什么」。
        if (!loose.has(name)) loose.set(name, { count: 0, specs: new Map(), where: new Set() })
        const row = loose.get(name)
        row.count += 1
        row.specs.set(spec, (row.specs.get(spec) ?? 0) + 1)
        row.where.add(rel)
      }
    }
  }

  // 两个目录分开统计引用：一个名字可能只用 `catalog:`（精确值）而 peer 目录里那条
  // 从来没人用 —— 实测副本迁移后 `zod` / `@types/pg` 就是这种情况（22 → 20 条），
  // 按名字聚合会把这种「多余的范围条目」藏起来。
  const unused = Object.keys(catalog).filter((name) => !usedCatalog.has(name))
  const unusedPeer = Object.keys(peer).filter((name) => !usedPeer.has(name))
  const internalUnused = unused.filter((name) => internal.has(name))
  // 「还没收进 catalog 的包名」按规模排序：被 52 份清单写着的 `vue` 显然比只出现一次
  // 的 `ts-grm-migrate` 更值得先看。
  const uncatalogued = [...loose.entries()]
    .map(([name, row]) => ({
      name,
      count: row.count,
      specs: [...row.specs.entries()].sort((a, b) => b[1] - a[1]).map(([spec, n]) => `${n}× ${spec}`),
      manifests: row.where.size
    }))
    .sort((a, b) => b.count - a.count)
  return {
    problems,
    warnings,
    stats: { manifests: members.length, entries, catalogUses, peerCatalogUses, catalog: Object.keys(catalog).length, peer: Object.keys(peer).length, unused, unusedPeer, internalUnused, uncatalogued }
  }
}

/**
 * 从**当前清单**生成候选 catalog：外部包取锁文件解析出的精确版本，内包取 `workspace:*`。
 *
 * 只收录「至少被 2 份清单声明」的外部包：单次出现的依赖写进 catalog 只是噪音，
 * 而且会把「这是某个包独有的选择」变成「全仓的默认值」。
 */
export function emit(root) {
  const resolved = resolvedOf(root)
  const { catalog: existing, peer: existingPeer } = catalogOf(root)
  const members = workspaceMembersOf(root)
  const internal = new Set(members.map((member) => member.manifest.name).filter(Boolean))
  /**
   * 已迁移的清单里写法是 `catalog:` / `catalog:peer`，不是版本。
   *
   * 不先解引用的话，`emit` 会把 `catalog:` 当成一种「不覆盖任何版本的范围写法」，
   * 于是**每一个**已迁移的包名都变成 conflict —— 实测副本里 52 个包名全部误报。
   * `--emit` 的价值恰恰在于「迁移之后再跑一次，结果应该稳定」，所以这里必须有这一步。
   */
  const deref = (name, spec) => (spec === 'catalog:' ? (existing[name] ?? spec) : spec === 'catalog:peer' ? (existingPeer[name] ?? spec) : spec)
  // `precise` / `ranged` 记录**迁移后**的引用形态：`catalog:` 是精确值、`catalog:peer` 是范围。
  // 没有这两个标记，`--emit` 就只能靠「有没有范围写法」猜要不要留 catalog 条目，
  // 猜错的两种后果都实测过：多留一条精确条目（`qs` 只被 `catalog:peer` 引用 → 死条目），
  // 或漏留一条（第二次跑 `--emit` 与第一次结果不同 → 无法判断迁移是否收敛）。
  const counts = new Map() // name -> { count, fields:Set, ranges:Map, precise:bool, ranged:bool }
  for (const { manifest } of members) {
    for (const field of FIELDS) {
      for (const [name, raw] of Object.entries(manifest[field] ?? {})) {
        if (typeof raw !== 'string') continue
        // 字面量按原样统计（它决定 catalog 该写精确值还是范围）；`catalog:*` 解引用后再统计。
        const spec = deref(name, raw)
        if (!counts.has(name)) {
          counts.set(name, { count: 0, fields: new Set(), ranges: new Map(), peerRanges: new Map(), precise: false, ranged: false })
        }
        const row = counts.get(name)
        row.count += 1
        row.fields.add(field)
        row.ranges.set(spec, (row.ranges.get(spec) ?? 0) + 1)
        // `catalogs.peer` 的**唯一合法用途**是让 `peerDependencies` 写 `catalog:peer`。
        // 所以只有「在 peerDependencies 里出现过的写法」才该进它。曾经按「所有范围写法」
        // 生成，实测多出两条死条目：`zod`（只有 dependencies 写 `^4.6.7`）与
        // `@types/pg`（只有 devDependencies 写 `^8.16.0`）—— 迁移到 `catalog:` 之后
        // 没人能引用它们，`--check` 报 unused，而 `--emit` 在迁移前/后给出不同结果。
        // 只收**范围**写法：精确钉版（`"three": "0.180.0"`）在 peerDependencies 里合法，
        // 但它由 `catalog:` 引用，不需要再有一条 `catalogs.peer` 条目。混进来会让
        // 「迁移完成后再跑一次 `--emit`」多出十几条精确值（实测 20 → 33），
        // 也就是同一份工作区在迁移前后给出两份不同的 catalog。
        if (field === 'peerDependencies' && !/^\d+\.\d+\.\d+/.test(spec)) row.peerRanges.set(spec, (row.peerRanges.get(spec) ?? 0) + 1)
        if (raw === 'catalog:') row.precise = true
        if (raw === 'catalog:peer') row.ranged = true
      }
    }
  }
  const catalog = {}
  const peer = {}
  const conflicts = []
  for (const [name, row] of [...counts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    // **内包不进 catalog**。听起来反直觉（catalog 只是「名字 → 写法」的映射，
    // `@zjarlin/http: "workspace:*"` 完全装得上），但本仓的门禁不认这种写法：
    // `feature-package-check/boundaries.mjs` 判的是**字面量** `workspace:*`，
    // 内包写 `catalog:` 直接判红（副本里实测 78 条）。于是 catalog 里为内包留的那一条
    // 永远没人能引用 —— 它是死条目，而且会诱导下一个人写 `catalog:` 然后被门禁打回。
    // 实测：迁移副本里 61 条内包条目从未被引用（`--check` 报 62 个 unused，
    // 另一个是只用 `catalog:peer` 的 `qs`）。
    if (internal.has(name)) continue
    const version = resolved.get(name)
    if (version === undefined) continue // 没解析出精确版本（链接），交给人工
    if (row.count < 2) continue
    // `npm:` 别名（`@typescript/native: npm:typescript@7.0.2`）**必须**带着别名进 catalog：
    // 只写 `7.0.2` 会被当成一个真的叫 `@typescript/native` 的包，装出来什么都没有，
    // 而 `.bin/tsc` 随之消失（实测：`error: No version matching "7.0.2" found`）。
    // 别名与锁里 `packages` 的 ident（`typescript@7.0.2`）是两件事，不能互推。
    const alias = [...row.ranges.keys()].find((spec) => spec.startsWith('npm:'))
    if (alias !== undefined) {
      catalog[name] = alias
      continue
    }

    // 写法分歧的判据是**解析结果**，不是字符串：`^3.5.0` 与 `3.5.12` 同时出现完全正常
    // （peer 用范围、dependencies 用精确值），它们指向同一个版本。真正要拦的是
    // 「同一个包名在本仓被钉成两个不同版本」——`vue` 的 `3.5.44` 与 `3.5.12`、
    // `@types/node` 的 `24.19.4 / 24.1.0 / 22.12.0`、`vite` 的 `8.2.2 / 8.3.6`。
    //
    // 这类分歧**不进 catalog，只报告**：统一它们会改变解析结果（实测锁里会少
    // 25 条嵌套项，`ui` 的 vite 从 8.3.6 掉到 8.2.2）。那是独立的决策，
    // 不该由一个「生成候选 catalog」的脚本顺手做掉。
    // 判据只有一条：**每个写法都必须解析成同一个版本**，且等于 catalog 值。
    //
    // 「范围能覆盖」不够：`bunfig.toml` 是 `exact = true`，`^1.4.2` 会被解成 1.4.5，
    // 而同一仓里 `backend-ts` 精确钉了 `1.4.2`（它要被单机打包脚本内嵌，版本必须可复现）。
    // `satisfies(1.4.2, '^1.4.2')` 为真，但把它们统一到 catalog 会让 backend-ts 升到 1.4.5
    // —— 实测锁里 `app-backend/@types/bun` 那一串嵌套项当场变版。
    //
    // 所以：任何一个**精确值**写法只要不等于锁里的解析版本，就是真冲突（要么改写法，
    // 要么不改；都不是本脚本能替人决定的）。
    const exacts = [...row.ranges.keys()].filter((spec) => /^\d+\.\d+\.\d+/.test(spec))
    const offPin = exacts.filter((spec) => spec !== version)
    if (offPin.length) {
      conflicts.push({
        name,
        reason: `精确钉版与解析版本不同（${offPin.join(' / ')} vs ${version}）`,
        specs: [...row.ranges.entries()].sort((a, b) => b[1] - a[1]).map(([spec, n]) => `${n}× ${spec}`)
      })
      continue
    }
    const ranges = [...row.ranges.keys()].filter((spec) => !/^\d+\.\d+\.\d+/.test(spec))
    const unsatisfied = ranges.filter((spec) => !satisfies(version, spec))
    if (unsatisfied.length) {
      conflicts.push({ name, reason: `范围写法不覆盖 ${version}`, specs: [...row.ranges.entries()].sort((a, b) => b[1] - a[1]).map(([spec, n]) => `${n}× ${spec}`) })
      continue
    }
    // 只在 `peerDependencies` 里出现的包**不需要精确条目**：既然没有任何地方写
    // `"name": "catalog:"`，那这条精确值就永远引用不到（实测：`qs` 只被
    // `catalog:peer` 引用，`--emit` 却生成了 `"qs": "6.14.1"` 这条死条目）。
    // 唯一例外是它确实出现过 `catalog:` 写法（有人拿精确值当 peer 范围用）。
    const peerOnly = row.fields.size === 1 && row.fields.has('peerDependencies')
    if (!peerOnly || row.precise) catalog[name] = version
    if (row.peerRanges.size) {
      // 具名目录只放「本仓最常见的那个 peer 写法」：同一份 catalog 只能给一个值，
      // 两种 peer 范围并存时先取多数派，其余的由 `--check` 的 warning 提示收敛。
      peer[name] = [...row.peerRanges.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]
    }
  }
  return { catalog, catalogs: { peer }, conflicts }
}

/**
 * `spec`（只支持本仓出现过的形态：`^x.y.z` / `~x.y.z` / `>=x.y.z` / `x.y.z` / `*` /
 * `a || b`）是否覆盖 `version`。**不是**通用 semver：不需要精确，只需要在这里
 * 判「两种写法是否指向同一个版本」，判错只会少收一条 catalog，不会装错包。
 */
function satisfies(version, spec) {
  // 只解析本仓出现过的形态：`^x.y.z` / `~x.y.z` / `>=x[.y[.z]]` / `x.y.z` / `*` / `a || b`。
  // 缺省的 minor / patch 按 npm 的语义补齐：`>=5` 是 `>=5.0.0`，`5` 是 `5.x`，
  // `~5.10` 是 `5.10.x`。`--emit` 的判据是「两种写法是否指向同一个版本」，
  // 判错只会少收一条 catalog，不会装错包 —— 但少收 vite 这种大包会让整份 catalog
  // 缺一块，所以这里不省这行代码。
  const parse = (text) => {
    const m = text.match(/^(\^|~|>=)?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/)
    if (m === null) return null
    return { op: m[1] ?? '', maj: Number(m[2]), min: m[3] === undefined ? null : Number(m[3]), pat: m[4] === undefined ? null : Number(m[4]) }
  }
  const v = parse(version)
  if (v === null || v.min === null || v.pat === null) return false
  return spec.split('||').some((part) => {
    const trimmed = part.trim()
    if (trimmed === '*' || trimmed === '') return true
    const s = parse(trimmed)
    if (s === null) return false
    const { op } = s
    const [a, b, c] = [s.maj, s.min, s.pat]
    // 精确写法（`3.5.12`）的语义是「等于」，不能落到下面的范围比较里：
    // 那样 `5.1.0` 会被判成满足 `5`，把一次真实的版本分歧当成一致。
    if (op === '' && b !== null && c !== null) return v.maj === a && v.min === b && v.pat === c
    // 缺省段：`^5` / `5` 覆盖整个主版本；`~5.10` 覆盖该次版本。
    if (op === '^' || op === '') {
      if (v.maj !== a) return false
      if (b === null) return true
      if (c === null) return v.min >= b
      return v.min > b || (v.min === b && v.pat >= c)
    }
    if (op === '~') {
      if (v.maj !== a) return false
      if (b === null) return true
      if (c === null) return v.min === b
      return v.min === b && v.pat >= c
    }
    // `>=`：逐段比较，缺省段视为 0。
    const [am, an, ap] = [a, b ?? 0, c ?? 0]
    if (v.maj !== am) return v.maj > am
    if (v.min !== an) return v.min > an
    return v.pat >= ap
  })
}

/**
 * 把清单里的字面量改写成 `catalog:` / `catalog:peer`。返回 `{ changes, skipped }`，不写盘。
 *
 * 只有**能确定等价**的才改：
 *   * 名字在 `catalog` 里、字段不是 `peerDependencies` → `catalog:`；
 *   * 名字在 `catalogs.peer` 里、字段是 `peerDependencies` → `catalog:peer`；
 *   * 仓库内包 → 不动（必须是字面量 `workspace:*`，`boundaries.mjs` 判的是字面量）；
 *   * 已经在 catalog 里的包名但**写法与 catalog 不一致**（`--emit` 报的 conflicts）→ 不动，
 *     并记进 `skipped`。改写它们等于替人决定版本，见 `emit()` 的注释。
 *
 * 为什么改写要单独成一个命令、而且要 `--apply` 才落盘：这一步会碰 97 份清单，
 * 而它的正确性只能靠「改完后锁文件不变」验证（R2.2）。默认打印计划，人才敢按下去。
 */
export function rewrite(root, { apply = false } = {}) {
  const { catalog, peer } = catalogOf(root)
  const members = workspaceMembersOf(root)
  const internal = new Set(members.map((member) => member.manifest.name).filter(Boolean))
  const changes = []
  const skipped = []
  const touched = new Set()
  for (const { file, manifest } of members) {
    const rel = relative(root, file).split('\\').join('/')
    const raw = readFileSync(file, 'utf8')
    let next = raw
    for (const field of FIELDS) {
      for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
        if (typeof spec !== 'string') continue
        if (spec.startsWith('catalog:')) continue
        if (internal.has(name) || spec.startsWith('file:') || spec.startsWith('workspace:')) continue
        const want = field === 'peerDependencies' && Object.hasOwn(peer, name) ? 'catalog:peer' : Object.hasOwn(catalog, name) ? 'catalog:' : null
        if (want === null) {
          // 只在 `catalogs.peer` 里有范围的包名（`zod` / `@types/pg` 这种）不能在
          // `dependencies` 里写 `catalog:peer` —— 那会把精确钉版放宽成范围，
          // 而 `--emit` 的判据本来就拒收这类包名。报出来，别静默跳过。
          if (Object.hasOwn(peer, name) && !Object.hasOwn(catalog, name)) {
            skipped.push({ manifest: rel, field, name, reason: `只在 catalogs.peer 里有范围（${peer[name]}），dependencies 里需要一条精确的 catalog` })
          }
          continue
        }
        // 只替换「这个字段里这个包名」的那一行：同一个包名可能在两个字段里有不同写法
        // （`vue` 在 peer 是 `^3.5.0`、在 dev 是精确值），整体字符串替换会串味。
        const pattern = new RegExp(`("${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*:\\s*)"${spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`)
        const before = next
        // 逐字段处理：先把 JSON 重新序列化会让所有格式（缩进、trailing）改变，diff 不可读，
        // 所以只做「整行里那一个字符串」的替换。同一行出现两次 `name` 的情况不存在。
        const fieldBlock = new RegExp(`"${field}"\\s*:\\s*\\{([^{}]*)\\}`, 'g')
        next = next.replace(fieldBlock, (block, body) => (pattern.test(body) ? block.replace(pattern, `$1"${want}"`) : block))
        if (next !== before) {
          changes.push({ manifest: rel, field, name, from: spec, to: want })
          touched.add(rel)
        }
      }
    }
    if (!apply || next === raw) continue
    writeFileSync(file, next)
  }
  return { changes, skipped, manifests: touched.size }
}

// ── CLI ─────────────────────────────────────────────────────────────────────
const invokedDirectly = process.argv[1] !== undefined && process.argv[1].endsWith('catalog.mjs')
if (invokedDirectly) {
  const mode = process.argv.includes('--check')
    ? 'check'
    : process.argv.includes('--emit')
      ? 'emit'
      : process.argv.includes('--rewrite')
        ? 'rewrite'
        : null
  if (mode === null) {
    console.error(
      '用法：node studio/scripts/new-package/catalog.mjs --check | --emit | --rewrite [--apply]\n' +
        '  --check     清单与 catalog 是否还对得上（只读）\n' +
        '  --emit      打印候选 catalog（只读，stdout 可直接落盘）\n' +
        '  --rewrite   把清单字面量改写成 catalog: / catalog:peer（默认只打印计划，--apply 才写盘）'
    )
    process.exit(2)
  }
  const root = workspaceRootOf()
  if (root === null) {
    console.error('[catalog] 找不到工作区根（含 bun.lock 与 package.json 的目录）')
    process.exit(2)
  }
  if (mode === 'emit') {
    const { conflicts, ...rest } = emit(root)
    console.log(JSON.stringify(rest, null, 2))
    if (conflicts.length) {
      // 走 stderr：stdout 要能直接重定向成 JSON。
      console.error(`[catalog] ${conflicts.length} 个包名存在多种写法，**未**收进 catalog（需人工决定）：`)
      for (const { name, specs } of conflicts) console.error(`  - ${name}: ${specs.join(' / ')}`)
    }
    process.exit(0)
  }
  if (mode === 'rewrite') {
    const { changes, skipped, manifests } = rewrite(root, { apply: process.argv.includes('--apply') })
    const applied = process.argv.includes('--apply')
    console.log(`[catalog] ${applied ? '已改写' : '将改写（--apply 才落盘）'} ${changes.length} 行 / ${manifests} 份清单`)
    for (const change of changes.slice(0, 20)) {
      console.log(`  ${change.manifest} ${change.field}["${change.name}"]: ${change.from} → ${change.to}`)
    }
    if (changes.length > 20) console.log(`  … 另有 ${changes.length - 20} 行`)
    if (skipped.length) {
      console.error(`[catalog] ${skipped.length} 处未改写（需要人工决定）：`)
      for (const row of skipped.slice(0, 10)) console.error(`  - ${row.manifest} ${row.field}["${row.name}"]：${row.reason}`)
      if (skipped.length > 10) console.error(`  … 另有 ${skipped.length - 10} 处`)
    }
    if (!applied && changes.length) console.log('\n下一步：node studio/scripts/new-package/catalog.mjs --rewrite --apply')
    process.exit(0)
  }
  const { catalog, peer } = catalogOf(root)
  if (Object.keys(catalog).length === 0 && Object.keys(peer).length === 0) {
    // 根清单还没有 catalog：这不是「不一致」，而是「还没落地」。此时逐条报 warning
    // 只会淹掉真正的问题（实测 400+ 条），所以直接给出下一步。
    const candidate = emit(root)
    console.error(
      `[catalog] 工作区根 ${relative(process.cwd(), root) || '.'} 的 package.json 没有 catalog。\n` +
        `  候选规模：catalog ${Object.keys(candidate.catalog).length} 条 + catalogs.peer ${Object.keys(candidate.catalogs.peer).length} 条。\n` +
        '  先跑 `node studio/scripts/new-package/catalog.mjs --emit > /tmp/catalog.json`，与锁文件解析结果比对一致后再写进根清单。'
    )
    process.exit(1)
  }
  const { problems, warnings, stats } = check(root)
  console.log(
    `[catalog] ${stats.manifests} 份清单 / ${stats.entries} 条依赖；catalog: 用了 ${stats.catalogUses} 次、` +
      `catalog:peer ${stats.peerCatalogUses} 次；根 catalog ${stats.catalog} 条、catalogs.peer ${stats.peer} 条`
  )
  if (stats.unused.length) {
    console.log(`[catalog] catalog 里暂无引用的条目 ${stats.unused.length} 个：${stats.unused.join(', ')}`)
    // 内包条目是最常见的「死条目」：门禁要求字面量 `workspace:*`，这一条永远引用不到。
    if (stats.internalUnused.length) {
      console.log(`  其中 ${stats.internalUnused.length} 条是仓库内包 —— 内包不进 catalog（门禁只认字面量 workspace:*），可直接删掉`)
    }
  }
  if (stats.unusedPeer.length) console.log(`[catalog] catalogs.peer 里暂无引用的条目 ${stats.unusedPeer.length} 个：${stats.unusedPeer.join(', ')}`)
  if (stats.uncatalogued.length) {
    console.log(`[catalog] 还没收进 catalog 的包名 ${stats.uncatalogued.length} 个（按引用数排序，前 12）：`)
    for (const row of stats.uncatalogued.slice(0, 12)) {
      console.log(`  · ${row.name}：${row.specs.join(' / ')}（${row.count} 处 / ${row.manifests} 份清单）`)
    }
    if (stats.uncatalogued.length > 12) console.log(`  … 另有 ${stats.uncatalogued.length - 12} 个`)
  }
  for (const warning of warnings.slice(0, 10)) console.warn(`  ~ ${warning}`)
  if (warnings.length > 10) console.warn(`  … 另有 ${warnings.length - 10} 条 warning（同一条 catalog 写法差异）`)
  if (problems.length) {
    console.error(`[catalog] 不一致 ${problems.length} 项：`)
    for (const problem of problems) console.error(`  - ${problem}`)
    process.exit(1)
  }
  console.log('[catalog] 清单与 catalog 一致，无问题')
}
