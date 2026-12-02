#!/usr/bin/env node
// 「最小功能模板」的数字来源：本仓各半边的依赖频率表。
//
// 为什么这要是一个仓库里的脚本，而不是一次性贴进文档的表格：模板的每一行都是
// 一个**押注**（「新包一定会用 element-plus」），押错了要么每包删一行、要么全仓多一份
// 重复声明。数字必须能被下一个人重跑，重跑结果变了要能看出是「模板该改」还是「有人
// 往某个包塞了私有依赖」。
//
// 用法（在仓库根或 studio 根都行）：
//   node studio/scripts/new-package/frequency.mjs            # 频率 + 贪心覆盖 + 交集 + 写法分歧
//   node studio/scripts/new-package/frequency.mjs --json     # 机器可读
//
// 「频率」的口径：**声明了该包名的包数 / 该半边的包数**。不是出现次数 —— 一个包在
// dependencies 和 devDependencies 各写一次（本仓真有）算一个包，否则同一份选择会被算两票。
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { workspaceRootOf } from './catalog.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
const SKIP = new Set(['node_modules', 'dist', 'build', 'artifacts', 'target', 'coverage', 'proof', 'examples', 'opener'])

/** 与 `catalog.mjs` 同一组扫描根：workspaces 实际收录的地方，多一个都不算。 */
function rootsOf(root) {
  return ['ui', 'backend-ts', 'studio/packages', 'packages'].map((rel) => join(root, rel)).filter(existsSync)
}

function walk(dir, out) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    if (SKIP.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (entry.name === 'package.json') out.push(full)
  }
  return out
}

/**
 * 半边判定与 `feature-package-check` 同源：有 `frontend/` 或 `pages.ts` 就是前端半边，
 * 有 `backend/` 就是后端半边。两边都没有的叫 `shared`。
 */
function halfOf(dir) {
  const has = (name) => existsSync(join(dir, name))
  const ui = has('frontend') || has('pages.ts')
  const backend = has('backend')
  return ui && backend ? 'ui+backend' : ui ? 'ui' : backend ? 'backend' : 'shared'
}

export function survey(root = workspaceRootOf(HERE) ?? process.cwd()) {
  const files = []
  for (const base of rootsOf(root)) walk(base, files)
  const packages = files.sort().map((file) => {
    const manifest = JSON.parse(readFileSync(file, 'utf8'))
    const dir = dirname(file)
    const kinds = new Map() // name -> Set(field)
    let entries = 0
    for (const field of FIELDS) {
      for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
        if (typeof spec !== 'string') continue
        entries += 1
        if (!kinds.has(name)) kinds.set(name, new Set())
        kinds.get(name).add(field)
      }
    }
    return { file: relative(root, file).split('\\').join('/'), dir, name: manifest.name, split: halfOf(dir), manifest, declares: kinds, entries }
  })

  // `shared` 包两边都不算：它既没有页面也没有端点，它的全部价值是「三边都能 import」，
  // 把它塞进 UI 半边会让「vue 被多少比例的前端包声明」这个分母虚高（本仓 8 个 shared
  // 里就有一个声明了 vue，是给类型用的）。分母必须是**真的会有这个半边**的包。
  const halves = {
    ui: packages.filter((p) => p.split === 'ui' || p.split === 'ui+backend'),
    backend: packages.filter((p) => p.split === 'backend' || p.split === 'ui+backend')
  }
  const counts = {}
  const coverage = {}
  for (const [label, members] of Object.entries(halves)) {
    const tally = new Map()
    for (const pkg of members) for (const name of pkg.declares.keys()) tally.set(name, (tally.get(name) ?? 0) + 1)
    counts[label] = [...tally.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => {
        const fieldMix = { dependencies: 0, devDependencies: 0, peerDependencies: 0, optionalDependencies: 0 }
        for (const pkg of members) for (const field of pkg.declares.get(name) ?? []) fieldMix[field] += 1
        return { name, count, share: count / members.length, fieldMix }
      })
    /**
     * 「按频率排序、逐个累加」时，**同时**声明前 k 个包的那些包还剩多少。
     *
     * 这是「一组依赖有多常见」唯一不歧义的口径。两种常见的错误读法：
     *   * 「后加入的包单独有多常见」—— 那是上面的频率表，不需要再算一遍；
     *   * 「后加入的包补齐了多少个原来没被覆盖的包」—— 这个数在 `vue` 之后总是很小
     *     （本仓 13 个没声明 vue 的包，几乎都不声明 element-plus），看的人会误以为
     *     element-plus 不常见。事实上它被 39/65 声明，是 UI 半边的第二位。
     *
     * 曲线到 0 就停：交集一旦为空，再往下加什么都只是空集。
     */
    const picked = []
    let shared = [...members]
    for (const row of counts[label]) {
      const next = shared.filter((pkg) => pkg.declares.has(row.name))
      if (next.length === shared.length) continue // 已经被前面几个完全包含，不增加信息
      shared = next
      picked.push({ name: row.name, shared: shared.length, share: shared.length / members.length })
      if (shared.length === 0 || picked.length >= 6) break
    }
    coverage[label] = picked
  }

  // 全仓交集：这是「为什么不能靠一份公共清单当模板」的直接证据。
  const intersection = [...packages.reduce((acc, pkg) => (acc === null ? new Set(pkg.declares.keys()) : new Set([...acc].filter((n) => pkg.declares.has(n)))), null) ?? []]

  // 写法分歧：同一个包名在本仓有几种 `field:spec` 写法。`catalog:` 也是写法之一 ——
  // 迁移到 catalog 之后这里的数字应当收敛成 1，这也是迁移验收的观测量。
  const disputes = []
  for (const pkg of packages) {
    for (const [name, fields] of pkg.declares) {
      for (const field of fields) {
        let row = disputes.find((d) => d.name === name)
        if (row === undefined) {
          row = { name, specs: new Map(), manifests: new Set() }
          disputes.push(row)
        }
        const spec = pkg.manifest[field][name]
        row.specs.set(spec, (row.specs.get(spec) ?? 0) + 1)
        row.manifests.add(pkg.file)
      }
    }
  }
  const disputed = disputes
    .filter((row) => row.specs.size > 1)
    .map((row) => ({ name: row.name, manifests: row.manifests.size, specs: [...row.specs.entries()].sort((a, b) => b[1] - a[1]).map(([spec, n]) => ({ spec, count: n })) }))
    .sort((a, b) => b.manifests - a.manifests || a.name.localeCompare(b.name))

  return {
    root,
    manifests: packages.length,
    entries: packages.reduce((sum, pkg) => sum + pkg.entries, 0),
    splits: packages.reduce((acc, pkg) => ({ ...acc, [pkg.split]: (acc[pkg.split] ?? 0) + 1 }), {}),
    halves: { ui: halves.ui.length, backend: halves.backend.length },
    counts,
    coverage,
    intersection,
    disputed
  }
}

