// 死代码门禁：仓库里不允许存在「零生产引用」的源码文件。
//
// ## 判据
//
// 一个源码文件只有在**别的非测试文件**以某种方式引用它时才算活着。引用不止静态
// `import` / `export … from` 这一种写法：
//
//   * 动态 `import('…')` / `require('…')`：`defineAsyncComponent(() => import(...))`
//     与 `await import(...)` 都是真实装载，只扫静态语句会把它们的目标误判成死代码；
//   * `import.meta.glob('…')`：页面包入口把整个 `frontend/views/**` 装进路由，
//     这些 `.vue` 没有任何 import 语句，删一个页面不该由「有没有人 import」决定；
//   * `package.json` 的 `exports`：包对外承诺的入口。`./dist/x.js` 要按同名映射回
//     `frontend/x.ts`，否则「dist 目录不存在于源码树」会让这一类包整片误报；
//   * 结构性入口：`main.ts`、`vite.config.ts`、`backend-ts/src/processes/**` 这类
//     由脚本或构建器按**路径**启动的文件，天然没有 import 语句。
//
// ## 为什么测试引用不算引用
//
// 只有测试引用的文件是「为测试而存在」：测试同时是它唯一的消费者与唯一的保镖。
// 改坏它不会有任何生产症状，测试却会红 —— 这类文件必须删，而不是靠测试续命。
//
// ## 为什么用可达性而不是「入度为 0」
//
// 死代码常常成串：`a.ts` 只被已经死掉的 `b.ts` 引用。只看入度会让 `a.ts` 看起来活着，
// 于是每删一层都要再跑一遍门禁。这里从入口做一次正向可达，圈外的全部报出来，一次问清。
//
// ## 分析自身必须可信
//
// 解析不到的**仓内**说明符（相对路径、别名前缀、工作区包名）会让一个活文件看起来
// 没人引用 —— 那是误报，不是死代码。所以这类说明符单独报 `unresolved`，门禁一样红：
// 先修解析，再谈死代码。
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

import { DEFAULT_ALIASES } from '../feature-package-check/aliases.mjs'
import { collectPackageDirs, createResolver } from '../feature-package-check/index.mjs'
import { readImports } from '../frontend-architecture-check/imports.mjs'
import { loadTypeScript, readScriptBlocks } from '../frontend-architecture-check/sfc.mjs'
import { hostRootFrom, studioRel } from '../lib/packages.mjs'

/**
 * TypeScript 编译器从**工具自己所在的仓库**加载，不从被分析目录加载。
 * 测试夹具是临时目录，没有 `node_modules`；按 `appRoot` 找编译器会让夹具直接抛
 * 「找不到 typescript」，而编译器与分析对象本来就无关。
 */
const TOOL_ROOT = hostRootFrom(import.meta.url)
let cachedTs

export const CHECK_NAME = 'dead-code'

const SOURCE_RE = /\.(ts|tsx|mjs|mts|vue)$/
/** 生成物与声明文件不是「谁的知识」，既不进节点集，也不进引用源。 */
const GENERATED_RE = /(\.d\.ts$|\.d\.mts$|\.generated\.)/
/** 非代码资源：可以被 import（css/svg/glb），但不是本门禁的节点。 */
const ASSET_RE = /\.(css|scss|sass|less|styl|json|json5|svg|png|jpe?g|gif|webp|avif|ico|glb|gltf|wasm|md|txt|html|woff2?|ttf|eot|mp3|mp4|wav|ya?ml|toml)$/i
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.git', 'target', 'coverage', 'artifacts', '__snapshots__', '.turbo'])

/** 测试文件：`tests/` / `test/` / `__tests__/` 目录，或 `.test.` / `.spec.` 后缀。 */
const TEST_PATH_RE = /(^|\/)(tests?|__tests__)\//
const TEST_FILE_RE = /\.(test|spec)\.[^.]+$/
/** 测试夹具（testkit / test-kit）：只在测试里被 import，属于测试基础设施，不是生产代码。 */
const TESTKIT_RE = /(^|\/)[^/]*(?:[.-]testkit|test-kit|testkit)\.[^.]+$/

/**
 * 不属于「包源码」的目录：示例工程、独立 demo、发布取证、技能样例、拾取器启动器、工具脚本。
 *
 * 为什么 `scripts/` / `docs/` / `tools/` 不在门禁的节点集里：它们的调用方式是**命令行按路径**
 * （`node studio/packages/biz/memory/docs/router-selftest.mjs`、`bun …/tools/import-legacy/import.ts`），
 * 不是 `import`。把它们塞进 import 图只有两种后果 —— 要么把「文档里记过一句怎么跑」当成引用
 * （死脚本永远活着），要么把「只有一句历史验收记录」的脚本判死（正在进行的迁移工具被误删）。
 * 两种都不是这个门禁能判的事：验收脚本与一次性工具的生命周期由它所属功能的 README / AGENTS 管，
 * 不由代码引用图管。这里只管「被 import 的代码」—— 它们没有第二种消费者，零引用即死。
 */
const NON_NODE_DIR_RE = /(^|\/)(examples?|standalone|demo|proof|skills|opener|scripts|docs|tools)\//

/**
 * 结构性入口：按路径被启动 / 装载，天然没有 import 语句。
 *
 * 每一条都要能说清「谁按什么路径启动它」。这里**只许登记结构**，不许登记具体文件 ——
 * 一旦出现「某包某文件例外」，下一个死文件就会照着抄。
 */
