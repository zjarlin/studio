// 功能包的**包级**边界门禁：清单契约、跨包相对引用、伸手进别人 `frontend/*`、包级成环。
//
// 为什么单列一个文件：`index.mjs` 只管「带 `src/views` 的页面包」——它是靠页面锚点与
// `pages.ts` 认包的。组态这次拆出来的 11 个能力包里有 6 个完全没有页面（kernel / host /
// widgets / fbd / cad / editor / agent / flow），页面规则一条都不会看它们，于是最容易坏的
// 三件事都没人管：
//
//   1. 清单漂移：`exports` 指向一个已经改名的文件、`./frontend/*` 被删、有人图省事写了
//      `dependencies`（装一个包就会把它兄弟再装一遍，版本裂开）。
//   2. 跨包相对路径：`../../scada-kernel/frontend/graphics/scene.mjs`。文件一搬就断，
//      而 `vue-tsc` 只报「找不到模块」，没人知道该连到哪个包。
//   3. 伸手进别人 `frontend/*`：`@scada-kernel/frontend/graphics/scene.mjs` 绕过包导出的
//      `"." / "./scene"`，等于把「包边界」退回成目录约定——改内部文件名就对外破坏。
//
// 第四条是包级成环（`scada-editor → scada-agent → scada-editor`）：成环之后两个包谁也不能
// 单独发布、单独测试，「装一个依赖就完备」直接失效，而且 `pnpm install` 只是建软链，
// 构建期看不出来。这里用 Tarjan 在同一张图上判定，把平台包也作为节点一起算，
// 这样「功能包 → 平台包 → 功能包」这种间接环也能抓到。
//
// 判据都是静态的、可复现的：只读文件，不装依赖、不构建。浏览器侧「包真的进了产物」由
// `ui/scripts/verify-scada-feature-packages.mjs` 在 182 上断言。
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { DEFAULT_ALIASES } from './aliases.mjs'
import { SCADA_PACKAGES } from './scada-packages.mjs'

