// 代码图：文件 → 文件 的引用边。**逻辑距离**这个说法只有在有图之后才有定义，
// 在此之前「这两个文件该不该在一起」只能靠评审的手感，而手感不可复现。
//
// 图怎么建：
//   * 节点 = 仓库里真实的源文件（`.ts` / `.tsx` / `.mjs` / `.vue`）；
//   * 边   = 解析得开的 `import` / `export … from`。解析用 `feature-package-check`
//            那份别名表（与 `vite.config.ts` / `tsconfig.json` 对齐），否则
//            `@ui-kit/...` 会被当成裸依赖丢掉，图就只剩半张；
//   * 权重 = 值导入 1，`import type` 0.5。类型边也是耦合（共享一个契约就是共享一份知识），
//            但它的强度低于「真的调用了对方」。
//
// 为什么不用正则扫 import：仓库里大量「反例注释」写着 `import request from '@ui-kit/http'`，
// 正则会把它们当成真实边，凭空造出耦合。这里复用 frontend-architecture-check 的 TS AST 读取器。
//
// 裸包说明符（`@zjarlin/http/client`、`@zjarlin/system-dict-ui/dict`）也要进图：跨包依赖
// 有一半写成包名而不是别名，漏掉它们会让「`useApiSelect` → `@zjarlin/http`」这样的边消失，
// 于是一步可达的两个文件被算成 Infinity —— 结论从「很近」翻成「够不着」，
// 而这两种答案在评审里指向完全相反的动作。解析走 workspace 的 `node_modules` 符号链接
// 加对方的 `exports` 表，与 Node 的解析顺序一致。
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createResolver, collectPackageDirs } from '../feature-package-check/index.mjs'
import { DEFAULT_ALIASES } from '../feature-package-check/aliases.mjs'
import { readImports } from '../frontend-architecture-check/imports.mjs'
import { loadTypeScript, readScriptBlocks } from '../frontend-architecture-check/sfc.mjs'
import { hostRootFrom, studioDir, studioRel } from '../lib/packages.mjs'

/**
 * TypeScript 编译器从**工具自己所在的仓库**加载，不从被分析目录加载。
 *
 * 测试夹具是只含几个文件的最小仓库，它没有 `node_modules`；若按 `appRoot` 找编译器，
 * 夹具一进图就抛「找不到 typescript」。而编译器与分析对象本来就无关 ——
 * 它只需要一份能解析语法的 TS。同理 `vue-tsc` 的版本与它一致即可。
 */
const TOOL_ROOT = hostRootFrom(import.meta.url)
const TS = loadTypeScript(TOOL_ROOT)

const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  '.git',
  'artifacts',
  'coverage',
  'target',
  'public',
  '__snapshots__'
])
const SOURCE_RE = /\.(ts|tsx|mjs|mts|vue)$/
/** 生成物与声明文件：它们不是「谁的知识」，进图只会把 LCOM 拉歪。 */
const GENERATED_RE = /(\.d\.ts|generated\.(ts|mjs)$|\.generated\.)/

const toPosix = (p) => p.split('\\').join('/')
const isDir = (p) => existsSync(p) && statSync(p).isDirectory()

/**
 * 默认扫描根：与 `naming-check` 的 `scanRoots` 同口径，覆盖前后端与宿主。
 *
 * 按 `appRoot` 求值而不是模块级常量：studio 单独检出时包树叫 `packages/`，
 * 写死 `studio/packages` 会让图里一个节点都没有 —— 而「图是空的」在门禁里
 * 表现为「0 个问题」，比报错更难发现。
 */
export function defaultRoots(appRoot) {
  return [studioRel(appRoot, 'packages'), studioRel(appRoot, 'lib'), 'ui/src', 'backend-ts/src']
}

/** 宿主检出形态的默认扫描根（兼容旧引用；门禁内部一律用 `defaultRoots(appRoot)`）。 */
export const DEFAULT_ROOTS = ['studio/packages', 'studio/lib', 'ui/src', 'backend-ts/src']

/**
 * 裸包名 → 源码文件。按 workspace 的 `node_modules/<scope>/<name>` 符号链接找到包目录，
 * 再走它的 `exports` 表（与 Node 一致：精确键优先，`./x/*` 通配兜底，最后才是 `.`）。
 *
 * `exports` 里点名的可能是一个目录入口（`./frontend/index.ts`），也可能带扩展名；
 * 返回前统一按**已存在**判定，猜错就当解析失败，不猜第二遍 —— 图的边宁缺不假。
 */