export const ENTRY_PATTERNS = [
  // 进程入口：`bun src/main.ts`、`bun src/processes/worker.ts`（见 backend-ts/package.json）
  [/^backend-ts\/src\/(main\.ts|processes\/[^/]+\.ts)$/, '后端进程入口，由 package.json 的 start/worker/db:* 脚本按路径启动'],
  // 浏览器入口：index.html → main.ts
  [/^ui\/src\/main\.ts$/, '浏览器入口，由 index.html 按路径加载'],
  // 构建 / 测试配置：由工具按约定路径读取
  [/(^|\/)(vite|vitest|playwright|rollup|webpack|esbuild)\.config\.[^/]+$/, '构建设置，由工具按约定路径读取'],
  // 页面包入口：`@zjarlin/permission-meta` 的 Vite 插件按包清单扫描 `pages.ts`
  [/(^|\/)pages\.ts$/, '页面包入口：页面目录插件按包清单约定的路径装载'],
  // 后端清单生成器扫描出来的装配文件
  [/(^|\/)(controllers|entities-entry)\.ts$/, '装配清单生成器按约定路径扫描并生成 import 表']
]

/**
 * 由**装载器按约定子路径**读取的导出：`package.json` 的 `exports` 键就是契约本身。
 *
 * 这些入口在源码树里找不到任何 `import` —— 消费者是生成器与 Vite 插件：
 *   * `./controllers` / `./entities`：`backend-ts/scripts/bundle-{controllers,entities}.ts`
 *     扫宿主的 `dependencies`，谁导出了这个键就把谁 import 进来（少一个 = 端点静默 404）；
 *   * `./di` / `./cordis-plugin`：宿主注册模块（`ui/src/host/registrations.ts`）显式 import；
 *   * `./pages`：页面目录插件按清单装载页面包。
 *
 * 只收录**这几条**：不许把「某个包自己的业务子路径」塞进来，那会让死代码换个名字活下去。
 */
export const ENTRY_EXPORTS = new Map([
  ['./controllers', 'Controller 清单生成器按清单子路径装载（bundle-controllers.ts）'],
  ['./entities', '实体清单生成器按清单子路径装载（bundle-entities.ts）'],
  ['./operations', 'Operations 清单生成器按清单子路径装载（bundle-operations.ts）'],
  ['./di', '宿主真实注册模块按包显式装载（ui/src/host/registrations.ts）'],
  ['./cordis-plugin', '宿主真实注册模块按包显式装载（ui/src/host/registrations.ts）'],
  ['./layout-plugin', '宿主真实注册模块按包显式装载（ui/src/host/registrations.ts）'],
  ['./pages', '页面目录插件按清单子路径装载（page-catalog-plugin）']
])

/** 宿主检出与 studio 单独检出都要成立：写死 `studio/packages` 会让单独检出的节点集为空。 */
function nodeRoots(appRoot) {
  return [studioRel(appRoot, 'packages'), studioRel(appRoot, 'lib'), 'ui/src', 'backend-ts/src']
}

/**
 * 引用源：节点树 + 宿主根 + 脚本目录。
 *
 * `ui/` 与 `backend-ts/` 整个目录都要扫，不能只扫 `src/`：`ui/vite.config.ts`、
 * `ui/vitest.config.*`、`backend-ts/scripts/*.ts` 都在这两个根下，而它们恰恰是
 * 「按别名引用 studio 源码」最多的地方。漏掉 `ui/vite.config.ts` 的症状很具体：
 * `@zjarlin/permission-meta/*` 整包被误报成死代码。
 */
function referenceRoots(appRoot) {
  return [...nodeRoots(appRoot), 'ui', 'backend-ts', studioRel(appRoot, 'scripts'), 'scripts']
}

const toPosix = (p) => p.split('\\').join('/')

/**
 * 容错读：仓库里有别的进程在同时改文件（`ui/build`、截图脚本、另一个 agent 的清理）。
 * 扫描途中一个文件被删/被替换不该把整个门禁打成崩溃 —— 读不到就当它没提供证据，
 * 真正的问题（文件消失）由「节点集里不存在」这件事本身表达。
 */
function readTextIfPresent(file) {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}
const isFile = (p) => existsSync(p) && statSync(p).isFile()
const isDir = (p) => existsSync(p) && statSync(p).isDirectory()

export function isTestFile(file) {
  return TEST_PATH_RE.test(file) || TEST_FILE_RE.test(file) || TESTKIT_RE.test(file)
}

/** 递归收集源码文件；`dist` / `node_modules` / `.git` 等一律跳过（它们不是「人写的」）。 */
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
    out.push(toPosix(child))
  }
  return out
}

/**
 * `{vue,tsx}` 这种花括号展开。仓库里的 glob 只有这一种组合写法，但展开是通用的。
 */
function expandBraces(pattern) {
  const hit = /\{([^{}]*)\}/.exec(pattern)
  if (!hit) return [pattern]
  const [whole, body] = hit
  const prefix = pattern.slice(0, hit.index)
  const suffix = pattern.slice(hit.index + whole.length)
  return body.split(',').flatMap((part) => expandBraces(prefix + part + suffix))
}

/** glob 转正则：`**` 后紧跟斜杠时可匹配零层目录，与 Vite 的 glob 语义一致。 */
export function globToRegExp(pattern) {
  let out = '^'
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i]
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          out += '(?:.*/)?'
          i += 2
        } else {
          out += '.*'
          i += 1
        }
      } else {
        out += '[^/]*'
      }
      continue
    }
    if (ch === '?') {
      out += '[^/]'
      continue
    }
    out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`${out}$`)
}

