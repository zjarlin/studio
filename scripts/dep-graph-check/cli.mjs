// 依赖图可达性 lint：哪些 studio/packages 包「没被底座（std-studio）或插件（plugins/**）引用」。
//
// 判据是**包的依赖闭包**，不是单个源码文件：
//   * 起点（种子）= 底座 package.json + 各插件 package.json（含插件内 packages/*）的
//     dependencies / peerDependencies / optionalDependencies / devDependencies 里声明的
//     `@zjarlin/*` 包名；
//   * 沿 dependencies / peerDependencies / optionalDependencies / devDependencies 逐层展开：
//     一个包只要出现在闭包里，就认为它「被底座或插件（直接或间接）引用」；
//   * studio/packages 下不在闭包里的包 = 候选删除对象。
//
// 为什么不只看 import：`vite.config.ts` 的 alias 会把 `@zjarlin/xxx` 映射到源码路径，
// `ui/`、`plugins/` 的入口也按路径引用；只扫 import 会漏。依赖图是更宽的口径 —— 闭包里
// 的所有包都不报，只报完全没人声明的。
//
// 用法：`bun scripts/dep-graph-check/cli.mjs`（在 studio/ 或仓库根都能跑，自动上溯）
// 退出码：0 全部可达；1 有未被引用的包；2 环境不成立（找不到 studio/packages）。
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const DEP_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies', 'devDependencies']

export function findRoot(start) {
  let dir = resolve(start)
  for (;;) {
    if (existsSync(join(dir, 'studio', 'packages'))) return dir
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

export function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** 工作区里所有「包」目录：studio/packages/**（含桶/域/包三层）与 plugins/**（含 packages/*）。 */
export function collectWorkspaceDirs(root) {
  const dirs = []
  const visit = (dir, depth) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      const child = join(dir, entry.name)
      if (depth > 0 && existsSync(join(child, 'package.json'))) {
        dirs.push(child)
        continue
      }
      if (depth < 3) visit(child, depth + 1)
    }
  }
  const studio = join(root, 'studio', 'packages')
  if (existsSync(studio)) visit(studio, 0)

  const plugins = join(root, 'plugins')
  if (existsSync(plugins)) {
    for (const entry of readdirSync(plugins, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'node_modules') continue
      const pluginDir = join(plugins, entry.name)
      if (existsSync(join(pluginDir, 'package.json'))) dirs.push(pluginDir)
      const inner = join(pluginDir, 'packages')
      if (!existsSync(inner)) continue
      for (const sub of readdirSync(inner, { withFileTypes: true })) {
        if (!sub.isDirectory() || sub.name === 'node_modules') continue
        const candidate = join(inner, sub.name)
        if (existsSync(join(candidate, 'package.json'))) dirs.push(candidate)
      }
    }
  }
  return dirs
}

/** 一个清单的全部依赖名（四个字段合并）。 */
export function depsOf(manifest) {
  if (!manifest || typeof manifest !== 'object') return []
  const names = new Set()
  for (const key of DEP_FIELDS) {
    const value = manifest[key]
    if (!value || typeof value !== 'object') continue
    for (const name of Object.keys(value)) names.add(name)
  }
  return [...names]
}

/**
 * 计算未被引用的 studio 包。
 * @param {string} root 仓库根
 * @returns {{ unreferenced: Array<{name: string, dir: string}>, reachable: Set<string>, studioPackages: Array<string> }}
 */
export function unreferencedPackages(root) {
  const byName = new Map()
  for (const dir of collectWorkspaceDirs(root)) {
    const manifest = readJson(join(dir, 'package.json'))
    if (!manifest?.name || byName.has(manifest.name)) continue
    byName.set(manifest.name, { dir, manifest })
  }

  const studioPackages = [...byName.entries()]
    .filter(([, item]) => item.dir.startsWith(join(root, 'studio', 'packages')))
    .map(([name]) => name)

  const seedNames = new Set()
  const studioHost = join(root, 'studio', 'packages', 'plugin-foundation', 'std-studio', 'package.json')
  const hostManifest = readJson(studioHost)
  if (hostManifest?.name) seedNames.add(hostManifest.name)

  const pluginsRoot = join(root, 'plugins')
  for (const [name, item] of byName) {
    if (item.dir === pluginsRoot || item.dir.startsWith(`${pluginsRoot}/`)) seedNames.add(name)
  }
  if (seedNames.size === 0) return { unreferenced: [], reachable: new Set(), studioPackages }

  const reachable = new Set(seedNames)
  const queue = [...seedNames]
  while (queue.length > 0) {
    const current = queue.pop()
    const item = byName.get(current)
    if (!item) continue
    for (const dep of depsOf(item.manifest)) {
      if (!byName.has(dep) || reachable.has(dep)) continue
      reachable.add(dep)
      queue.push(dep)
    }
  }

  const unreferenced = [...byName.entries()]
    .filter(([name, item]) => item.dir.startsWith(join(root, 'studio', 'packages')) && !reachable.has(name))
    .map(([name, item]) => ({ name, dir: relative(root, item.dir) }))
    .sort((a, b) => a.dir.localeCompare(b.dir))

  return { unreferenced, reachable, studioPackages }
}

function main() {
  const root = findRoot(here)
  if (!root) {
    console.error(`[dep-graph] 无法判定：找不到 studio/packages（从 ${here} 上溯）`)
    process.exit(2)
  }
  const { unreferenced, reachable, studioPackages } = unreferencedPackages(root)
  if (studioPackages.length === 0) {
    console.error(`[dep-graph] 无法判定：${root} 下没有 studio 包`)
    process.exit(2)
  }
  if (unreferenced.length > 0) {
    console.error(`[dep-graph] 未被底座或插件引用的包 ${unreferenced.length} 个：`)
    for (const item of unreferenced) console.error(`  - ${item.name}  (${item.dir})`)
    console.error('这些包不在 std-studio 或 plugins/** 的依赖闭包里，可删除或移出工作区。')
    process.exit(1)
  }
  console.log(
    `[dep-graph] 通过：${studioPackages.length} 个 studio 包全部在底座/插件依赖闭包内（共 ${reachable.size} 个包可达）。`
  )
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