function createBareResolver(appRoot, packages) {
  const byName = new Map()
  for (const pkg of packages) {
    const manifest = join(pkg.dir, 'package.json')
    if (!existsSync(manifest)) continue
    try {
      const parsed = JSON.parse(readFileSync(manifest, 'utf8'))
      if (parsed.name) byName.set(parsed.name, { dir: pkg.dir, exports: parsed.exports ?? {} })
    } catch {
      // 清单坏了由别的门禁报，这里跳过。
    }
  }

  return (spec) => {
    // `@scope/name/a/b` → 包名 `@scope/name`，子路径 `./a/b`。
    const parts = spec.split('/')
    const nameLength = spec.startsWith('@') ? 2 : 1
    const name = parts.slice(0, nameLength).join('/')
    const entry = byName.get(name)
    if (!entry) return null
    const sub = './' + parts.slice(nameLength).join('/')

    const candidates = []
    const exportsTable = entry.exports
    if (sub === './' || sub === './') candidates.push(exportsTable['.'])
    if (exportsTable[sub] !== undefined) candidates.push(exportsTable[sub])
    for (const [key, value] of Object.entries(exportsTable)) {
      if (!key.includes('*')) continue
      const [prefix, suffix] = key.split('*')
      if (!sub.startsWith(prefix) || !sub.endsWith(suffix ?? '')) continue
      const middle = sub.slice(prefix.length, sub.length - (suffix ?? '').length)
      candidates.push(String(value).replace('*', middle))
    }
    if (!candidates.length && sub === './') candidates.push(exportsTable['.'])

    for (const candidate of candidates) {
      if (typeof candidate !== 'string') continue
      // 通配兜底会拼出不存在的路径（`./backend/*` + `local` 这类），必须逐条判存在，
      // 不能指望 `realpathSync` 抛错来过滤 —— 那会把整张图停在一个无关的说明符上。
      const path = join(entry.dir, candidate)
      if (!existsSync(path)) continue
      const real = realpathSync(path)
      if (statSync(real).isFile()) return real
    }
    return null
  }
}

export function walkSources(dir, out = []) {
  if (!isDir(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const child = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue
      walkSources(child, out)
      continue
    }
    if (!SOURCE_RE.test(entry.name) || GENERATED_RE.test(entry.name)) continue
    out.push(child)
  }
  return out
}

/**
 * 取一个文件里的全部 import 说明符。
 *
 * `.vue` 只读 `<script>` 块（模板里的组件名不是 import）；`lang="ts"` 与 js 都收，
 * 因为检查组件的引用关系时，「谁把 `Form.vue` 拿去了」比「它是不是 TS」重要得多。
 */
function specsOf(appRoot, file) {
  const text = readFileSync(file, 'utf8')
  if (!file.endsWith('.vue')) return readImports(appRoot, text, { file, ts: TS })
  const out = []
  for (const block of readScriptBlocks(text)) {
    out.push(...readImports(appRoot, block.code, { file, line: block.line, ts: TS }))
  }
  return out
}

/**
 * @typedef {{ id: string, rel: string, dir: string, unit: string }} Node
 * @typedef {{ from: string, to: string, weight: number, typeOnly: boolean, line: number }} Edge
 */

/**
 * 建图。
 *
 * `unit` 是节点所属的**包**（最近的有 `package.json` 的目录）；没有清单的是宿主目录，
 * 用 `ui/src` 这类根自己当 unit。包是「可以独立发布的最小单元」，
 * 而目录级的内聚问题在 `dir` 上算 —— 两把尺子量两件事。
 *
 * @param {string} appRoot
 * @param {{ roots?: string[] }} [options]
 * @returns {{ nodes: Map<string, Node>, edges: Edge[], out: Map<string, Edge[]>, in: Map<string, Edge[]>, unresolved: {from: string, spec: string, line: number}[] }}
 */
export function buildGraph(appRoot, options = {}) {
  const roots = options.roots ?? defaultRoots(appRoot)
  const resolveSpec = createResolver(appRoot, DEFAULT_ALIASES)
  const packages = collectPackageDirs(studioDir(appRoot, 'packages'))
  const packageDirs = packages.map((p) => toPosix(p.dir)).sort((a, b) => b.length - a.length)
  const bareResolver = createBareResolver(appRoot, packages)

  const files = roots.flatMap((root) => walkSources(join(appRoot, root))).map(toPosix)
  const fileSet = new Set(files)

  const unitOf = (file) => {
    for (const dir of packageDirs) if (file.startsWith(dir + '/')) return dir
    for (const root of roots) {
      const abs = toPosix(join(appRoot, root))
      if (file.startsWith(abs + '/')) return abs
    }
    return dirname(file)
  }

  const nodes = new Map()
  for (const file of files) {
    nodes.set(file, {
      id: file,
      rel: toPosix(relative(appRoot, file)),
      dir: dirname(file),
      unit: unitOf(file)
    })
  }

  /** @type {Edge[]} */
  const edges = []
  const out = new Map()
  const into = new Map()
  const unresolved = []
  const seen = new Set()

  for (const file of files) {
    for (const spec of specsOf(appRoot, file)) {
      // 先试源码别名；解析不出来的是裸包名（`vue`、`@zjarlin/http/client`），
      // 再试 workspace 的 `exports` —— 仍然解析不到的才是真正的第三方依赖，跳过。
      const resolved = resolveSpec(file, spec.spec) ?? bareResolver(spec.spec)
      if (resolved === null) continue
      const target = toPosix(resolved)
      // 裸依赖（`vue` / `element-plus`）不进图：它们不归属任何一个 unit，
      // 放进来会让每个文件的邻居集合都被第三方库淹掉。
      if (!fileSet.has(target)) {
        if (spec.spec.startsWith('.') || spec.spec.startsWith('@')) {
          unresolved.push({ from: toPosix(relative(appRoot, file)), spec: spec.spec, line: spec.line })
        }
        continue
      }
      if (target === file) continue
      const key = `${file}\u0000${target}`
      if (seen.has(key)) continue
      seen.add(key)
      /** @type {Edge} */
      const edge = {
        from: file,
        to: target,
        weight: spec.typeOnly ? 0.5 : 1,
        typeOnly: spec.typeOnly === true,
        line: spec.line
      }
      edges.push(edge)
      if (!out.has(file)) out.set(file, [])
      out.get(file).push(edge)
      if (!into.has(target)) into.set(target, [])
      into.get(target).push(edge)
    }
  }

  return { nodes, edges, out, in: into, unresolved }
}