/** 建立「包名 → 清单」与别名解析器；dist 导出按同名映射回源码。 */
function createPackageIndex(appRoot) {
  const packages = collectPackageDirs(join(appRoot, studioRel(appRoot, 'packages')))
  const byName = new Map()
  for (const pkg of packages) {
    const manifest = join(pkg.dir, 'package.json')
    if (!isFile(manifest)) continue
    try {
      const parsed = JSON.parse(readFileSync(manifest, 'utf8'))
      if (!parsed.name) continue
      byName.set(parsed.name, {
        dir: toPosix(pkg.dir),
        exports: parsed.exports ?? {},
        published: parsed.private !== true
      })
    } catch {
      // 清单坏了由别的门禁报，这里跳过。
    }
  }
  return byName
}

const SUFFIXES = [
  '',
  '.ts',
  '.tsx',
  '.mts',
  '.mjs',
  '.js',
  '.jsx',
  '.vue',
  '.d.ts',
  '.d.mts',
  '/index.ts',
  '/index.tsx',
  '/index.mts',
  '/index.mjs',
  '/index.js',
  '/index.vue',
  '/index.d.ts',
  '/index.d.mts'
]

/**
 * 把一个候选路径按常见后缀收敛成真实文件；`.js` 说明符优先试同名 `.ts`（源码树没有产物）。
 * 只留声明文件的模块（`palette.mjs` 只有 `palette.d.mts`）返回 `DECLARATION_ONLY`：
 * 它被真实 import 了，但声明文件不是本门禁的节点。
 */
const DECLARATION_ONLY = Symbol('declaration-only')
const DECLARATION_RE = /\.d\.(ts|mts)$/

/**
 * 生成器输出：`backend-ts/generated/` 下的 `*.generated.ts` / `*.bundle.ts`。
 *
 * 干净检出里这些文件不存在（构建前先跑 `bun run bundle:*`），但它们**不是**解析失败：
 * 生成物本来就不进源码树，也不进本门禁的节点集。把它们报成 unresolved 会让门禁依赖
 * 生成步骤先跑，与「生成物不进源码目录」的约束相矛盾；拼错的生成物路径仍由 tsc / build 拦住。
 */
const GENERATED_OUTPUT_RE = /(^|\/)generated\/[^/]*\.(generated|bundle)\.(ts|mts|mjs|js)$/
const isGeneratedOutputPath = (file) => GENERATED_OUTPUT_RE.test(toPosix(file))

function toExistingFile(base, wantSource = false) {
  const found = findFileBySuffix(base, wantSource)
  if (found === null || found === DECLARATION_ONLY) return found
  // 打包工具与 Node 都按**真路径**装载；`ui/node_modules/@zjarlin/x` 是符号链接，
  // 不规范化就会与 `studio/packages/...` 的节点 id 对不上。
  try {
    return toPosix(realpathSync(found))
  } catch {
    return found
  }
}

function findFileBySuffix(base, wantSource = false) {
  if (wantSource && /\.js$/.test(base)) {
    // 源码树没有构建产物：`'./x.js'` 指的是 `x.ts`。
    const asTs = base.replace(/\.js$/, '.ts')
    if (isFile(asTs)) return toPosix(asTs)
  }
  for (const suffix of SUFFIXES) {
    const candidate = base + suffix
    if (isFile(candidate)) return DECLARATION_RE.test(candidate) ? DECLARATION_ONLY : toPosix(candidate)
  }
  if (wantSource) {
    // 只有声明文件的模块：`import type … from '…/x.mjs'` 在 TS 里解析到 `x.d.mts`。
    // 被 import 是真的，但声明文件不是本门禁的节点 —— 返回哨兵而不是「解析失败」。
    const declared = /\.mjs$/.test(base) ? base.replace(/\.mjs$/, '.d.mts') : base.replace(/\.js$/, '.d.ts')
    if (isFile(declared)) return DECLARATION_ONLY
  }
  // 目录：`import '.'` / `import '../..'` 这类（Node 走 package.json 或 index），
  // 目录本身不是节点，但**解析到了**——不能算「解析不到」，否则测试目录整片误报。
  if (isDir(base)) return DECLARATION_ONLY
  return null
}

/**
 * `./dist/x.js` → `frontend/x.ts`。
 *
 * `permission-meta` / `element-picker` / `startup-skeleton` 是可发布包：`exports` 指向
 * `dist/`（构建产物，不在源码树里）。不映射回来，这三个包的所有源码都会变成「零引用」，
 * 而它们其实被 `ui/vite.config.ts` 静态引用 —— 误报比漏报更难查。
 */
function distToSource(pkgDir, target) {
  const posix = toPosix(target)
  if (!posix.includes('/dist/')) return null
  const rel = posix.slice(posix.indexOf('/dist/') + '/dist/'.length).replace(/\.(js|mjs|cjs|d\.ts|ts)$/, '')
  return toExistingFile(`${pkgDir}/frontend/${rel}`, true)
}

/** `exports` 值 → 源码文件：先试 dist 映射，再按后缀收敛；返回源码路径 / `DECLARATION_ONLY` / null。 */
function resolveExport(pkgDir, target) {
  const distSource = distToSource(pkgDir, join(pkgDir, target))
  return distSource !== null ? toExistingFile(distSource, true) : toExistingFile(toPosix(join(pkgDir, target)), true)
}

/** `exports` 里带 `*` 的值（通配导出的目录前缀）。 */
function exportPatternsOf(exports) {
  const out = []
  const push = (value) => {
    if (typeof value === 'string') {
      if (value.includes('*')) out.push(value)
      return
    }
    if (value && typeof value === 'object') for (const nested of Object.values(value)) push(nested)
  }
  push(exports)
  return out
}

function exportTargetsOf(pkgDir, exports) {
  const out = []
  const push = (value) => {
    if (typeof value === 'string') {
      out.push(value)
      return
    }
    if (value && typeof value === 'object') for (const nested of Object.values(value)) push(nested)
  }
  push(exports)
  return out.filter((value) => typeof value === 'string')
}