const SOURCE_RE = /\.(vue|ts|tsx|mjs|js|mts)$/
// 资源引用：`.vue` 的 `<style src>` / `<script src>` / `<template src>` 与 `.css` 的 `@import`
// 不是 JS import，但**同样会真的去读文件**——写错就是构建期 ENOENT，而且 `vue-tsc` 看不见。
// 这里必须单列：拆包时 `scada-widgets` 的 4 个页面控件就是靠这条漏网进了 182 构建才炸。
const ASSET_RE = /\.(css|scss|sass|less|styl)$/
const TEMPLATE_REF_RE = /<(?:style|script|template)\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*>/g
const CSS_IMPORT_RE = /@import\s+(?:url\()?\s*["']([^"']+)["']/g
// 测试与示例夹具：`node --test` 没有别名表，跨包只能写相对路径；它们也不进产物、
// 不进包导出，所以对它们放宽「跨包相对」与「深层 src」两条，但仍要求解析到的文件
// 落在对方的 `src/` 内（不许从测试里摸对方的 package.json / 页面清单 / 夹具）。
const TEST_RE = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[a-z]+$/
const SKIP_DIRS = new Set(['node_modules', 'dist', 'examples'])
const IMPORT_RE = /(?:from\s+|import\s*\(\s*|require\(\s*|require\.resolve\(\s*|import\s+)['"]([^'"]+)['"]/g
const RESOLVE_SUFFIXES = [
  '', '.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json', '.d.ts', '.d.mts', '.vue', '.css',
  '.scss', '.sass', '.less', '.styl', '.html',
  '/index.ts', '/index.tsx', '/index.mjs', '/index.js', '/index.vue', '/index.d.ts'
]

/**
 * 包源码目录：功能包布局是 `frontend/`（包根只有 shared / backend / frontend），
 * 历史布局是 `src/`。包级边界必须按实际存在的那个算，否则改布局后扫描根变空、
 * 门禁静默全绿。
 */
const SOURCE_DIRS = ['frontend', 'src']
export function sourceDirOf(pkgDir) {
  for (const dir of SOURCE_DIRS) {
    if (existsSync(join(pkgDir, dir))) return dir
  }
  return null
}

const toPosix = (p) => p.split('\\').join('/')
const isTestFile = (file) => TEST_RE.test(toPosix(file))
const lineAt = (text, index) => text.slice(0, index).split('\n').length

function walk(dir, acc = []) {
  if (!existsSync(dir)) return acc
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const p = join(dir, entry.name)
    if (entry.isDirectory()) walk(p, acc)
    else acc.push(p)
  }
  return acc
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** 按 Vite / Node 的顺序补后缀，找不到就返回 null（由调用方决定是报错还是跳过）。 */
function resolveFile(base) {
  const clean = base.split('?')[0]
  if (/\.js$/.test(clean)) {
    const asTs = clean.replace(/\.js$/, '.ts')
    if (existsSync(asTs) && statSync(asTs).isFile()) return toPosix(asTs)
  }
  for (const suffix of RESOLVE_SUFFIXES) {
    const candidate = clean + suffix
    if (existsSync(candidate) && statSync(candidate).isFile()) return toPosix(candidate)
  }
  return null
}

/**
 * 收集一个文件里所有「会去读盘」的引用。
 *
 * 两类来源形状不同但**语义相同**，必须走同一套解析与同一条报错：
 *   - JS / TS / Vue 脚本里的 `import` / `require`；
 *   - `.vue` 的 `<style src>` `<script src>` `<template src>` 与 `.css` 的 `@import`。
 * 后者不是 JS import，但写错同样是构建期 ENOENT（`vite:vue` 直接 readFileSync 抛错），
 * 而 `vue-tsc` / 静态 import 扫描都看不见——必须单独收。
 *
 * @returns {{spec: string, index: number, asset: boolean}[]} `asset: true` 表示来自模板/样式引用
 */
function collectSpecs(file, text) {
  const out = []
  const isTemplate = file.endsWith('.vue')
  const isStyle = ASSET_RE.test(file)
  if (!isStyle) {
    IMPORT_RE.lastIndex = 0
    let match
    while ((match = IMPORT_RE.exec(text))) out.push({ spec: match[1], index: match.index, asset: false })
  }
  for (const [re, enabled] of [[TEMPLATE_REF_RE, isTemplate], [CSS_IMPORT_RE, isStyle]]) {
    if (!enabled) continue
    re.lastIndex = 0
    let match
    while ((match = re.exec(text))) out.push({ spec: match[1], index: match.index, asset: true })
  }
  return out.sort((a, b) => a.index - b.index)
}

/**
 * 别名表 → [前缀, 包键]，包键形如 `biz/scada-kernel`。
 * 只保留指向 `studio/packages/<桶>/<包>/` 的条目：指向单文件的别名（`@zjarlin/online-openapi-ui`）
 * 也映射到该文件所在的包，否则「用了平台包却没声明」这条会漏。
 */
function aliasTable(appRoot, aliases) {
  const out = []
  for (const [prefix, target] of aliases) {
    const abs = toPosix(isAbsolute(target) ? target : join(appRoot, target))
    const hit = /\/studio\/packages\/([^/]+)\/([^/]+)\//.exec(`${abs}/`)
    if (!hit) continue
    out.push([prefix, `${hit[1]}/${hit[2]}`])
  }
  // 前缀相同的必须长的在前，否则 `@scada/` 会把 `@scada-kernel/` 吃掉。
  return out.sort((a, b) => b[0].length - a[0].length)
}

/**
 * 包级边界检查。
 * @param {string} appRoot 应用仓库根（含 `studio/`）
 * @param {{ packages?: {dir:string,name:string}[], aliases?: [string,string][] }} [options]
 */
export function checkPackageBoundaries(appRoot, options = {}) {
  const problems = []
  const packages = options.packages ?? SCADA_PACKAGES
  const aliases = aliasTable(appRoot, options.aliases ?? DEFAULT_ALIASES)
  const packagesRoot = join(appRoot, 'studio', 'packages')
  if (!existsSync(packagesRoot)) return { problems: [`找不到包目录：${toPosix(relative(appRoot, packagesRoot))}`], packages: 0, edges: 0 }

  const byKey = new Map()
  for (const entry of packages) {
    // `entry.dir` 已经是相对 `studio/packages` 的键（`biz/scada-kernel`），与
    // `scripts/feature-package-check/scada-packages.mjs` 的布局表一致。
    const dir = join(packagesRoot, entry.dir)
    const manifest = existsSync(join(dir, 'package.json')) ? readJson(join(dir, 'package.json')) : null
    // `key` 保留相对键（`biz/scada-kernel`），`dir` 换成绝对目录：两者用途不同，
    // 混用会让「自己引用自己」被判成跨包（相对路径里同一个包出现两次）。
    byKey.set(entry.dir, { ...entry, key: entry.dir, dir, manifest })
  }

  // —— 第一条：包清单契约 ——
  // 12 个包必须长得一样，因为宿主的接线脚本（`ui/package.json` 的 `file:` 依赖、
  // `prepare:page-catalog` 的 `--filter` 列表）是机械展开的：少一个字段就要多一处人工分支。
  for (const pkg of byKey.values()) {
    const where = pkg.key
    if (!pkg.manifest) {
      problems.push(`${where}：缺少 package.json，或不是合法 JSON。`)
      continue
    }
    const m = pkg.manifest
    if (m.name !== pkg.name) problems.push(`${where}：package.json 的 name 是 \`${m.name ?? '(缺失)'}\`，应为 \`${pkg.name}\`。`)
    if (m.private !== true) problems.push(`${where}（${pkg.name}）：必须写 \`"private": true\`，功能包不发布到 registry。`)
    if (m.type !== 'module') problems.push(`${where}（${pkg.name}）：必须写 \`"type": "module"\`，源码以 ESM 直出。`)
    if (typeof m.version !== 'string' || !m.version) problems.push(`${where}（${pkg.name}）：缺少 version。`)
    if (typeof m.description !== 'string' || !m.description.trim()) {
      problems.push(`${where}（${pkg.name}）：缺少 description（写清楚这个包负责什么、明确不负责什么）。`)
    } else if (!/[\u4e00-\u9fa5]/.test(m.description)) {
      problems.push(`${where}（${pkg.name}）：description 用中文写，与其余功能包保持一致。`)
    }

    const exportsMap = m.exports
    if (!exportsMap || typeof exportsMap !== 'object' || Array.isArray(exportsMap)) {
      problems.push(`${where}（${pkg.name}）：缺少 exports 表；至少要导出 \`"."\` 与 \`"./<源码目录>/*"\`。`)
    } else {
      if (!Object.hasOwn(exportsMap, '.')) {
        problems.push(`${where}（${pkg.name}）：exports 缺少 \`"."\` 入口——别的包与宿主只能靠它引用。`)
      }
      // 宿主脚本按源码路径直引，必须有一条通配到包源码目录；目录名随布局（frontend / src）。
      const sourceDir = sourceDirOf(pkg.dir) ?? 'frontend'
      if (exportsMap[`./${sourceDir}/*`] !== `./${sourceDir}/*`) {
        problems.push(
          `${where}（${pkg.name}）：exports 必须有 \`"./${sourceDir}/*": "./${sourceDir}/*"\`（宿主脚本按源码路径直引）。`
        )
      }
      for (const [key, value] of Object.entries(exportsMap)) {
        if (typeof value !== 'string' || value.includes('*')) continue
        if (!existsSync(join(pkg.dir, value))) {
          problems.push(`${where}（${pkg.name}）：\`exports["${key}"]\` 指向 \`${value}\`，但文件不存在（改名后忘了同步）。`)
        }
      }
    }

    // 只写 peerDependencies：功能包不自己装依赖，避免同一份 vue / element-plus 出现两套实例。
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'bundledDependencies']) {
      const value = m[field]
      if (value && typeof value === 'object' && Object.keys(value).length) {
        problems.push(
          `${where}（${pkg.name}）：只允许 \`peerDependencies\`，但写了 ${field}（${Object.keys(value).join('、')}）。` +
            `功能包由宿主提供运行时依赖，自己声明安装会造出第二份 vue / element-plus。`
        )
      }
    }
    for (const [name, version] of Object.entries(m.peerDependencies ?? {})) {
      if (!name.startsWith('@zjarlin/')) continue
      if (version !== 'workspace:*') {
        problems.push(`${where}（${pkg.name}）：仓库内依赖 \`${name}\` 必须写 \`workspace:*\`（当前 ${version}）。`)
      }
    }
  }

  // —— 第二/三条：扫源码，收跨包引用与深层 src ——
  const edges = new Map() // `${from} -> ${to}` → 次数
  const knownKeys = new Set([...byKey.keys()])
  // 名称 → 包键。平台包（`@zjarlin/canvas-kernel`、`@zjarlin/ui-kit`…）不在 `packages` 名单里，
  // 但它们是包图的节点：按名字引用时必须能找到，否则间接环与「用了平台包没声明」都会漏。
  const keyByName = new Map()
  for (const entry of byKey.values()) keyByName.set(entry.manifest?.name ?? entry.name, entry.key)
  for (const bucket of readdirSync(packagesRoot, { withFileTypes: true })) {
    if (!bucket.isDirectory()) continue
    for (const entry of readdirSync(join(packagesRoot, bucket.name), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const file = join(packagesRoot, bucket.name, entry.name, 'package.json')
      if (!existsSync(file)) continue
      const manifest = readJson(file)
      if (manifest?.name) keyByName.set(manifest.name, `${bucket.name}/${entry.name}`)
    }
  }
  // 平台包（canvas-kernel / ui-kit / page-agent …）也进图：间接环要走它们才看得出来。
  for (const [, key] of aliases) knownKeys.add(key)

  const packagesRootPosix = `${toPosix(packagesRoot)}/`
  const keyOfFile = (file) => {
    const posix = toPosix(file)
    if (!posix.startsWith(packagesRootPosix)) return null
    const parts = posix.slice(packagesRootPosix.length).split('/')
    return parts.length >= 3 ? `${parts[0]}/${parts[1]}` : null
  }

  const manifestOf = (key) => {
    const cached = byKey.get(key)
    if (cached) return cached.manifest
    const file = join(packagesRoot, key, 'package.json')
    return existsSync(file) ? readJson(file) : null
  }

  /**
   * `rest`（包名之后的部分，如 `/frontend/vue`）是否是对方清单里的**具名**导出键。
   *
   * 只看非通配键：`"./frontend/*"` 这种通配等于「整目录都是公开 API」，
   * 那正是这条规则要拒绝的「目录即边界」。带扩展名的写法（`…/vue.ts`）按无扩展名再查一次，
   * 让 `allowImportingTsExtensions` 下的显式后缀写法也走同一条判定。
   */
  const isNamedExport = (manifest, rest) => {
    const exportsMap = manifest?.exports
    if (!exportsMap || typeof exportsMap !== 'object') return false
    const candidates = new Set()
    const add = (spec) => {
      if (!spec) return
      const key = spec.startsWith('/') ? `.${spec}` : `./${spec}`
      candidates.add(key)
      candidates.add(key.replace(/\.(ts|mts|tsx|js|mjs)$/, ''))
    }
    add(rest)
    for (const key of [...candidates]) candidates.add(key.replace(/\/(index)$/, ''))
    for (const key of candidates) {
      const value = exportsMap[key]
      if (typeof value !== 'string' || value.includes('*')) continue
      return true
    }
    return false
  }

  // 扫描队列：先扫本次判定名单里的功能包；一旦某条引用指向名单外的包（平台包
  // `canvas-kernel` / `ui-kit` / `page-agent`…），就把它也加进队列——只收它的边，
  // 不对它报问题（那是平台包自己的门禁范围）。这样「功能包 → 平台包 → 功能包」
  // 这种间接环才看得见，否则只查名单内会漏。
  const queue = [...byKey.keys()]
  const scanned = new Set()
  const pending = new Set(queue)
  // 平台包一旦被发现就入队：边必须成对收齐，否则图是半个的，Tarjan 判不出环。
  const discover = (key) => {
    if (!key || scanned.has(key) || pending.has(key)) return
    if (!existsSync(join(packagesRoot, key, 'package.json'))) return
    pending.add(key)
    queue.push(key)
  }

  while (queue.length) {
    const key = queue.shift()
    pending.delete(key)
    if (scanned.has(key)) continue
    scanned.add(key)
    // 只对名单内的包报问题：平台包的清单/相对引用归它自己的门禁，这里只看它的依赖方向。
    const report = byKey.has(key)
    const pkgDir = join(packagesRoot, key)
    const sourceDir = sourceDirOf(pkgDir)
    const files = sourceDir ? [...walk(join(pkgDir, sourceDir))] : []
    // 包根文件（`pages.ts` 等）也扫：它们同样参与依赖方向。
    if (existsSync(pkgDir)) {
      for (const entry of readdirSync(pkgDir, { withFileTypes: true })) {
        if (entry.isFile() && /\.(ts|mjs)$/.test(entry.name)) files.push(join(pkgDir, entry.name))
      }
    }

    for (const file of files) {
      // 纯样式文件（`.css` / `.scss`）只收 `@import`，不收 JS import；`.vue` 两者都收。
      if (!SOURCE_RE.test(file) && !ASSET_RE.test(file)) continue
      const text = readFileSync(file, 'utf8')
      const where = `${toPosix(relative(appRoot, file))}`
      const test = isTestFile(file)
      for (const { spec, index, asset } of collectSpecs(file, text)) {
        if (!spec || (/^[a-z]+:/i.test(spec) && !spec.startsWith('node:'))) continue
        if (spec.endsWith('?worker&url') || spec.endsWith('?url') || spec.endsWith('?raw')) continue
        const at = `${where}:${lineAt(text, index)}`

        if (spec.startsWith('.')) {
          const target = resolveFile(resolve(dirname(file), spec))
          if (!target) {
            // 悬空**普通 import** 由 index.mjs 的第六条覆盖（只覆盖页面包），这里不重复报；
            // 但悬空的模板/样式引用必须在这里报：页面包门禁根本不看 `.vue` 的 `<style src>`，
            // 而它会在构建期直接炸（`vite:vue` 自作主张 readFileSync），`vue-tsc` 也不报。
            if (!asset || !report) continue
            problems.push(
              `${at} -> ${spec}（模板/样式引用解析不到文件）：` +
                `\`<style src>\` / \`<script src>\` / \`<template src>\` / \`@import\` 会在构建期真的读这个路径，` +
                `缺文件就是 \`ENOENT\`。按拆分后的目录改相对路径，或改用包名/别名（如 \`@scada-kernel/graphics/…\`）。`
            )
            continue
          }
          const owner = keyOfFile(target)
          if (!owner) {
            if (!report) continue
            // 解析到了 studio/packages 之外（后端资源目录、宿主 ui/…）：跨仓库相对路径。
            problems.push(
              `${at} -> ${spec}（跨仓库相对路径，目标 ${toPosix(relative(appRoot, target))}）：` +
                `只能走包名、别名或宿主注入的端口。相对路径把两个仓库的目录布局写死，` +
                `单独安装这个包必然断。`
            )
            continue
          }
          discover(owner)
          if (owner === key) continue
          edges.set(`${key} -> ${owner}`, (edges.get(`${key} -> ${owner}`) ?? 0) + 1)
          if (!report) continue
          if (test) {
            const ownerSourceDir = sourceDirOf(join(packagesRoot, owner))
            if (!ownerSourceDir || !toPosix(target).startsWith(`${packagesRootPosix}${owner}/${ownerSourceDir}/`)) {
              problems.push(
                `${at} -> ${spec}：测试只能相对引用对方源码目录（\`frontend/\` 或 \`src/\`）下的实现，` +
                  `不能摸包根的清单/页面配置。`
              )
            }
            continue
          }
          problems.push(
            `${at} -> ${spec}（跨包相对路径 → ${owner}）：改用别名或包名。` +
              `相对路径把目录布局写死，文件一搬就断，而且看不到依赖方向。` +
              (byKey.has(owner) ? `这里应写 \`${aliases.find(([, k]) => k === owner)?.[0]}…\` 或 \`${manifestOf(owner)?.name ?? owner}\`。` : '')
          )
          continue
        }

        // 别名 / 包名
        const hit = aliases.find(([prefix]) => (prefix.endsWith('/') ? spec.startsWith(prefix) : spec === prefix || spec.startsWith(`${prefix}/`)))
        let owner = hit?.[1] ?? null
        let rest = hit ? spec.slice(hit[0].length) : ''
        if (!owner) {
          // `@zjarlin/<name>` 形式（不经别名）：按包名反查（含平台包）。
          for (const [name, key2] of keyByName) {
            if (spec === name || spec.startsWith(`${name}/`)) {
              owner = key2
              rest = spec.slice(name.length)
              break
            }
          }
        }
        if (!owner) {
          // 纯裸依赖：必须声明在 peerDependencies 里。
          if (!report || test || spec.startsWith('node:')) continue
          const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]
          const peers = manifestOf(key)?.peerDependencies ?? {}
          if (!Object.hasOwn(peers, name)) {
            problems.push(`${at} -> ${spec}：使用了 \`${name}\` 但本包 peerDependencies 没声明。`)
          }
          continue
        }

        discover(owner)
        // 自己引用自己（`@zjarlin/ui-kit` 在自己的 `src/` 里用同名入口）不算包级依赖边：
        // Node ESM 允许包自引，它也不是「两个包互相依赖」，进图只会造出一个假的自环。
        if (owner === key) {
          if (report && /^\/?(src|frontend)\//.test(rest)) {
            problems.push(`${at} -> ${spec}：包内引用自己也要走相对路径或包名入口，不要写 \`src/\` 前缀。`)
          }
          continue
        }
        edges.set(`${key} -> ${owner}`, (edges.get(`${key} -> ${owner}`) ?? 0) + 1)
        if (!report) continue
        if (/^\/?(src|frontend)\//.test(rest)) {
          if (test) continue // 测试用包名 + 源码深路径：Node 侧没有别名表，已在上一条说明
          // 「形如源码目录」不等于「绕过 exports」：清单里显式写出的非通配子路径就是
          // 对方主动公开的具名入口（`cordis-ext` 的 `./frontend/vue` 是最典型的一个——
          // 它的物理目录恰好叫 frontend/，但语义是包名入口，不是按文件路径穿过去）。
          // 判据只看 exports：通配 `./frontend/*` 不算公开，那等于「目录即边界」。
          if (!isNamedExport(manifestOf(owner), rest)) {
            problems.push(
              `${at} -> ${spec}：伸手进了 ${owner} 的源码目录（\`frontend/\` 或 \`src/\`）。` +
                `跨包只能用包导出的具名入口（看对方 package.json 的 exports）；` +
                `缺哪个入口就在对方包里补一个，不要按文件路径穿过去。`
            )
            continue
          }
        }
        // 用了别人的能力就要在清单里声明依赖（页面规则只查 views，这里补全所有源码）。
        const providerName = manifestOf(owner)?.name
        if (!providerName) continue
        const peers = manifestOf(key)?.peerDependencies ?? {}
        if (!Object.hasOwn(peers, providerName)) {
          problems.push(`${at} -> ${spec}：依赖了 \`${providerName}\`，但本包 peerDependencies 没声明。`)
        }
      }
    }
  }

  // —— 第四条：包级成环 ——
  const nodes = new Set([...knownKeys, ...keyByName.values(), ...scanned])
  const adjacency = new Map()
  for (const edge of edges.keys()) {
    const [from, to] = edge.split(' -> ')
    nodes.add(from)
    nodes.add(to)
  }
  for (const node of nodes) adjacency.set(node, new Set())
  for (const edge of edges.keys()) {
    const [from, to] = edge.split(' -> ')
    adjacency.get(from).add(to)
  }
  for (const cycle of stronglyConnected(adjacency)) {
    problems.push(
      `包级成环：${cycle.join(' ↔ ')}。` +
        `成环之后两个包不能各自单独安装/测试，「装一个依赖就完备组装」失效，` +
        `而 pnpm 只建软链，构建期看不出来。把共用部分下沉到更靠下的包（通常是 scada-kernel），` +
        `或改成运行期注册表注入。`
    )
  }

  return { problems, packages: byKey.size, edges: edges.size }
}

/** Tarjan 强连通分量；只返回长度 >1 的分量与自环。 */
function stronglyConnected(adjacency) {
  let counter = 0
  const index = new Map()
  const low = new Map()
  const stack = []
  const onStack = new Set()
  const cycles = []
  const visit = (node) => {
    index.set(node, counter)
    low.set(node, counter)
    counter += 1
    stack.push(node)
    onStack.add(node)
    for (const next of adjacency.get(node) ?? []) {
      if (!index.has(next)) {
        visit(next)
        low.set(node, Math.min(low.get(node), low.get(next)))
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node), index.get(next)))
      }
    }
    if (low.get(node) !== index.get(node)) return
    const component = []
    let current
    do {
      current = stack.pop()
      onStack.delete(current)
      component.push(current)
    } while (current !== node)
    if (component.length > 1) cycles.push(component.reverse())
    else if ((adjacency.get(node) ?? new Set()).has(node)) cycles.push(component)
  }
  for (const node of adjacency.keys()) if (!index.has(node)) visit(node)
  return cycles
}

export const BOUNDARY_RULES = {
  manifest: '包清单契约（private / type / exports 目标存在 / 只写 peer）',
  relative: '跨包不得写相对路径',
  deepSrc: '跨包不得伸手进对方源码目录（frontend/* 或历史 src/*）',
  cycles: '包级依赖必须无环'
}