const invokedDirectly = process.argv[1] !== undefined && process.argv[1].endsWith('frequency.mjs')
if (invokedDirectly) {
  const root = workspaceRootOf(HERE)
  if (root === null) {
    console.error('[frequency] 找不到工作区根（含 bun.lock 与 package.json 的目录）')
    process.exit(2)
  }
  const data = survey(root)
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(data, null, 2))
    process.exit(0)
  }
  console.log(`[frequency] ${data.manifests} 份清单 / ${data.entries} 条依赖；形态 ${JSON.stringify(data.splits)}`)
  console.log(`[frequency] UI 半边 ${data.halves.ui} 份，后端半边 ${data.halves.backend} 份`)
  for (const [label, rows] of Object.entries(data.counts)) {
    console.log(`\n== ${label} 半边：声明该包名的包数 ==`)
    for (const row of rows.slice(0, 14)) {
      // 字段缩写固定四位：`dependencies` / `devDependencies` 截前四位都是 `depe`，分不清。
      const short = { dependencies: 'dep', devDependencies: 'dev', peerDependencies: 'peer', optionalDependencies: 'opt' }
      const mix = Object.entries(row.fieldMix).filter(([, n]) => n > 0).map(([f, n]) => `${short[f]}=${n}`).join(' ')
      console.log(`  ${String(row.count).padStart(2)}/${data.halves[label]}  ${(row.share * 100).toFixed(0).padStart(3)}%  ${row.name.padEnd(28)} ${mix}`)
    }
    console.log(`\n== ${label} 半边：按频率累加后，同时声明全部已选包的包数 ==`)
    data.coverage[label].forEach((row, i) => {
      console.log(`  +${String(i + 1).padStart(2)} ${row.name.padEnd(28)} → 同时声明 ${row.shared}/${data.halves[label]} = ${(row.share * 100).toFixed(0)}%`)
    })
  }
  console.log(`\n[frequency] 全部清单的依赖交集：${data.intersection.length} 个 ${JSON.stringify(data.intersection)}`)
  console.log(`[frequency] 同一包名有多种写法的：${data.disputed.length} 个`)
  for (const row of data.disputed.slice(0, 12)) {
    console.log(`  ${row.name}（${row.manifests} 份清单）：${row.specs.map((s) => `${s.count}× ${s.spec}`).join(' / ')}`)
  }
  if (data.disputed.length > 12) console.log(`  … 另有 ${data.disputed.length - 12} 个`)
}