const DEFAULT_ALIAS_TABLE = DEFAULT_ALIASES.map(([prefix, target]) => [
  prefix,
  toPosix(target),
  prefix.endsWith('/')
])

/**
 * 别名表：**以 `ui/tsconfig.json` 的 `paths` 为准**，`DEFAULT_ALIASES` 只是兜底。
 *
 * 门禁和 `vue-tsc` 必须对同一份说明符给出同一个文件，否则「谁引用了谁」两处会分叉。
 * 实测的分叉：`@scada-kernel/graphics/palette.mjs` 在 `paths` 里指到 `.d.mts`（真实存在），
 * 而 feature-package-check 的别名表按 `frontend/` 前缀 + 后缀试解析拼不出 `.d.mts`。
 *
 * 返回 `{ prefix, target }`，`prefix` 以 `/` 结尾的是通配（`@scada-kernel/*` 的 `*` 已去掉）。
 */
function aliasTableOf(appRoot) {
  const manifest = join(appRoot, 'ui', 'tsconfig.json')
  if (!isFile(manifest)) return DEFAULT_ALIAS_TABLE
  // 用 TypeScript 自己的 `ts.readConfigFile`，不要手写注释剥离：本仓的 `paths` 里有
  // **行尾**注释（`"@scada-3d/*": [...], // 说明`），只剥整行注释的解析器会失败并静默
  // 退化成旧别名表 —— 症状是整片 `@ui-kit/*` 引用失效、ui-kit 的文件全被误报成死代码。
  let paths
  try {
    const ts = cachedTs ??= loadTypeScript(TOOL_ROOT)
    const loaded = ts.readConfigFile(manifest, ts.sys.readFile)
    if (loaded.error) return DEFAULT_ALIAS_TABLE
    paths = loaded.config?.compilerOptions?.paths ?? {}
  } catch {
    return DEFAULT_ALIAS_TABLE
  }

  const entries = []
  for (const [key, values] of Object.entries(paths)) {
    // `"*": ["./node_modules/*", …]` 是**依赖**回退，不是源码别名：把它当通配别名会
    // 让每条 `@zjarlin/xxx` 都先解析到 `ui/node_modules/@zjarlin/xxx` 这个符号链接路径，
    // 与节点集的规范路径永不相等 —— 依赖反而不算被引用（整片误报）。
    if (key === '*' || key.startsWith('./')) continue
    const first = Array.isArray(values) ? values[0] : undefined
    if (typeof first !== 'string') continue
    // `../studio/packages/...` 是相对 `ui/` 的，必须 **resolve**（消掉 `..`）：
    // 留着 `ui/../studio/...` 的串能 existsSync，却和节点集的规范路径永不相等。
    const absolute = resolve(first.startsWith('.') ? join(appRoot, 'ui', first) : join(appRoot, first))
    const wildcard = key.endsWith('*')
    const prefix = wildcard ? key.slice(0, -1) : key
    // 非通配条目是**精确匹配**：`@zjarlin/ui-foundation/types` 只对那一个说明符成立，
    // 不能被当成前缀把 `…/types/schema` 也吃掉（后者走通配键或包清单）。
    entries.push([prefix, toPosix(absolute.replace(/\*$/, '')), wildcard])
  }
  // 长的前缀先试：`@scada/` 与 `@scada-kernel/` 这种同前缀的必须按长度降序。
  return entries.sort((a, b) => b[0].length - a[0].length)
}

/**
 * 建立解析器：相对路径 → 别名 → 工作区包名（走 `exports`）。
 *
 * 返回值 `{ file, inRepo }`：`file` 为 null 且 `inRepo` 为 true 表示「这是仓内说明符但
 * 解析不到」，门禁必须把它报出来，而不是当成第三方依赖跳过。
 */
export function createSpecResolver(appRoot, { packageIndex = createPackageIndex(appRoot), aliasTable = aliasTableOf(appRoot), browser = false } = {}) {
  /** 别名的全部候选（最长前缀在前）：精确键只在完全相等时命中，通配键按前缀切。 */
  const aliasCandidates = (spec) =>
    aliasTable
      .filter(([prefix, , wildcard]) => (wildcard ? spec.startsWith(prefix) : spec === prefix))
      .sort((a, b) => b[0].length - a[0].length)
      .map(([prefix, target]) => target + spec.slice(prefix.length))

  /**
   * 本仓自己的 scope（`@zjarlin`）。
   *
   * 判据从**包索引**现取，不写死：`import '@zjarlin/typo'` 这种说明符如果当成第三方依赖
   * 静默跳过，症状是「目标文件被判死代码」+「拼错的名字没人管」两件事同时静默发生 ——
   * 包刚被删掉时尤其危险：引用它的文件看起来还活着，被引用的文件全死。
   */
  const repoScopes = new Set(
    [...packageIndex.keys()].map((name) => (name.startsWith('@') ? name.split('/')[0] : null)).filter(Boolean)
  )
  const looksInternal = (spec) =>
    repoScopes.has(spec.startsWith('@') ? spec.split('/')[0] : null) || spec.startsWith('@studio/')

  // 浏览器构建会按声明顺序取匹配的条件；默认保留服务端扫描原有的 import/default 口径。
  const exportTarget = (value) => {
    if (typeof value === 'string') return value
    if (!value || typeof value !== 'object') return undefined
    if (!browser) return value.import ?? value.default
    for (const [condition, nested] of Object.entries(value)) {
      if (condition !== 'browser' && condition !== 'import' && condition !== 'default') continue
      const target = exportTarget(nested)
      if (target !== undefined) return target
    }
  }

  const resolveBare = (spec) => {
    const parts = spec.split('/')
    const nameLength = spec.startsWith('@') ? 2 : 1
    const name = parts.slice(0, nameLength).join('/')
    const subpath = parts.length > nameLength ? `./${parts.slice(nameLength).join('/')}` : '.'
    const pkg = packageIndex.get(name)
    if (pkg === undefined) return { file: null, inRepo: false }

    const table = pkg.exports
    const keys = typeof table === 'object' && table !== null ? Object.keys(table) : []
    const exact = typeof table === 'object' && table !== null ? table[subpath] : undefined
    const candidates = []
    if (exact !== undefined) candidates.push(exportTarget(exact))
    // 通配键：按前缀长度降序，模拟 Node 的「最具体匹配优先」。
    const patterns = keys
      .filter((key) => key.includes('*'))
      .sort((a, b) => b.length - a.length)
    for (const key of patterns) {
      const [prefix, suffix = ''] = key.split('*')
      if (!subpath.startsWith(prefix) || !subpath.endsWith(suffix)) continue
      const middle = subpath.slice(prefix.length, subpath.length - suffix.length)
      const target = exportTarget(table[key])
      if (typeof target === 'string') candidates.push(target.replace('*', middle))
    }
    for (const target of candidates) {
      if (typeof target !== 'string') continue
      const file = resolveExport(pkg.dir, target)
      // 声明文件模块（`.d.mts`）：被真实 import 了，但它不是本门禁的节点，也不算解析失败。
      if (file === DECLARATION_ONLY) return { file: null, inRepo: false, asset: true }
      if (file !== null) return { file, inRepo: true }
    }
    return { file: null, inRepo: true }
  }

  return (fromFile, rawSpec) => {
    // Vite 的查询后缀（`?raw` / `?worker&url` / `?url`）不是路径的一部分：剥掉再解析，
    // 否则 `./x.ts?worker&url` 会被当成不存在的文件，worker 目标就变成了「没人引用」。
    const queryAt = rawSpec.indexOf('?')
    const spec = queryAt === -1 ? rawSpec : rawSpec.slice(0, queryAt)
    if (spec.startsWith('node:') || spec.startsWith('bun:')) return { file: null, inRepo: false }
    if (ASSET_RE.test(spec)) return { file: null, inRepo: false, asset: true }

    if (spec.startsWith('.')) {
      const base = resolve(dirname(fromFile), spec)
      const file = toExistingFile(base, true)
      // 干净检出缺 `generated/*.bundle.ts` 是正常状态：生成物不是源码节点，也不算解析失败。
      if (file === null && isGeneratedOutputPath(base)) return { file: null, inRepo: false, asset: true }
      return file === DECLARATION_ONLY ? { file: null, inRepo: false, asset: true } : { file, inRepo: true }
    }

    if (spec.startsWith('/')) {
      const file = toExistingFile(spec, true)
      if (file === null && isGeneratedOutputPath(spec)) return { file: null, inRepo: false, asset: true }
      return file === DECLARATION_ONLY ? { file: null, inRepo: false, asset: true } : { file, inRepo: true }
    }

    // 别名先试（每个候选都按后缀收敛）；拼不出文件就继续走包清单 ——
    // `@zjarlin/ui-foundation/types` 精确键只覆盖 barrel，子路径仍由 `exports` 决定。
    for (const candidate of aliasCandidates(spec)) {
      const file = toExistingFile(candidate, true)
      if (file === DECLARATION_ONLY) return { file: null, inRepo: false, asset: true }
      if (file !== null) return { file, inRepo: true }
    }

    if (looksInternal(spec)) {
      const resolved = resolveBare(spec)
      // 包索引里没有这个名字：说明符本身坏了（拼错 / 包被删），必须报出来。
      return resolved.file === null && resolved.asset !== true ? { file: null, inRepo: true } : resolved
    }
    if (spec.startsWith('@') || /^[a-z][\w.-]*(\/|$)/.test(spec)) return resolveBare(spec)
    return { file: null, inRepo: false }
  }
}

/** 静态 import / export-from 说明符（AST，注释里的同名文本不算）。 */
function staticSpecsOf(ts, appRoot, file, text) {
  const kind = file.endsWith('.tsx') ? 'tsx' : 'ts'
  if (!file.endsWith('.vue')) return readImports(appRoot, text, { file, ts, kind })

  const out = []
  for (const block of readScriptBlocks(text)) {
    out.push(...readImports(appRoot, block.code, { file, line: block.line, ts }))
  }
  return out
}

/** 动态 import / require / import.meta.glob。 */
function dynamicSpecsOf(ts, file, text) {
  const kind = file.endsWith('.vue') ? 'ts' : file.endsWith('.tsx') ? 'tsx' : 'ts'
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind === 'tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const imports = []
  const globs = []
  const literals = []
  const visit = (node) => {
    if (ts.isStringLiteralLike(node)) {
      literals.push(node.text)
    }
    // `new URL('./x.worker.mjs', import.meta.url)`：Worker / wasm / 资源的装载写法，
    // 没有 import 语句，但删掉目标就是运行期 404。
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'URL') {
      const [first, second] = node.arguments ?? []
      if (
        first &&
        second &&
        ts.isStringLiteralLike(first) &&
        ts.isPropertyAccessExpression(second) &&
        ts.isMetaProperty(second.expression) &&
        second.name.text === 'url'
      ) {
        imports.push(first.text)
      }
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      const first = node.arguments[0]
      if (callee.kind === ts.SyntaxKind.ImportKeyword) {
        if (first && ts.isStringLiteralLike(first)) imports.push(first.text)
      } else if (ts.isIdentifier(callee) && callee.text === 'require') {
        if (first && ts.isStringLiteralLike(first)) imports.push(first.text)
      } else if (
        ts.isPropertyAccessExpression(callee) &&
        ts.isMetaProperty(callee.expression) &&
        callee.name.text === 'glob' &&
        first
      ) {
        if (ts.isStringLiteralLike(first)) globs.push(first.text)
        else if (ts.isArrayLiteralExpression(first)) {
          for (const element of first.elements) if (ts.isStringLiteralLike(element)) globs.push(element.text)
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return { imports, globs, literals }
}

/**
 * 把 glob 说明符收敛成「相对仓库根的 posix 绝对模式」。
 *
 * 相对模式从引用它的文件所在目录解析；别名模式（`@scada-resource/...`）走同一张别名表。
 * 返回 null 表示这是第三方包的 glob（不在本次分析范围内）。
 */
function globPatternOf(appRoot, aliasTable, fromFile, pattern) {
  const magic = pattern.search(/[*?[{]/)
  const staticPart = magic === -1 ? pattern : pattern.slice(0, magic)
  const slash = staticPart.lastIndexOf('/')
  const base = slash === -1 ? '.' : staticPart.slice(0, slash)
  const tail = slash === -1 ? pattern : pattern.slice(slash)

  if (base === '.' || base.startsWith('.')) {
    return toPosix(resolve(dirname(fromFile), `${base}${tail}`))
  }

  const hit = aliasTable
    .filter(([prefix, , wildcard]) => (wildcard ? base.startsWith(prefix) : base === prefix))
    .sort((a, b) => b[0].length - a[0].length)[0]
  if (hit === undefined) return null
  return toPosix(join(hit[1], base.slice(hit[0].length), tail))
}

/**
 * 展开 glob：只返回节点集里的源码文件。
 *
 * 模式与文件名都按**仓库根相对**的 posix 串比较 —— 一边绝对、一边相对会让每条 glob
 * 都匹配不到，于是整批页面文件被报成死代码（这是本门禁最容易犯的方向性错误）。
 */
function expandGlob(appRoot, aliasTable, fromFile, pattern, nodeSet) {
  const expanded = new Set()
  for (const variant of expandBraces(pattern)) {
    const full = globPatternOf(appRoot, aliasTable, fromFile, variant)
    if (full === null) continue
    const regex = globToRegExp(full)
    const staticPart = full.slice(0, full.search(/[*?[{]/))
    const base = staticPart.slice(0, staticPart.lastIndexOf('/'))
    for (const file of walkSources(base)) {
      if (regex.test(file) && nodeSet.has(file)) expanded.add(file)
    }
  }
  return [...expanded]
}

/**
 * 页面包的约定发现。
 *
 * `@zjarlin/permission-meta` 的 `page-catalog-plugin` 对「装了依赖、有 `frontend/views`
 * 但没写 `pages.ts`」的包**在构建期生成**一条内联 glob（`frontend/views` 下的 vue/tsx）。
 * 这条 glob 不在任何源码文件里，纯看 import 边会把整批页面判成死代码。
 *
 * 这里按同一判据（宿主 `package.json` 的 dependencies + 页面目录存在）把页面目录下的
 * 页面文件标成可达，与插件的 `PAGE_VIEWS_DIRS` 保持一致：`src/views` 是历史布局。
 */
function seedPagePackages(appRoot, packageIndex, nodes, seeds) {
  const manifestPath = join(appRoot, 'ui', 'package.json')
  if (!isFile(manifestPath)) return
  let dependencies = {}
  try {
    dependencies = JSON.parse(readFileSync(manifestPath, 'utf8')).dependencies ?? {}
  } catch {
    return
  }
  for (const name of Object.keys(dependencies)) {
    const pkg = packageIndex.get(name)
    if (pkg === undefined) continue
    const views = ['frontend/views', 'src/views'].find((dir) => isDir(join(pkg.dir, dir)))
    if (views === undefined) continue
    const base = toPosix(join(pkg.dir, views))
    for (const file of nodes) {
      if (!file.startsWith(`${base}/`)) continue
      // 插件只装载 `{vue,tsx}`；其余文件（消息表、纯函数）仍要靠 import 边证明自己活着。
      if (/\.(vue|tsx)$/.test(file)) seeds.add(file)
    }
  }
}

/**
 * 路径字符串 → 仓库源码文件。
 *
 * 只认**带扩展名的源码路径**（`…/X.vue`、`…/x.mjs`），且必须真的落在节点集里：
 * 宽松地接受任意字符串会让「注释里提到某个文件名」也算引用，门禁就失去意义
 * （仓库里这类反例注释很多，`readImports` 用 AST 也正是为了避开它们）。
 */
function filesOfPathLiteral(appRoot, fromFile, literal, nodes) {
  if (literal.length > 512 || literal.includes('\n')) return []
  const value = literal.split('?')[0]
  if (!/\.(ts|tsx|mts|mjs|vue)$/.test(value)) return []
  const candidates = []
  if (value.startsWith('/') || value.startsWith('./') || value.startsWith('../')) {
    candidates.push(resolve(dirname(fromFile), value))
  }
  // 相对仓库根写死的路径（`studio/packages/...`）：两种检出形态都要试。
  candidates.push(join(appRoot, value))
  if (value.startsWith('studio/')) candidates.push(join(appRoot, value.slice('studio/'.length)))
  const found = []
  for (const candidate of candidates) {
    const posix = toPosix(candidate)
    const normalized = nodes.has(posix) ? posix : toPosix(realpathSyncSafe(posix))
    if (nodes.has(normalized)) found.push(normalized)
  }
  return found
}

function realpathSyncSafe(file) {
  try {
    return realpathSync(file)
  } catch {
    return file
  }
}

function entryReason(appRoot, file) {
  const rel = toPosix(relative(appRoot, file))
  for (const [pattern, reason] of ENTRY_PATTERNS) if (pattern.test(rel)) return reason
  return null
}

/**
 * 只适用于**宿主检出**（`ui/` + `backend-ts/` 与 `studio/` 同在一个仓库根）。
 *
 * 判据是「消费者在不在」，不是「包在不在」。这个门禁回答的是「包里的文件有没有生产
 * 消费者吗」—— 而**消费者几乎全在宿主**（`ui/src/**`、`ui/vite.config.ts`、
 * `backend-ts/src/**`、页面包的 `views/` 目录、宿主 `package.json` 的 dependencies）。
 * 在 studio 单独检出（GitHub Actions 的 zjarlin/studio 仓库）里跑，这四类证据一个都不在，
 * 结果是 80 个活文件全被判死 —— 误报不会让门禁变严，只会让人照着报告删真代码。
 *
 * 所以单独检出时**响亮报错并给出可用入口**，而不是静默绿灯（也不是给一堆假死代码）。
 */
function assertHostCheckout(root) {
  const missing = []
  if (!isFile(join(root, 'ui', 'package.json'))) missing.push('ui/package.json')
  if (!isFile(join(root, 'backend-ts', 'package.json'))) missing.push('backend-ts/package.json')
  if (missing.length === 0) return
  throw new Error(
    `[${CHECK_NAME}] ${root} 不是宿主检出（缺 ${missing.join('、')}）：死代码判据的消费者几乎全在 ui/ 与 backend-ts/，` +
      'studio 单独检出时无法判定可达性。请在应用仓库根跑 `node studio/scripts/dead-code-check/cli.mjs`，' +
      '或在宿主仓的 TeamCity 前端流水线里跑。'
  )
}

export function checkDeadCode(appRoot, options = {}) {
  const root = resolve(appRoot)
  if (options.allowNonHostCheckout !== true) assertHostCheckout(root)
  const ts = options.ts ?? (cachedTs ??= loadTypeScript(TOOL_ROOT))

  const nodeRootAbs = nodeRoots(root).map((p) => toPosix(join(root, p)))
  const referenceRootAbs = referenceRoots(root).map((p) => toPosix(join(root, p)))

  const referenceFiles = [...new Set(referenceRootAbs.flatMap((dir) => walkSources(dir)))]
  if (referenceFiles.length === 0) {
    throw new Error(`[${CHECK_NAME}] ${root} 下扫描根为空：${referenceRootAbs.join(', ')}（写在错误的位置等于门禁空转）`)
  }

  const inNodeRoot = (file) => nodeRootAbs.some((dir) => file.startsWith(`${dir}/`))
  const isNode = (file) =>
    inNodeRoot(file) && !isTestFile(file) && !NON_NODE_DIR_RE.test(toPosix(relative(root, file)))

  const nodes = new Set(referenceFiles.filter(isNode))
  if (nodes.size === 0) throw new Error(`[${CHECK_NAME}] ${root} 下没有任何节点文件，分析不可信`)

  const packageIndex = createPackageIndex(root)
  const aliasTable = aliasTableOf(root)
  const resolveSpec = createSpecResolver(root, { packageIndex, aliasTable })
  const edges = new Map()
  const testRefs = new Map()
  const unresolved = []

  const link = (from, to, { test = false, line = null } = {}) => {
    if (to === from) return
    if (!edges.has(from)) edges.set(from, new Set())
    edges.get(from).add(to)
    if (test && nodes.has(to)) {
      if (!testRefs.has(to)) testRefs.set(to, [])
      const refs = testRefs.get(to)
      const source = toPosix(relative(root, from))
      // 同一处引用只记一笔。两条采集途径会命中同一个字符串：静态/动态 import 语句按
      // 「说明符」记一次（带行号），字面量遍历又把它当普通字符串记一次（`line: null`）。
      // 所以 `null` 行号要对同文件的**任意**行号认作重复；反过来，同一文件两行各 import
      // 一次是两处引用，仍然记两笔。
      const duplicate = refs.some(
        (ref) => ref.from === source && (ref.line === line || ref.line === null || line === null)
      )
      if (!duplicate) refs.push({ from: source, line })
    }
  }

  for (const file of referenceFiles) {
    const text = readTextIfPresent(file)
    const test = isTestFile(file)
    const staticSpecs = staticSpecsOf(ts, root, file, text)
    const { imports: dynamicSpecs, globs, literals } = dynamicSpecsOf(ts, file, text)

    const specEntries = [...staticSpecs, ...dynamicSpecs.map((value) => ({ spec: value, line: null }))]
    for (const spec of specEntries) {
      const { file: target, inRepo, asset } = resolveSpec(file, spec.spec)
      if (target !== null) {
        link(file, target, { test, line: spec.line })
        continue
      }
      // 只报**生产源码**里的解析失败：测试与示例工程会故意指向构建产物、沙箱目录
      // （`ui/node_modules/typescript/lib/...`、`proof/.dist`），那些不是应用依赖图的一部分。
      if (inRepo && !asset && nodes.has(file) && !test) {
        unresolved.push({ from: toPosix(relative(root, file)), spec: spec.spec, line: spec.line })
      }
    }

    for (const pattern of globs) {
      for (const target of expandGlob(root, aliasTable, file, pattern, nodes)) link(file, target, { test })
    }

    // 按**路径字符串**引用：符号编译器与素材清单直接读 `studio/packages/.../X.vue` 这类字面量
    // （`studio/scripts/page-symbols/compile-adapter.mjs`）。这不是 import，但删掉目标会让脚本
    // 运行期 ENOENT —— 与 import 一样是真实引用。
    //
    // 不要在这里顺手跳过「import 语句自己的说明符」：那个判断是位置无关的，一旦某条
    // `import` 解析不到（比如拼错），同一段文本里的相对路径还会被当成路径字面量再认一遍。
    // 去重放在 `link()` 里按「同一个源文件 + 同一个目标」判定，两条采集途径天然收敛成一笔。
    for (const literal of literals) {
      for (const target of filesOfPathLiteral(root, file, literal, nodes)) link(file, target, { test })
    }
  }

  const seeds = new Set()
  const seedExport = (pkg, key) => {
    const target = pkg.exports?.[key]
    if (target === undefined) return
    const value = typeof target === 'string' ? target : target?.import ?? target?.default
    if (typeof value !== 'string') return
    const file = resolveExport(pkg.dir, value)
    // 解析不到说明清单坏了（`boundaries.mjs` 会单独报），这里不重复报。
    if (typeof file === 'string' && nodes.has(file)) seeds.add(file)
  }
  for (const pkg of packageIndex.values()) {
    // 装载契约子路径（`./di` / `./controllers` / …）：消费者是生成器与 Vite 插件，
    // 源码树里找不到 import —— 清单键本身就是契约。
    for (const key of ENTRY_EXPORTS.keys()) seedExport(pkg, key)
    // `exports` 的**字面**目标同样是 API 面：外部消费者（含发布用例里的
    // `packed-consumer.mjs`）按子路径 import，源码树里没有对应的 import 语句。
    // 通配目标（`./backend/*`）见下面的 `seedExportPatterns`。
    for (const key of Object.keys(pkg.exports ?? {})) {
      if (key.includes('*')) continue
      seedExport(pkg, key)
    }
  }
  // 通配导出把整个目录声明成公开面：`./backend/*` → `backend/local.ts` 这类文件
  // 由 npm 消费者按子路径引用，仓内没人 import 是正常的（`packed-types.ts` 正是
  // 用「只看打包产物 + 公开子路径」的方式验收它们）。
  for (const pkg of packageIndex.values()) {
    for (const target of exportPatternsOf(pkg.exports)) {
      // 边界靠 glob 语义本身表达，不要手写「前缀 + 有没有斜杠」：值可能是 `./backend/*`
      // （只覆盖直属文件），也可能是 `frontend/messages/*`（`*` 后面不带后缀），还可能是
      // `./backend/*.ts`（带后缀）。手写前缀比较在三者里必错一种，而错法是「整片误报死」。
      const regex = globToRegExp(toPosix(join(pkg.dir, target)))
      for (const file of nodes) if (regex.test(file)) seeds.add(file)
    }
  }
  // 结构性入口 + 外部（非节点）文件对节点的引用。
  for (const file of nodes) if (entryReason(root, file) !== null) seeds.add(file)
  // 页面包：由 permission-meta 插件在构建期内联 glob 的页面文件。
  seedPagePackages(root, packageIndex, nodes, seeds)
  for (const [from, targets] of edges) {
    if (nodes.has(from) || isTestFile(from)) continue
    for (const target of targets) seeds.add(target)
  }

  const live = new Set(seeds)
  const queue = [...seeds]
  while (queue.length > 0) {
    const current = queue.pop()
    for (const next of edges.get(current) ?? []) {
      if (live.has(next)) continue
      live.add(next)
      queue.push(next)
    }
  }

  const dead = [...nodes]
    .filter((file) => !live.has(file))
    .map((file) => ({
      file: toPosix(relative(root, file)),
      testRefs: testRefs.get(file) ?? []
    }))
    .sort((a, b) => a.file.localeCompare(b.file))


  const unresolvedUnique = []
  const seenUnresolved = new Set()
  for (const item of unresolved) {
    const key = `${item.from}\u0000${item.spec}`
    if (seenUnresolved.has(key)) continue
    seenUnresolved.add(key)
    unresolvedUnique.push(item)
  }

  return {
    nodes: nodes.size,
    reachable: live.size,
    dead,
    unresolved: unresolvedUnique,
    entrySeeds: [...seeds].map((file) => ({ file: toPosix(relative(root, file)), reason: entryReason(root, file) }))
  }
}

/** 把结果渲染成可读的报错文本；CLI 与测试共用，避免两处文案分叉。 */
export function formatProblems(result) {
  const lines = []
  if (result.unresolved.length > 0) {
    lines.push(`仓内说明符解析不到 ${result.unresolved.length} 处（分析不可信，先修解析再谈死代码）：`)
    for (const item of result.unresolved) {
      lines.push(`  - ${item.from}${item.line === null ? '' : `:${item.line}`} → ${item.spec}`)
    }
  }
  if (result.dead.length > 0) {
    lines.push(`零生产引用文件 ${result.dead.length} 个（测试引用不算引用）：`)
    for (const item of result.dead) {
      const only = item.testRefs.length === 0 ? '完全没人引用' : `只有 ${item.testRefs.length} 处测试引用`
      lines.push(`  - ${item.file}（${only}）`)
      for (const ref of item.testRefs.slice(0, 3)) lines.push(`      ← ${ref.from}${ref.line === null ? '' : `:${ref.line}`}`)
    }
    lines.push('处理方式：删掉它（连同只测它的测试）。确实由约定路径装载的入口，请把**结构**登记进 index.mjs 的 ENTRY_PATTERNS 并写明谁按什么路径启动它。')
  }
  return lines.join('\n')
}
