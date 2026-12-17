#!/usr/bin/env node
// 「一个功能 = 一个包 = 装一个依赖就完整组装」的门禁。
//
// 这条规则以前只写在文档里，唯一的技术约束是「页面目录要叫对」，于是同一份代码被拆成
// 平行目录各放一半：`src/api/iot/alert/**` + `src/api/iot/push-recipient` +
// `src/views/iot/alert/**` + `src/features/alarm/**` 拼出一个告警。装 `@zjarlin/iot-device-ui`
// 并不等于装上告警，因为告警的 API 在别的目录、样式在别的地方，换一个宿主就得再拼一遍。
//
// 所以把「完备」定义成可机械判定的九条，逐条必须为 0：
//
//   1. 包清单契约：导出 `./pages` → 包根 `pages.ts`，页面落在 `<包>/frontend/views`（历史布局是 `<包>/src/views`）。
//      这是 page-packages.ts 的发现契约；破了它，装上了也静默不注册。
//   2. 半成品包：目录里有页面目录（`frontend/views` 或历史 `src/views`），却没有 `package.json`
//      或没有 pages 入口。
//      这是最危险的一种坏法——文件搬走了、清单没跟着搬，磁盘上看着像功能包，
//      实际既不能被发现、也没有依赖声明，`git submodule update` 之后宿主直接白屏。
//   3. 依赖声明：包内用了 `@ui-kit/*`、别的功能包别名，
//      就必须写进本包清单；否则「只装这一个包」的宿主装不起来。
//   4. 平行目录：`frontend/views/<切片>/**` 引用的同包实现只服务这一个切片 → 功能被拆成两处，
//      该实现要搬进切片内。被 ≥2 个切片用、或被包外真实调用方用，才算模块级共享。
//      历史布局同理：`src/views/<切片>/**` + `src/<模块>`，判据一字不差。
//   5. 跨切片直连：`views/<A>` 只能经 `views/<B>/public.ts` 依赖 B，不能伸手进 B 的内部文件。
//   6. 悬空引用：包内相对路径 / 别名路径解析不到文件 = 搬家没改完的残留。
//   7. 宿主菜单可达（`checkInstalledMenus`）：后端下发的菜单页面，必须由宿主真的装了的
//      页面包提供。前六条只保证「包是完整的」，保证不了「宿主装上了它」。
//   8. 宿主依赖可解析（`checkHostDependencies`）：宿主 `ui/package.json` 里 `file:` 指向
//      studio 的每一条依赖，目录必须真实存在且包名一致。这是「装一个依赖」的前提——
//      引用了 studio 里根本不存在的包（常见于 pin 没跟着升），干净检出必然失败。
//   9. 页面锚点字段可解释（`checkPageAnchorSettings`）：`v-meta` 里的每个键都必须是
//      `permission-meta` 的 `meta-fields.ts` 注册过的字段——拼错的键（`mobilScreen`）在采集器里
//      会被原样透传、然后静默不生效，只有构建期的这一条能拦住它。注册表里标了 `componentOwned`
//      的字段（`layout` / `mobileScreen` / `mobileFooter` / `keepAlive`）描述的是组件自己的形状，
//      不许再写进页面锚点：它们的正式位置是同文件的 `defineOptions({ … })`。采集期为了兼容存量
//      仍然读 `v-meta`，所以不带门禁的话这句「兼容」就是永久事实源，`defineOptions` 里那份永远
//      没人写。
//      另外，目录 URL 现在由**文件夹名**推导（`mobile/` → `/mobile`），所以「≥2 个包供页面」本身
//      不再是缺陷。只有那些页面**分散在不同顶层文件夹**（`system/` 与 `admin/` 混着）时 URL 才推
//      不出来，那时才要求有人用 `parent` 钉住：否则拆包会让目录滑回中文名拼音，旧目录行认不到 →
//      停用、目录上的角色授权丢失。同一文件夹一律放行 —— 文件夹名已经唯一决定了 URL。
//  12. 源码里没有旁路页面配置（`checkNoSidecarPageConfig`）：`pages.config.json` /
//      `pages.config.schema.json` 既不能存在于磁盘，也不能在源码里被引用。那套「宿主目录表 +
//      各包页面覆盖」曾让「改 .vue 没反应」，已整层删除；留一条死读取路径等于把坑埋回去。
//      （第 10、11 条在同目录的 `boundaries.mjs` / `host-scripts.mjs`，编号按引入顺序。）
//  13. 树操作只有一个实现（`checkTreeKitUsage`）：平铺列表转树在这仓里被手写过六遍，每份都带着
//      自己的坑（改入参、叶子挂空 `children`、成环时死循环或静默丢节点）。现在统一走
//      `@zjarlin/tree-kit`，这些坑只在一个地方踩过并写成了契约。这条拦「又写一份」，
//      判据只认树语义的标识符（`childrenByParent` / `const buildNode =` / `.children.push(`），
//      不误伤 AST 遍历与绘图图元。
//  14. 菜单显隐只有一个判据（`checkSingleMenuVisibility`）：没有 `mobileHidden` 这类第二套开关。
//  15. 测试文件必须住在 `tests/`（`checkTestPlacement`）；16. 生成物必须落在 `generated/`
//      （`checkGeneratorsOutsideSource`）。
//  17. 后端半边必须进生成物（`checkBackendHalves`）：导出 `./controllers` / `./entities` /
//      `./operations` 之一、且在宿主依赖（`ui` ∪ `backend-ts`）里的包，必须出现在对应的
//      `generated/*.generated.ts` 里；生成物里的包也不能已从依赖删掉。三个生成器的判据是
//      这份并集，所以接新包只写 `ui` 一处。但 bun workspaces 会 hoist，推导断掉不报错，
//      只是端点静默 404（`system-logger` 丢过四个）。这条补上「装一个依赖就完备」的最后一段：
//      页面能被发现（7）、后端能被挂载（17），两边都从依赖推导。

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, isAbsolute } from 'node:path'
import { DEFAULT_ALIASES, PACKAGE_PROVIDERS } from './aliases.mjs'
import { mapStudioPath, studioDir, studioRel } from '../lib/packages.mjs'
import { MANUAL_FORM_WHITELIST, PENDING_MIGRATION } from './manual-form-whitelist.mjs'

export const CONTRACT = {
  pagesExport: './pages.ts',
  // 页面目录的两种合法位置，按优先级排列：
  //   * `src/views`：历史页面包布局（包内 `src/` 下还有 api / components）；
  //   * `frontend/views`：功能包布局（包根只有 shared / backend / frontend，前端不再套 `src/`）。
  // 与 `permission-meta/frontend/page-packages.ts` 的 `PAGE_VIEWS_DIRS` 必须逐条一致。
  viewsDirectives: ['src/views', 'frontend/views'],
  slicePublicEntry: 'public.ts'
}

/** 包目录里实际存在的页面目录；两种布局都没有时返回 null（纯后端包就是这么长的）。 */
export function viewsDirOf(pkgDir) {
  for (const viewsDirective of CONTRACT.viewsDirectives) {
    const dir = join(pkgDir, viewsDirective)
    if (existsSync(dir)) return { viewsDirective, dir }
  }
  return null
}

const SOURCE_RE = /\.(vue|ts|tsx|mjs|js)$/
const PAGE_RE = /\.(vue|tsx)$/
const IMPORT_RE = /(?:from\s+|import\s*\(\s*|require\(\s*|import\s+)['"]([^'"]+)['"]/g
// 与 Vite 的解析顺序一致：先扩展名，再同名目录 index。`.vue` 不在 Vite 默认
// resolve.extensions 里，`import './Verify'` 解析的是 `Verify/index.ts`。
const SUFFIXES = [
  '', '.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json', '.d.ts',
  '/index.ts', '/index.tsx', '/index.mjs', '/index.js', '/index.vue', '/index.d.ts'
]
// 通用容器目录会再按功能分层（`api/iot/maintenance` 与 `api/iot/work-order` 是两个功能）。
const GENERIC_SRC_ROOTS = new Set(['api', 'features', 'components', 'composables', 'utils', 'hooks', 'types'])

function walk(dir, acc = []) {
  if (!existsSync(dir)) return acc
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue
      walk(p, acc)
    } else acc.push(p)
  }
  return acc
}

const toPosix = (p) => p.split('\\').join('/')

export function createResolver(appRoot, aliases = DEFAULT_ALIASES) {
  const table = aliases.map(([prefix, target]) => [
    prefix,
    prefix.endsWith('/')
      ? toPosix(isAbsolute(target) ? target : join(appRoot, mapStudioPath(appRoot, target)))
      : toPosix(join(appRoot, mapStudioPath(appRoot, target)))
  ])
  const resolveSpec = (from, spec) => {
    let base
    if (spec.startsWith('.')) base = resolve(dirname(from), spec)
    else {
      const hit = table.find(([prefix]) => spec.startsWith(prefix))
      if (!hit) return null // 裸依赖：不归本门禁管
      base = hit[0].endsWith('/') ? hit[1] + spec.slice(hit[0].length) : hit[1]
    }
    if (/\.js$/.test(base)) {
      const asTs = base.replace(/\.js$/, '.ts')
      if (existsSync(asTs) && statSync(asTs).isFile()) return toPosix(asTs)
    }
    for (const suffix of SUFFIXES) {
      const candidate = base + suffix
      if (existsSync(candidate) && statSync(candidate).isFile()) return toPosix(candidate)
    }
    return base
  }
  return resolveSpec
}

/**
 * 包目录 = 桶下面「长得像包」的那一层。
 *
 * 以前写死两层（`<桶>/<包>`），分组重构把组态与物联收进 `biz/scada/**`、`biz/iot/**` 之后，
 * 拿到的是 `biz/scada` 这个**域目录**：它没有清单也没有源码目录，于是 12 + 8 个包全部被当成
 * 不存在，门禁一条都没查却照样报「无问题」。
 *
 * 判据按目录内容而不是固定深度：有 `package.json`，或者有 `frontend` / `src` / `backend` /
 * `shared` / `tests` / `views` 之一，就是包；两者都没有才当作域目录再下钻一层。
 * 「只有 `frontend/views` 没有清单」的半成品包因此仍然会被收集到，并被清单契约那条规则点名。
 */
const PACKAGE_DIR_MARKERS = ['package.json', 'frontend', 'src', 'backend', 'shared', 'tests', 'views']
export function collectPackageDirs(packagesRoot) {
  const out = []
  const looksLikePackage = (dir) => PACKAGE_DIR_MARKERS.some((name) => existsSync(join(dir, name)))
  const visit = (dir, depth, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      const child = join(dir, entry.name)
      const key = prefix ? `${prefix}/${entry.name}` : entry.name
      // 桶（`common` / `system` / `biz`）自身不是包，只看它下面。
      if (depth === 0) {
        visit(child, 1, entry.name)
        continue
      }
      if (looksLikePackage(child)) {
        out.push({ dir: child, key })
        continue
      }
      // 域目录（`biz/scada`、`biz/iot`）：再下钻一层找包，最多到 `<桶>/<域>/<包>`。
      if (depth < 2) visit(child, depth + 1, key)
    }
  }
  visit(packagesRoot, 0, '')
  return out
}

function readManifest(dir) {
  const file = join(dir, 'package.json')
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    return { __error: error.message }
  }
}

/** `src/` 下的模块键：取「最近一个自带源文件的目录」，这样 `api/iot/a` 与 `api/iot/b` 是两个模块。 */
function collectSrcRoots(srcDir) {
  const keys = []
  const descend = (dir, prefix) => {
    const entries = readdirSync(dir, { withFileTypes: true })
    if (entries.some((entry) => entry.isFile() && SOURCE_RE.test(entry.name))) keys.push(prefix)
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === 'node_modules') continue
      descend(join(dir, entry.name), `${prefix}/${entry.name}`)
    }
  }
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'views' || entry.name === 'assets') continue
    if (GENERIC_SRC_ROOTS.has(entry.name)) descend(join(srcDir, entry.name), entry.name)
    else keys.push(entry.name)
  }
  return keys.sort((a, b) => b.length - a.length)
}

function srcRootOf(srcDir, file, keys) {
  const rel = toPosix(relative(srcDir, file))
  let best = null
  for (const key of keys) {
    if (rel === key || rel.startsWith(`${key}/`)) if (!best || key.length > best.length) best = key
  }
  return best
}

/**
 * @param {string} appRoot 应用仓库根（含 `studio/` 与 `ui/`）
 * @param {{ aliases?: [string, string][] }} [options]
 * @returns {{ problems: string[], packages: { name: string, dir: string }[] }}
 */
export function checkFeaturePackages(appRoot, options = {}) {
  const problems = []
  const packagesRoot = studioDir(appRoot, 'packages')
  if (!existsSync(packagesRoot)) return { problems: [`找不到页面包目录：${toPosix(relative(appRoot, packagesRoot))}`], packages: [] }
  const resolveSpec = createResolver(appRoot, options.aliases ?? DEFAULT_ALIASES)

  // 全仓调用方索引：用来区分「只有本切片在用」和「模块级共享」。
  const scanRoots = [packagesRoot, join(appRoot, 'ui', 'src')].filter(existsSync)
  const callers = new Map()
  const allFiles = scanRoots.flatMap((root) => walk(root)).filter((f) => SOURCE_RE.test(f))
  for (const file of allFiles) {
    const text = readFileSync(file, 'utf8')
    let m
    IMPORT_RE.lastIndex = 0
    while ((m = IMPORT_RE.exec(text))) {
      const target = resolveSpec(file, m[1])
      if (!target) continue
      if (!callers.has(target)) callers.set(target, [])
      callers.get(target).push(toPosix(file))
    }
  }
  const callersOf = (file) => (callers.get(toPosix(file)) ?? []).filter((f) => f !== toPosix(file))

  const discovered = []
  const seen = new Set()

  // 纯后端包（`biz/runtime-crud` 这类 `shared + backend + tests`）没有页面目录，也不导出 `./pages`：
  // 它们由各自的门禁（包清单 / 类型 / 测试）负责，这里只是不认成页面包，不是缺陷。
  const viewsDirs = CONTRACT.viewsDirectives.map((d) => d + '/').join(' 或 ')

  for (const { dir, key } of collectPackageDirs(packagesRoot)) {
    const manifest = readManifest(dir)
    const views = viewsDirOf(dir)
    const hasViews = views !== null
    const pagesExport = manifest?.['exports']?.['./pages']
    if (!manifest && !hasViews) continue
    if (manifest && manifest.__error) {
      problems.push(`${key}：package.json 无法解析（${manifest.__error}）`)
      continue
    }
    // 规则 2：半成品包。搬了目录没搬清单，比「没搬」更危险：看着像包，实际发现不到。
    if (!manifest) {
      problems.push(
        `${key}：只有 ${views.viewsDirective}/ 没有 package.json。` +
          `功能必须整包搬（package.json + ${views.viewsDirective}/），否则宿主装上也不会被发现。`
      )
      continue
    }
    // 规则 1：包清单契约（约定优于配置）。
    //
    // 页面目录存在即页面包 —— 宿主发现与装配都按目录来（`discoverPagePackages` +
    // page-catalog 内联 glob），不再要求每个包手写一行 `pages.ts` 并把
    // `exports['./pages']` 指过去。写了就必须指对：入口只允许收窄页面集合
    // （`system-user` 只认 `views/system/**/index.vue`），不允许指向包外。
    if (!hasViews) {
      if (pagesExport) {
        problems.push(
          `${key}（${manifest.name}）：导出了 \`./pages\`，但页面必须落在 ${viewsDirs}（当前两个目录都没有）`
        )
      }
      // 纯后端包 / 纯能力包：没有页面目录也不导出 pages 是正常形态。
      continue
    }
    if (pagesExport !== undefined) {
      if (pagesExport !== CONTRACT.pagesExport) {
        problems.push(`${key}（${manifest.name}）：\`exports['./pages']\` 必须是 \`${CONTRACT.pagesExport}\`（当前 ${pagesExport}）`)
        continue
      }
      const entry = join(dir, CONTRACT.pagesExport)
      if (!existsSync(entry)) {
        problems.push(`${key}（${manifest.name}）：${CONTRACT.pagesExport} 不存在`)
        continue
      }
    }
    discovered.push({ name: manifest.name, dir, key, manifest, viewsDir: views.dir, viewsDirective: views.viewsDirective })
  }

  const dirsByName = new Map(discovered.map((p) => [p.dir, p]))

  for (const pkg of discovered) {
    const declared = new Set([
      ...Object.keys(pkg.manifest.dependencies ?? {}),
      ...Object.keys(pkg.manifest.peerDependencies ?? {}),
      ...Object.keys(pkg.manifest.devDependencies ?? {})
    ])
    // 「包内实现目录」= 页面目录的上一层：`src/views` → `src/`，`frontend/views` → `frontend/`。
    // 两种布局下 api / components / utils 都放在同层，规则 4 才有统一判据。
    const srcDir = dirname(pkg.viewsDir)
    const viewFiles = walk(pkg.viewsDir).filter((f) => SOURCE_RE.test(f))
    const sliceOf = (file) => {
      const parts = toPosix(relative(pkg.viewsDir, file)).split('/')
      return parts.length > 2 ? parts.slice(0, 2).join('/') : parts[0]
    }
    const srcKeys = existsSync(srcDir) ? collectSrcRoots(srcDir) : []
    const sliceUsers = new Map(srcKeys.map((root) => [root, new Set()]))
    const missingDeps = new Set()

    for (const file of viewFiles) {
      const slice = sliceOf(file)
      const text = readFileSync(file, 'utf8')
      const where = `${pkg.name} ${toPosix(relative(pkg.dir, file))}`
      let m
      IMPORT_RE.lastIndex = 0
      while ((m = IMPORT_RE.exec(text))) {
        const spec = m[1]
        const line = text.slice(0, m.index).split('\n').length
        const at = `${where}:${line}`
        // 规则 3：用了谁的能力（别名），就要声明谁的依赖。
        for (const [prefix, provider] of PACKAGE_PROVIDERS) {
          if (!spec.startsWith(prefix) && spec !== prefix.replace(/\/$/, '')) continue
          if (provider === pkg.name || declared.has(provider)) continue
          missingDeps.add(`${provider}（${at} -> ${spec}）`)
        }
        const target = resolveSpec(file, spec)
        // 裸依赖（element-plus、vue…）不归本门禁判定；别名与相对路径必须解析到真实文件。
        if (!target) continue
        // 规则 6：悬空引用。别名/相对路径解析不到文件，就是搬家没改完。
        if (!existsSync(target) || !statSync(target).isFile()) {
          problems.push(`${at} -> ${spec}（解析不到文件）`)
          continue
        }
        // 规则 5：跨切片直连。
        const targetPkg = [...dirsByName.values()].find((other) => target.startsWith(toPosix(other.viewsDir) + '/'))
        if (targetPkg) {
          // 切片键必须相对「提供方」的 views 目录算：`sliceOf` 闭包绑的是当前包，
          // 拿它去算别的包的文件会得到 `../../..` 之类的伪切片。
          const relToViews = toPosix(relative(targetPkg.viewsDir, target))
          const targetSlice =
            relToViews.split('/').length > 2
              ? relToViews.split('/').slice(0, 2).join('/')
              : relToViews.split('/')[0]
          if (targetPkg.dir !== pkg.dir) {
            // 别的功能包：只能走对方的切片公开入口（`views/<切片>/public.ts`）或包名导出。
            // 不能只认 `views/public.ts`：功能包的页面都在 `src/views/` 下，切片公开入口
            // 必然带一层切片目录；写死无前缀形式会把合规的跨包引用判成「直连内部文件」。
            const isSlicePublic =
              relToViews === CONTRACT.slicePublicEntry ||
              relToViews === `${targetSlice}/${CONTRACT.slicePublicEntry}`
            if (!isSlicePublic) {
              problems.push(
                `${at} -> ${spec}（跨包直连 ${targetPkg.name} 内部文件；` +
                  `只能走该包的切片公开入口（views/<切片>/${CONTRACT.slicePublicEntry}）或包名导出）`
              )
            }
            continue
          }
          const isPublic = relToViews === `${targetSlice}/${CONTRACT.slicePublicEntry}`
          if (targetSlice !== slice && !targetSlice.startsWith(`${slice}/`) && !isPublic) {
            problems.push(`${at} -> ${spec}（跨功能切片 ${targetSlice}；只能引 views/${targetSlice}/${CONTRACT.slicePublicEntry}）`)
          }
          continue
        }
        // 规则 4 的采样：本包 src/ 下的实现，被哪个切片用。
        if (!target.startsWith(toPosix(srcDir) + '/')) continue
        const root = srcRootOf(srcDir, target, srcKeys)
        if (root && sliceUsers.has(root)) sliceUsers.get(root).add(slice)
      }
    }

    for (const dep of [...missingDeps].sort()) {
      problems.push(`${pkg.name}：使用了 ${dep}，但 package.json 未声明（换宿主装不起来）`)
    }

    // 规则 4：只有这一个切片在用 → 功能被拆成两处。
    for (const [root, users] of sliceUsers) {
      if (users.size >= 2 || users.size === 0) continue
      const rootDir = join(srcDir, root)
      const sharedOutside = walk(rootDir)
        .filter((f) => SOURCE_RE.test(f))
        .some((f) => callersOf(f).some((caller) => !caller.startsWith(toPosix(pkg.viewsDir) + '/')))
      if (sharedOutside) continue
      problems.push(
        `${pkg.name}：${pkg.viewsDirective}/../${root}/ 只服务 views/${[...users][0]}/，功能被拆成两处（应搬进该切片内）`
      )
    }
  }

  // 让「已发现包」去重后返回，供调用方打印摘要。
  for (const pkg of discovered) seen.add(pkg.name)
  return { problems, packages: discovered.map((p) => ({ name: p.name, dir: p.dir })) }
}

/** 找出所有带页面目录（`frontend/views` 或历史 `src/views`）的包，用于报告覆盖面。 */
export function summarize(appRoot) {
  const packagesRoot = studioDir(appRoot, 'packages')
  if (!existsSync(packagesRoot)) return []
  return collectPackageDirs(packagesRoot)
    .flatMap(({ dir, key }) => {
      const views = viewsDirOf(dir)
      if (!views) return []
      const manifest = readManifest(dir)
      return [{
        key,
        name: manifest?.name ?? '(无 package.json)',
        viewsDirective: views.viewsDirective,
        pages: manifest?.['exports']?.['./pages'] ?? null
      }]
    })
}

// —— 宿主菜单可达：后端下发的菜单，其页面必须来自「宿主真的装了」的功能包 ——
//
// 这是「装一个依赖就完备组装」的另一半：前六条只保证「包本身是完整的」，
// 保证不了「宿主把它装上了」。功能被拆成独立包之后，最隐蔽的坏法是**包里什么都有、
// 宿主 ui/package.json 却没加那条依赖**：磁盘上页面齐全、构建绿、CI 绿，
// 只有线上点菜单时才是空页。某宿主就是这样丢了 5 个页面
// （iot/alert/{config,record,recipient}、iot/rule/engine；数据流转页在 2026-12 整族退役）。
//
// 为什么不能只按「菜单前缀」判定：`iot-device/` 这种宽前缀会被 `@zjarlin/iot-device-ui` 覆盖，
// 告警/规则整个包都没装，前缀判定照样绿——它对本次事故完全失效。
//
// 所以按 component 判定。component 的「现行」状态由仓库里写下的两种事实合成：
//
//   A. 显式状态改写（iot-platform 的写法）。按版本顺序重放迁移，只认真的动了状态的语句：
//      `SET ... "status" = 0 / "visible" = FALSE` 停用，`= 1 / TRUE` 启用；语句里
//      `SET "component" = 'x'` 的 x 是新锚点（随该语句的显隐状态），同语句 `WHERE`
//      里的旧路径被改写走、记停用；只按列表启停（没有 `SET "component"`）的语句
//      让这批路径直接取语句状态。只改排序/名称/图标的语句不动状态。
//   B. 白名单放行（某宿主的写法）。`NOT (... "component" LIKE 'x/%' ...)` 里
//      列出的前缀表示「这批菜单继续下发」，其余整批停用。只认白名单上下文：停用清单也写
//      `LIKE 'x/%'`（例如 V20261108_140100 的 `"component" LIKE 'iot/workorder/%'`），
//      一并收进来会把「刻意停用」误判成「承诺下发」。
//
// 两条都不需要知道数据库最终长什么样，也都不展开 `LIKE` 通配：宁可漏掉一个已经死掉的
// 历史路径，也不误报活页面。提供方不存在的 component（例如由本地代码生成的
// `generated/Xxx/index`）一律跳过，门禁不替它决定归属。

const HOST_VIEW_DIRS = ['ui/src/pages', 'ui/src/views']
// 菜单锚点一定是页面文件本身，且以 index 收尾（`iot/alert/config/index`）。
// 同一目录下的子组件（AlertConfigForm、ConnectionWizard…）不是菜单锚点，不参与判定。
const MENU_ANCHOR = /(^|\/)index$/

/** 迁移文件名 → 版本键，保证重放顺序与 Flyway 一致（V 前缀按时间，R 放最后）。 */
function migrationOrder(file) {
  const base = toPosix(file).slice(toPosix(file).lastIndexOf('/') + 1)
  const versioned = /^V(\d{8})_(\d{6})/.exec(base) ?? /_V(\d{8})_(\d{6})/.exec(base)
  if (versioned) return { rank: 0, date: versioned[1], time: versioned[2] }
  return { rank: 1, date: '', time: '' }
}

export function listMigrationSql(appRoot) {
  // `studio/lib` 是 Kotlin 半边退役前的迁移目录；现在只剩宿主 `backend`（Java 时代）
  // 与 `backend-ts/migrations`。两种形状都用 `studioDir` 拼，单独检出时不会指到不存在的路径。
  const roots = [join(appRoot, 'backend/src/main/resources/db/migration'), studioDir(appRoot, 'lib')]
  const out = []
  for (const root of roots) {
    for (const file of walk(root)) {
      if (!file.endsWith('.sql')) continue
      if (!/\/db\/migration(-sqlite)?\//.test(toPosix(file))) continue
      out.push(file)
    }
  }
  return out.sort((a, b) => {
    const x = migrationOrder(a)
    const y = migrationOrder(b)
    if (x.rank !== y.rank) return x.rank - y.rank
    if (x.date !== y.date) return x.date < y.date ? -1 : 1
    if (x.time !== y.time) return x.time < y.time ? -1 : 1
    return toPosix(a) < toPosix(b) ? -1 : 1
  })
}

// 一个 SQL 语句里出现的 component 字面量。只认「至少两段、以字母开头」的路径，
// 这条正则同时排掉了单位（`L/min`）、时区（`Asia/Shanghai`）一类噪声。
const COMPONENT_LITERAL = /'([A-Za-z][A-Za-z0-9_$-]*(?:\/[A-Za-z0-9_.-]+)+)'/g

/**
 * 重放迁移，返回「显式被启用、且之后没被停用」的 component 集合（事实 A）。
 */
export function readLiveMenuComponents(appRoot) {
  const live = new Map()
  for (const file of listMigrationSql(appRoot)) {
    const text = readFileSync(file, 'utf8')
    for (const statement of text.split(';')) {
      if (!/"component"/.test(statement)) continue
      const assigned = [...statement.matchAll(/"component"\s*=\s*'([^']+)'/g)].map((m) => m[1])
      const literals = [...statement.matchAll(COMPONENT_LITERAL)].map((m) => m[1])
      const targeted = [...new Set([...assigned, ...literals])].filter((c) => c.includes('/'))
      if (!targeted.length) continue
      const disabling = /"status"\s*=\s*0|"visible"\s*=\s*(FALSE|false)/.test(statement)
      const enabling = /"status"\s*=\s*1|"visible"\s*=\s*(TRUE|true)/.test(statement)
      // 没有显隐标记的语句（只改排序/名称/图标）不改变现状。
      if (!disabling && !enabling) continue
      if (assigned.length) {
        // 改写了锚点：`WHERE "component" IN (...)` 里的旧路径从此不再下发，
        // 只有 `SET "component" = 'x'` 的新锚点继承本条语句的显隐状态。
        // 顺序不能反：同一语句里既 `= 'x'` 又 `IN ('x', ...)` 的收敛写法要求
        // 先把新锚点记成停用，再按本条语句的状态改回启用。
        for (const component of targeted) live.set(component, false)
        for (const component of assigned) live.set(component, !disabling)
      } else {
        // 没有改写锚点（直接按 component 列表启停）：这批路径取本条语句的状态。
        for (const component of targeted) live.set(component, enabling && !disabling)
      }
    }
  }
  return new Set([...live].filter(([, on]) => on).map(([component]) => component))
}

/** 读出白名单放行的 component 前缀（事实 B）。 */
export function readAllowedMenuPrefixes(appRoot) {
  const prefixes = new Set()
  for (const file of listMigrationSql(appRoot)) {
    const text = readFileSync(file, 'utf8')
    for (const m of text.matchAll(/NOT\s*\(([\s\S]*?)\)\s*;/g)) {
      for (const hit of m[1].matchAll(/"component"\s+LIKE\s+'([^']+)%'/g)) prefixes.add(hit[1])
    }
  }
  return prefixes
}

function componentOfViewsFile(viewsDir, file) {
  return toPosix(relative(viewsDir, file)).replace(/\.(vue|tsx)$/, '')
}

/** 宿主显式声明的运行时依赖；没有 ui/package.json 时返回 null（无法判定）。 */
function readInstalledPackages(appRoot) {
  const file = join(appRoot, 'ui/package.json')
  if (!existsSync(file)) return null
  try {
    return new Set(Object.keys(JSON.parse(readFileSync(file, 'utf8')).dependencies ?? {}))
  } catch {
    return null
  }
}

/**
 * component → 提供方清单。
 * 宿主页面（ui/src/pages、ui/src/views）永远算已安装：它们就在应用壳里。
 */
function collectComponentProviders(appRoot) {
  const providers = new Map()
  const add = (component, owner, installed) => {
    const owners = providers.get(component) ?? []
    owners.push({ owner, installed })
    providers.set(component, owners)
  }
  for (const views of HOST_VIEW_DIRS) {
    const dir = join(appRoot, views)
    if (!existsSync(dir)) continue
    for (const file of walk(dir)) {
      if (!PAGE_RE.test(file)) continue
      add(componentOfViewsFile(dir, file), 'application', true)
    }
  }
  const packagesRoot = studioDir(appRoot, 'packages')
  if (!existsSync(packagesRoot)) return { providers, installed: readInstalledPackages(appRoot) }
  const installed = readInstalledPackages(appRoot)
  for (const { dir } of collectPackageDirs(packagesRoot)) {
    const manifest = readManifest(dir)
    // 页面归属按**目录**判定（与 page-packages 的发现口径一致）：
    // 没写 `pages.ts` 的包同样是页面提供方，否则卸载后「菜单还在」查不出来。
    if (!manifest?.name) continue
    const views = viewsDirOf(dir)
    if (!views) continue
    const viewsDir = views.dir
    const isInstalled = installed === null || installed.has(manifest.name)
    for (const file of walk(viewsDir)) {
      if (!PAGE_RE.test(file)) continue
      add(componentOfViewsFile(viewsDir, file), manifest.name, isInstalled)
    }
  }
  return { providers, installed }
}

export function checkInstalledMenus(appRoot) {
  const problems = []
  const { providers } = collectComponentProviders(appRoot)
  const live = new Set(readLiveMenuComponents(appRoot))
  // 事实 B：宿主若用白名单放行，那么前缀下的 index 页同样算下发。
  // 只认已存在的页面锚点，不展开 LIKE 通配，也不把同目录的子组件当菜单。
  const prefixes = [...readAllowedMenuPrefixes(appRoot)]
  if (prefixes.length) {
    for (const component of providers.keys()) {
      if (!MENU_ANCHOR.test(component)) continue
      if (!prefixes.some((prefix) => component.startsWith(prefix))) continue
      live.add(component)
    }
  }
  if (!live.size) return { problems, components: 0 }

  // 同一个「没装的包」会在几十个页面上重复命中，按包聚合报一次。
  const missing = new Map()
  for (const component of [...live].sort()) {
    const owners = providers.get(component)
    if (!owners) continue // 没有提供方 = 门禁不猜归属，跳过
    if (owners.some((owner) => owner.installed)) continue
    for (const { owner } of owners) {
      const entry = missing.get(owner) ?? []
      entry.push(component)
      missing.set(owner, entry)
    }
  }

  for (const [name, components] of [...missing].sort()) {
    const sorted = [...new Set(components)].sort()
    const sample = sorted.slice(0, 4).map((c) => `\`${c}\``).join('、')
    const more = sorted.length > 4 ? ` 等 ${sorted.length} 个页面` : ''
    problems.push(
      `后端下发的菜单指向 ${sample}${more}，这些页面由 \`${name}\` 提供，` +
        `但宿主 ui/package.json 没有安装它：后端会下发菜单，前端点进去是空页。` +
        `在宿主依赖里加上 \`${name}\`，或在迁移里停用这批菜单。`
    )
  }
  return { problems, components: live.size }
}

// —— 页面锚点是唯一事实源：字段来自注册表，目录 URL 钉在源码里 ——
//
// 这里原本禁止页面锚点写 `path` / `hidden` / `permission` 等字段，要求它们进宿主的一份
// 目录表与包根的一份页面覆盖表。那套旁路配置已经整层删除：同一个事实散在两个文件里，
// 改一个 URL 要看两处，而且配置写错只有构建期才暴露。
//
// 现在的两条规则：
//   A. 页面锚点（文件里第一个 `v-meta` 对象，以及任何带 `parentName` / `group` 的对象）里出现的键
//      必须是注册表里的字段。字段清单从 `permission-meta` 的 `meta-fields.ts` 抽取，单一事实源；
//      未登记就报错并指路 `registerMetaField()`（扩展可以加自己的字段，但不能靠拼写错误静默生效）。
//   B. 由 ≥2 个包供页面的中文目录，必须在某个页面上用 `parent` 钉住 URL。没有宿主目录表兜底后，
//      这是「拆包不改 URL」的唯一保证：URL 不写，就退回中文名拼音，`system_menu` 里按 URL 认领的
//      旧目录行会停用，`role_menu_mapping` 上的目录授权一并丢失。

/**
 * `meta-fields.ts` 里 `BUILTIN_META_FIELDS` 的逐字段原文：字段名 → 该字段的对象字面量。
 *
 * 门禁要读的不只是「有哪些键」，还有键上的标记（`componentOwned`），所以按花括号配对切出
 * 每个字段的整块原文，而不是按行正则截断 —— 字段体里可以再嵌 `values: [...]`、`scope: [...]`。
 */
function builtinMetaFieldBodies(appRoot) {
  const file = studioDir(appRoot, 'packages', 'common', 'infra-ui', 'permission-meta', 'frontend', 'catalog', 'meta-fields.ts')
  if (!existsSync(file)) {
    throw new Error(`找不到 v-meta 字段注册表：${file}`)
  }
  const source = readFileSync(file, 'utf8')
  const start = source.indexOf('export const BUILTIN_META_FIELDS')
  if (start < 0) throw new Error(`${file}: 没有 BUILTIN_META_FIELDS`)
  const end = source.indexOf('\n}\n', start)
  const block = source.slice(start, end < 0 ? source.length : end)
  // 注释行先去掉：字段说明里完全可能出现 `layout: 'mobile'` 这样的示例，不能被当成声明。
  const code = block
    .split('\n')
    .map((line) => (line.trimStart().startsWith('//') || line.trimStart().startsWith('*') ? '' : line))
    .join('\n')
  const bodies = new Map()
  // 字段定义形如 `  name: { type: 'string', … },`：两个空格缩进才是顶层字段，
  // 嵌套对象里的键缩进更深，不会被误取。
  for (const match of code.matchAll(/^ {2}([A-Za-z_$][\w$]*)\s*:\s*\{/gm)) {
    const open = match.index + match[0].length - 1
    const close = matchingBrace(code, open)
    if (close < 0) continue
    bodies.set(match[1], code.slice(open, close + 1))
  }
  return bodies
}

/**
 * 与 `open` 位置的 `{` 配对的那个 `}`。
 *
 * 跳过字符串：字段说明里写 `` `defineOptions({ layout: 'mobile' })` `` 是很自然的做法，
 * 不跳的话那对花括号会被当成语法括号 —— 只要有一处不平衡，切出来的字段体就是错的。
 */
function matchingBrace(text, open) {
  let depth = 0
  let quote = ''
  for (let index = open; index < text.length; index += 1) {
    const char = text[index]
    if (quote !== '') {
      if (char === '\\') index += 1
      else if (char === quote) quote = ''
      continue
    }
    if (char === "'" || char === '"' || char === '`') quote = char
    else if (char === '{') depth += 1
    else if (char === '}' && (depth -= 1) === 0) return index
  }
  return -1
}

/** 允许出现在页面锚点里的键：从 `meta-fields.ts` 的 `BUILTIN_META_FIELDS` 抽取。 */
function builtinMetaFields(appRoot) {
  return new Set(builtinMetaFieldBodies(appRoot).keys())
}

/**
 * 属于**组件选项**的字段：正式位置是同文件的 `defineOptions({ … })`。
 *
 * `layout` / `mobileScreen` / `mobileFooter` / `keepAlive` 描述的是组件长什么样、会不会被缓存，
 * 拿不到组件对象的采集器也知道；写在 `v-meta` 里是历史兼容写法，采集期仍收，但必须在 CI 里
 * 报出来 —— 否则这条「兼容」会变成永久事实源，`defineOptions` 里那份永远不会有人写。
 */
function componentOwnedMetaFields(appRoot) {
  const owned = new Set()
  for (const [name, body] of builtinMetaFieldBodies(appRoot)) {
    if (/\bcomponentOwned\s*:\s*true\b/.test(body)) owned.add(name)
  }
  return owned
}

const META_FIELD_TYPE_WORDS = new Set([
  'string', 'boolean', 'number', 'true', 'false', 'page', 'directory', 'action'
])

export function checkPageAnchorSettings(appRoot) {
  const problems = []
  const packagesRoot = studioDir(appRoot, 'packages')
  if (!existsSync(packagesRoot)) return { problems }
  const allowed = builtinMetaFields(appRoot)
  const componentOwned = componentOwnedMetaFields(appRoot)

  const dirs = new Map() // 中文目录名 → { packages:Set<key>, pages:Set<component>, pinned:string|undefined }
  for (const { dir, key } of collectPackageDirs(packagesRoot)) {
    const views = viewsDirOf(dir)
    if (!views) continue
    const viewsDir = views.dir
    for (const file of walk(viewsDir)) {
      if (!PAGE_RE.test(file)) continue
      const text = readFileSync(file, 'utf8')
      if (!text.includes('v-meta')) continue
      const component = componentOfViewsFile(viewsDir, file)
      const at = toPosix(relative(appRoot, file))
      readMetaObjects(text).forEach((fields, index) => {
        // 页面锚点 = 文件里第一个对象，或任何声明了目录的对象；其余是按钮 / 区块上的 v-meta。
        const isPageAnchor = index === 0 || fields.parentName !== undefined || fields.group !== undefined
        if (!isPageAnchor) return
        for (const field of Object.keys(fields)) {
          if (componentOwned.has(field)) {
            // 不是「拼错了」，而是「写对了地方但地方不对」：单独一条，免得和未登记字段混在一起。
            problems.push(
              `${at}（${key} 的 \`${component}\`）的页面锚点写了组件选项字段 \`${field}\`：` +
                `它描述的是组件自己的形状，正式位置是同文件的 \`defineOptions({ ${field}: … })\`。` +
                `采集期仍然读得到，没必要留在 \`v-meta\` 里 —— 后者只放「在菜单树里的位置与身份」` +
                `（\`parentName\` / \`parent\` / \`path\` / \`hidden\` / \`permission\` 等）。` +
                `请把它移到 \`defineOptions\`，然后从 \`v-meta\` 删掉。`
            )
            continue
          }
          if (allowed.has(field)) continue
          // `type` / `page` 这类词只可能出现在值里；跳到键说明是真写错了。
          if (META_FIELD_TYPE_WORDS.has(field) && !allowed.has(field)) {
            problems.push(
              `${at}（${key} 的 \`${component}\`）的页面锚点里出现了 \`${field}\`，它看起来像字段值而不是字段名：` +
                `检查一下是不是把 \`{ mobileScreen: true }\` 之类的值漏了引号。`
            )
            continue
          }
          problems.push(
            `${at}（${key} 的 \`${component}\`）的页面锚点写了未登记的字段 \`${field}\`：` +
              `可用字段见 permission-meta 的 \`meta-fields.ts\`（${[...allowed].sort().join('、')}）。` +
              `确实需要新语义时用 \`registerMetaField('${field}', { type: …, summary: … })\` 登记，` +
              `而不是拼一个采集器不认识的键。`
          )
        }
        if (Object.hasOwn(fields, 'group')) {
          problems.push(
            `${at}（${key} 的 \`${component}\`）的页面锚点用了旧名 \`group\`：改成 \`parentName\`；` +
              `\`group\` 是历史同义名，新代码不再认。`
          )
        }
        const parentName = fields.parentName ?? fields.group
        if (!parentName) return
        const entry = dirs.get(parentName) ?? {
          packages: new Set(),
          pages: new Set(),
          pinned: undefined,
          folders: new Set(),
        }
        entry.packages.add(key)
        entry.pages.add(component)
        // 目录 URL 的**约定**来源：页面的文件夹。`mobile/home/index` 的目录是 `mobile`。
        // 只取第一段：目录必须是每一页的上级，跨包目录（`iot/*`）照样共用第一段。
        const segments = component.split('/').filter((part) => part !== '')
        if (segments.length > 1) entry.folders.add(segments[0])
        if (typeof fields.parent === 'string' && fields.parent.startsWith('/')) {
          if (entry.pinned !== undefined && entry.pinned !== fields.parent) {
            problems.push(
              `目录「${parentName}」的 URL 冲突：多处写了不同的 parent（${entry.pinned} / ${fields.parent}），` +
                `位置 ${at}。同一个中文名只能对应一个目录。`
            )
          }
          entry.pinned = fields.parent
        }
        dirs.set(parentName, entry)
      })
    }
  }

  for (const [name, { packages, pages, pinned, folders }] of [...dirs].sort()) {
    // 钉了 `parent` 或有 `path` 的目录，URL 是显式写的，不用判。
    if (pinned !== undefined) continue
    // 目录 URL 现在取自文件夹：只有「页面分散在互不相干的顶层文件夹」时才推不出来，
    // 那时才会退回中文名拼音 —— 改一次中文名就换一次目录地址，这是要拦的。
    if (folders.size <= 1) continue
    const owners = [...packages].sort()
    const pageList = [...pages].sort()
    const sample = pageList.slice(0, 4).map((c) => `\`${c}\``).join('、')
    const more = pageList.length > 4 ? ` 等 ${pageList.length} 个页面` : ''
    problems.push(
      `目录「${name}」的页面分散在 ${[...folders].sort().map((f) => `\`${f}/\``).join('、')} 下` +
        `（${owners.join('、')} 共 ${owners.length} 个包：${sample}${more}），推不出一个共同的文件夹，` +
        `URL 会退回中文名拼音 —— 改一次菜单名就换一次地址，system_menu 里的旧目录行会停用、` +
        `目录上的角色授权一并丢失。把页面收进同一个顶层文件夹，或在该目录下任意一页写 ` +
        `\`parent: '/<前缀>'\` 钉住它。`
    )
  }
  return { problems }
}

/**
 * 读出一个 .vue 里所有 `v-meta="{ … }"` 对象的字面量键值（只支持 `key: '字符串'` / 布尔）。
 * 扫描时跟踪字符串状态，避免把 `'a}b'` 里的 `}` 当成对象结束。
 */
function readMetaObjects(text) {
  const out = []
  for (let i = text.indexOf('v-meta="'); i >= 0; i = text.indexOf('v-meta="', i + 1)) {
    if (text[i + 7] !== '"') continue
    let j = i + 8
    if (text[j] !== '{') continue
    const start = j
    let depth = 0
    let quote = ''
    for (; j < text.length; j += 1) {
      const ch = text[j]
      if (quote) {
        if (ch === '\\') j += 1
        else if (ch === quote) quote = ''
        continue
      }
      if (ch === "'" || ch === '"') quote = ch
      else if (ch === '{') depth += 1
      else if (ch === '}' && (depth -= 1) === 0) break
    }
    const body = text.slice(start + 1, j)
    const fields = {}
    for (const m of body.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*(?:'([^']*)'|"([^"]*)"|(true|false))/g)) {
      fields[m[1]] = m[2] ?? m[3] ?? m[4]
    }
    out.push(fields)
  }
  return out
}

// —— 宿主依赖可解析：`ui/package.json` 指向 studio 的每一条 file: 依赖都要真实存在 ——
//
// 「装一个依赖就完备组装」的前提是那个依赖装得上。宿主写
// `"@zjarlin/xxx": "file:../studio/packages/<桶>/<目录>"`，而 studio 里没有那个目录时，
// 干净检出上 `bun install --frozen-lockfile` 直接失败；本地则因为 node_modules 里留着上一轮的软链，看着一切正常。
// 某宿主的 main 一度就是这样：`7ca17d7` 加了 `@zjarlin/axios-configuration`，
// 但 studio 的 pin 还停在那个包被合入之前的提交，该包只在另一条分支上。
//
// 只检查 `file:` 且落在 studio 内的依赖；npm 包、workspace:、其它相对路径不归本门禁判定。
export function checkHostDependencies(appRoot) {
  const problems = []
  const manifestFile = join(appRoot, 'ui/package.json')
  if (!existsSync(manifestFile)) return { problems }

  let manifest
  try {
    manifest = JSON.parse(readFileSync(manifestFile, 'utf8'))
  } catch (error) {
    return { problems: [`ui/package.json 不是合法 JSON：${error.message}`] }
  }

  const declared = { ...manifest.dependencies, ...manifest.devDependencies }
  // 别名可解析不代表宿主声明了依赖；源码与构建期配置都必须核对。
  const hostFiles = walk(join(appRoot, 'ui/src')).filter((file) => SOURCE_RE.test(file))
  const viteConfig = join(appRoot, 'ui/vite.config.ts')
  if (existsSync(viteConfig)) hostFiles.push(viteConfig)
  for (const file of hostFiles) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(IMPORT_RE)) {
      const spec = match[1]
      for (const [prefix, provider] of PACKAGE_PROVIDERS) {
        if (!spec.startsWith(prefix) && spec !== prefix.replace(/\/$/, '')) continue
        if (Object.hasOwn(declared, provider)) continue
        const line = text.slice(0, match.index).split('\n').length
        problems.push(`${toPosix(relative(appRoot, file))}:${line} 使用了 ${provider}（${spec}），但 ui/package.json 未声明`)
      }
    }
  }
  const studioRoot = toPosix(studioDir(appRoot))
  for (const [name, spec] of Object.entries(declared)) {
    if (typeof spec !== 'string' || !spec.startsWith('file:')) continue
    const target = toPosix(resolve(appRoot, 'ui', spec.slice('file:'.length)))
    if (!target.startsWith(studioRoot + '/')) continue

    const packageFile = join(target, 'package.json')
    if (!existsSync(packageFile)) {
      problems.push(
        `ui/package.json 声明了 \`${name}\` → \`${spec}\`，但 studio 里没有这个目录（缺 package.json）。` +
          `多半是 studio pin 没跟着升：把子模块更新到包含该包的提交，或去掉这条依赖。`
      )
      continue
    }
    let nested
    try {
      nested = JSON.parse(readFileSync(packageFile, 'utf8'))
    } catch (error) {
      problems.push(`\`${name}\` 指向的 studio 包清单不是合法 JSON（${error.message}）`)
      continue
    }
    if (nested.name !== name) {
      problems.push(
        `ui/package.json 声明了 \`${name}\` → \`${spec}\`，但那里 package.json 的 name 是 ` +
          `\`${nested.name ?? '(缺失)'}\`：装上的是一个名字对不上的包。`
      )
    }
  }
  return { problems }
}

// —— 第十二条：源码里禁止出现 `pages.config.json` 这一类旁路页面配置 ——
//
// 这条规则来自一次方向错误。为了让「改一个目录 URL 不用满仓搜」，页面事实曾被搬出 `.vue`：
// 宿主一份 `ui/pages.config.json` 放目录表，每个页面包根一份 `pages.config.json` 放页面覆盖。
// 结果是同一个页面要读两个文件才知道它是什么，改 `.vue` 常常「没反应」，配置写错只有构建期才暴露，
// 而且字段白名单写死在采集器里、第三方包插不进新字段——为了加一个 `mobileScreen` 就得再改三处。
//
// 现在页面的事实只写在它自己的 `v-meta` 里，字段集合是可扩展的注册表（`meta-fields.ts`）。
// 配置层已整层删除，这条门禁防止它以任何形式复活：
//   A. 磁盘上不允许存在 `pages.config.json` / `pages.config.schema.json`；
//   B. 源码（`.vue` / `.ts` / `.tsx` / `.mjs` / `.js` / `.json`）里不允许提到它——
//      提到就等于还有代码在读那份文件，删了文件也会留下一条「读不到就静默跳过」的死路径。
//
// 文档（`.md` / `.feature`）不受限：解释「为什么不要这么做」时必须能写出这个名字。
const SIDECAR_PAGE_CONFIG = 'pages.config'
const SOURCE_FILE_RE = /\.(vue|ts|tsx|mts|cts|mjs|cjs|js|json)$/
const DOC_FILE_RE = /\.(md|feature)$/
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.turbo', 'coverage', 'artifacts'])

/** 递归收集文件，跳过构建产物与依赖目录。 */
function walkSources(dir, acc = []) {
  if (!existsSync(dir)) return acc
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      walkSources(p, acc)
    } else acc.push(p)
  }
  return acc
}

// —— 第十九条：字段录入表单一律由契约渲染，不再手写 `el-form` ——
//
// 一个「字段录入」表单的字段表早就在 `lowcode_runtime_contract` 里：标签、顺序、
// 控件、必填、字典码都是契约的事实。手写 `el-form-item` 等于把契约复制到前端 ——
// 契约改了页面不会跟着变，症状是「表单项少了 / 还能提交空值」且不报错。
//
// 三种形态**允许**出现 `<el-form>`，判据都不依赖人：
//
//   1. **搜索栏**：外层 `<el-form>` 带 `:inline="true"`。它是查询条件，不是录入表单。
//   2. **白名单**：`manual-form-whitelist.mjs` 里逐条登记了「为什么不能用
//      `MetadataForm`」（自定义控件 / 非实体表单）。白名单只减不增。
//   3. **`MetadataForm` 自己**：它的实现里渲染 `avue-form`，不是手写字段。
//
// 其余任何 `.vue` 里出现 `<el-form` 即红。
const FORM_TAG_RE = /<el-form(?!-item)[\s>]/
const INLINE_FORM_RE = /<el-form[^>]*\s:inline="true"|<el-form[^>]*\sinline/
/** 表单实现的容器（它渲染 Avue，不是手写字段表）。 */
const METADATA_FORM_IMPLS = new Set([
  'studio/packages/common/infra/runtime-crud/frontend/MetadataForm.vue',
])

export function checkManualForms(appRoot) {
  const problems = []
  let checked = 0
  for (const scope of sourceScope(appRoot)) {
    const root = join(appRoot, scope)
    if (!existsSync(root)) continue
    for (const file of walkSources(root)) {
      if (!file.endsWith('.vue')) continue
      const text = readFileSync(file, 'utf8')
      if (!FORM_TAG_RE.test(text)) continue
      checked += 1
      const rel = toPosix(relativeOf(appRoot, file))
      if (METADATA_FORM_IMPLS.has(rel)) continue
      // 搜索栏：`:inline="true"`。只认**外层** form —— 内层 `el-form-item` 的自定义控件
      // 由白名单解释，不在这里放行。
      if (INLINE_FORM_RE.test(text)) continue
      if (Object.hasOwn(MANUAL_FORM_WHITELIST, rel)) continue
      problems.push(
        `${rel}: 字段录入表单必须由契约渲染（\`MetadataForm\`），不要手写 \`<el-form>\`。` +
          '字段表、标签、顺序、必填与字典都在 `lowcode_runtime_contract` 里 —— ' +
          '手抄一份会让「契约改了页面不跟着变」变成静默缺陷（表单项少了 / 还能提交空值，都没有报错）。' +
          '自定义控件用 `#<prop>` 插槽、关联选项用 `columnPatch`、仅新增可见用 `hiddenColumns`。' +
          '确实表达不了的（自定义控件 / 非实体表单）登记到 `manual-form-whitelist.mjs` 并写清理由。'
      )
    }
  }
  return { problems, checked }
}

export function checkNoSidecarPageConfig(appRoot) {
  const problems = []
  const roots = [join(appRoot, 'ui'), studioDir(appRoot, 'packages')]
  for (const root of roots) {
    for (const file of walkSources(root)) {
      const at = toPosix(relative(appRoot, file))
      if (DOC_FILE_RE.test(file)) continue
      const base = file.split('/').pop()
      if (base.startsWith(SIDECAR_PAGE_CONFIG)) {
        problems.push(
          `${at}: 源码里不允许存在 \`${base}\`。页面的事实只写在它自己的 \`v-meta\` 里` +
            `（字段全集见 permission-meta 的 \`meta-fields.ts\`，需要新语义用 \`registerMetaField()\`）。` +
            `这份旁路配置曾让「改 .vue 没反应」，已于 v-meta 单源化时整层删除。`
        )
        continue
      }
      if (!SOURCE_FILE_RE.test(file)) continue
      const text = readFileSync(file, 'utf8')
      if (!text.includes(SIDECAR_PAGE_CONFIG)) continue
      problems.push(
        `${at}: 源码里不允许引用 \`${SIDECAR_PAGE_CONFIG}.json\`。页面字段写在 \`v-meta\` 里，` +
          `目录 URL 写在同一目录任意一页的 \`parent\`；这份旁路配置已整层删除。`
      )
    }
  }
  return { problems }
}

// —— 第十三条：树操作只有一个实现（`@zjarlin/tree-kit`） ——
//
// 平铺列表转树这件事在这个仓里被手写了至少六遍（菜单、部门、地区、分类、导航、鉴权），
// 每一份都带着自己的坑：改入参、叶子挂空 `children`、成环时死循环或静默丢节点。
// 统一到 tree-kit 之后，这些坑只在一个地方踩过并写成了契约（`tree-kit/tests`）。
//
// 这条门禁拦「又写一份」：出现 `childrenByParent` 这类分组表、或 `const buildNode =`
// 这类递归建树函数，就要求改用 tree-kit。判据刻意窄——只有同时出现「树」语义的标识符
// 才报，不误伤 AST 遍历（`permission-meta` 的模板树、`scada-editor` 的绘图图元）。
const TREE_KIT = '@zjarlin/tree-kit'
const HANDROLLED_TREE_PATTERNS = [
  { re: /\bchildrenByParent\w*\s*=\s*new Map/, why: '手写「父 → 子」分组表' },
  { re: /\bconst\s+buildNode\s*=\s*\(/, why: '手写递归建树' },
  // `node.children.push(...)` / `parent.children.push(...)` 才是挂子节点；
  // `children.push(childOf(...))` 这种是在拼请求体数组，与树无关（menu-write.ts 就是）。
  { re: /\.children\.push\(/, why: '手写挂子节点' }
]
/** 树操作所在目录/文件：只有这些位置才查，避免把绘图与 AST 也卷进来。 */
const TREE_KIT_SCOPE = [
  'packages/common/ui-kit/frontend/features/navigation',
  // `ui-kit/frontend/hooks` 已删除：`useForm` 归表单域（`components/form/src/useForm.ts`），
  // `useCache` 归存储端口（`host/storage-cache.ts`）。目录按后缀分组正是要消除的形态，
  // 所以这里不再登记它 —— 若它重新出现，扫描会因为在 scope 里缺失而看得出来。
  'packages/plugin-foundation/std-studio/frontend/plugins/layout',
  'packages/system/system-user/backend',
  'packages/system/system-user/frontend',
  'packages/system/system-area/backend',
  'packages/system/system-auth/backend',
  'packages/system/system-tenant/frontend',
  'packages/biz/iot/iot-device/frontend',
  'packages/biz/iot/iot-device/standalone'
]

export function checkTreeKitUsage(appRoot) {
  const problems = []
  for (const relative of TREE_KIT_SCOPE) {
    const dir = studioDir(appRoot, relative)
    for (const file of walkSources(dir)) {
      if (!/\.(ts|vue)$/.test(file)) continue
      if (/\.test\.|\.spec\.|tests?\//.test(toPosix(relativeOf(appRoot, file)))) continue
      const at = toPosix(relativeOf(appRoot, file))
      // 已经用了 tree-kit 的文件不必再查：它可能确实需要自己控制遍历顺序。
      const text = readFileSync(file, 'utf8')
      if (text.includes(TREE_KIT)) continue
      for (const { re, why } of HANDROLLED_TREE_PATTERNS) {
        if (!re.test(text)) continue
        problems.push(
          `${at}: ${why}。树操作统一用 \`${TREE_KIT}\`（listToTree / treeToList / eachTree / ` +
            `findNode / findPath / filterTree / treeMap / withoutSubtree / removeNode / dropUnreachable），` +
            `它已把「不改入参、叶子不挂空 children、成环不丢节点」写成契约并有用例。`
        )
        break
      }
    }
  }
  return { problems }
}

// —— 第十四条：菜单显隐只有一个判据（后端 `visible` / 源码 `hidden`） ——
//
// 移动壳不挂菜单：`MobileLayout` 只有可选的顶栏 / 导航 / 底栏插槽，要菜单数据就 inject
// `MENU_ITEMS` —— 那是后台侧栏用的**同一份** `NavigationItem[]`（`SessionLayout` 算一次）。
// 所以「PC 显示、手机隐藏」不可能实现，也不该实现：同一行在两端有两种含义，源码里看着
// 「手机不显示」、数据库里却是 `visible = true`，管理员改它没效果，排查时必然误判成采集器漏字段。
//
// 这条门禁拦的是「又想加第二套显隐」：菜单行字段里出现 `mobile*` / `hideOnMobile` /
// `desktopOnly` 这类只对一端有意义的键，或在导航渲染处自己再按屏宽过滤一次。
// 判据刻意窄：只查菜单语义的文件，不误伤「移动壳自己的插槽可见性」（那是 `visible(route)`）。
const MENU_EXCLUSIVE_HIDING_FIELDS = [
  { re: /\bmobileHidden\b/, why: '`mobileHidden`' },
  { re: /\bhideOnMobile\b/, why: '`hideOnMobile`' },
  { re: /\bdesktopOnly\b/, why: '`desktopOnly`' },
  { re: /\bmobileVisible\b/, why: '`mobileVisible`' },
]
/** 菜单语义的落点：菜单行契约、导航计算、菜单项映射。只查这几处。 */
const MENU_SEMANTIC_FILES = [
  'packages/common/ui-kit/frontend/features/navigation',
  'packages/plugin-foundation/std-studio/frontend/plugins/layout/menu.ts',
  'packages/common/infra-ui/permission-meta/frontend/catalog'
]

export function checkSingleMenuVisibility(appRoot) {
  const problems = []
  for (const relativePath of MENU_SEMANTIC_FILES) {
    const target = studioDir(appRoot, relativePath)
    // 夹具里往往只有一部分文件；缺的那个位置不是缺陷，跳过即可。
    if (!existsSync(target)) continue
    const files = statSync(target).isDirectory() ? walkSources(target) : [target]
    for (const file of files) {
      if (!/\.(ts|tsx|mjs|vue)$/.test(file)) continue
      const rel = toPosix(relativeOf(appRoot, file))
      if (/\.test\.|\.spec\.|tests?\//.test(rel)) continue
      const text = readFileSync(file, 'utf8')
      for (const { re, why } of MENU_EXCLUSIVE_HIDING_FIELDS) {
        if (!re.test(text)) continue
        problems.push(
          `${rel}: 菜单里出现了只对一端有意义的显隐字段 ${why}。菜单显隐的唯一判据是后端行的 \`visible\`` +
            `（源码 \`v-meta\` 的 \`hidden\`）：移动壳不挂菜单，要菜单就是 inject \`MENU_ITEMS\`` +
            `（与后台侧栏同一份）。移动端想少一个入口，请不注册 \`MOBILE_NAV_SLOT\` / 不渲染该条目，` +
            `不要给菜单行加第二套显隐。`
        )
        break
      }
      // 拿屏宽去过滤菜单：屏宽属于壳（`useShellLayout` 的 `isMobile`），不属于菜单数据。
      // 只看「同一行里既有屏宽判断又有过滤调用」，避免误伤侧栏抽屉那种「窄屏收起侧栏」的用法。
      const screenFiltered = text
        .split('\n')
        .find((line) => /\b(isMobile|matchMedia)\b/.test(line) && /\.filter\(/.test(line))
      if (screenFiltered !== undefined) {
        problems.push(
          `${rel}: 菜单被按屏宽过滤了（\`${screenFiltered.trim()}\`）。显隐只认后端 \`visible\`，` +
            `屏宽只能决定「这个壳长什么样」，不能决定「这条菜单存不存在」—— 否则 PC 与移动端会从` +
            `同一份数据算出两种菜单。移动壳要缩入口就不注册 \`MOBILE_NAV_SLOT\` 里的条目。`
        )
      }
    }
  }
  return { problems }
}

function relativeOf(appRoot, file) {
  return relative(appRoot, file)
}

// —— 第十五条：测试文件必须放在包/工具自己的 `tests/`（或 `test/`）目录 ——
//
// 与源码同目录的测试有三个实际代价，都在这次整理里真实发生过：
//   1. 每个测试都要写「穿越 frontend/ 子目录」的相对路径；`frontend/` 里任何一次
//      搬文件，测试先红，而且红的是 import 路径不是行为。
//   2. `tsconfig` / 打包器的 `packages/**/*.ts` 通配会把测试一起捞进 program 与产物候选，
//      「哪些文件是交付物」需要逐个排除。
//   3. 找不到测试时测试命令静默通过（glob 空匹配），看起来像全绿。
// 统一到 `tests/` 之后，`bun test tests` / `node --test 'tests/**/*.test.mjs'` 是唯一入口，
// 空目录也会因为「这个包该有测试」而被第 2 条（半成品包）与人工评审发现。
const TEST_FILE_RE = /\.(?:test|spec)\.[cm]?[jt]sx?$/
/** 测试文件可能出现的位置。`tests/` 与 `test/` 都接受：仓里两种写法都有历史存量。 */
const TEST_DIR_RE = /(^|\/)(test|tests|__tests__)\//
/**
 * 测试可能落的目录（相对当前检出形态的仓库根）。
 *
 * 必须是函数而不是常量：`studio/packages` 与 `packages` 的差别由 `appRoot` 决定，
 * 模块级求值时既拿不到 `appRoot`，也会把宿主形状固化进单独检出的流水线。
 */
function testPlacementScope(appRoot) {
  return [
    studioRel(appRoot, 'packages'),
    studioRel(appRoot, 'scripts'),
    'ui/src',
    'ui/scripts',
    'backend-ts/src',
    'backend-ts/scripts',
    'scripts',
    'docs/tools'
  ]
}

// —— 第十六条：生成物一律不进源码目录 ——
//
// 生成物住在 `src/` 里有三个实际代价，所以这条由门禁来守，不靠记忆：
//   1. `src/` 的语义退化成「既能手改、也可能被覆盖」，改一次、下次生成就丢；
//   2. review 时要在几百行 diff 里逐个剔掉重新生成的文件，否则真正的改动看不见；
//   3. `src/**` 的 lint / 索引 / 覆盖率规则会连着生成物一起扫，要么被迫放宽、
//      要么到处写例外。
//
// 判据只认命名约定（`.generated.` / `.bundle.`）：按内容猜「这像不像生成的」会把
// 手写文件误判进来，误报会先一步把这条闸门关掉，比没有闸门更糟。
const GENERATED_FILE_RE = /(?:\.generated\.|\.bundle\.)[cm]?[jt]sx?$/

/** 生成物的合法落点：仓内各包各自一个 `generated/`。 */
const GENERATED_DIR_RE = /(^|\/)generated\//

/** 生成物禁止出现的位置：各端与子仓的源码树（`generated/` 自身不在扫描范围内）。 */
/** 生成物禁止出现的源码树；理由同 `testPlacementScope`，按检出形态求值。 */
function sourceScope(appRoot) {
  return [
    studioRel(appRoot, 'packages'),
    'ui/src',
    'ui/scripts',
    'backend-ts/src',
    'backend-ts/tests',
    'backend-ts/scripts',
    'scripts',
    'docs/tools'
  ]
}

export function checkGeneratorsOutsideSource(appRoot) {
  const problems = []
  let checked = 0
  for (const scope of sourceScope(appRoot)) {
    const root = join(appRoot, scope)
    if (!existsSync(root)) continue
    for (const file of walkSources(root)) {
      checked += 1
      const rel = toPosix(relativeOf(appRoot, file))
      if (!GENERATED_FILE_RE.test(file)) continue
      if (GENERATED_DIR_RE.test(rel)) continue
      problems.push(
        `${rel}: 生成物必须落在所属包的 \`generated/\` 目录，不要放进源码目录。` +
          '生成物与源码同目录时「这个文件能不能手改」只能靠记，review 也要逐个剔掉重生成的文件；' +
          '分到 `generated/` 之后，一条 gitignore + 一条门禁就够了。要改就改生成器的输出路径，不要移动生成物。'
      )
    }
  }
  return { problems, checked }
}

// —— 第十八条：包根不留开发脚手架，制品不含测试与 tsconfig ——
//
// 两类事故都真的发生过（2026-12-02 清理 `biz/iot/{iot-alert,iot-device}`）：
//
//   A. **开发脚手架住进包根**：`preview.config.ts` / `PreviewWrapper.vue` /
//      `link-host-modules.mjs` 这三件是为了让 Preview.js 能预览单个组件而生的，
//      它们必须跟着宿主的目录形状（宿主 `node_modules`、`ui/src`）与依赖布局走。
//      放进业务包之后：包搬迁一层就全断（相对路径失效），而且没有任何 tsconfig 收它们
//      （包 tsconfig 只 include 半边、宿主 tsconfig 的 include 是白名单），
//      于是坏了几个提交都没人发现，还会被 `npm pack` 带进制品。
//      装配知识归宿主：`ui/src/quickstart/`、`ui/scripts/component-shots/`。
//
//   B. **制品里混进测试与 tsconfig**：包按源码发布（不产物化），所以「发什么」
//      完全由 `files` 决定；不写 `files` 时 npm 会把 `tests/`、`*.test.ts`、
//      `tsconfig.json` 一起打进去。跨仓消费方拿到这些东西既没用，又让
//      「这个包到底交付了什么」变得不可读。
//
// 判据都是文件/字段存在性，不看内容。
const DEV_SCAFFOLD_FILES = [
  'preview.config.ts',
  'preview.config.mjs',
  'PreviewWrapper.vue',
  'preview-wrapper.vue',
  'link-host-modules.mjs'
]

/**
 * `files` 里的一个正向条目是否会把这个目录打进制品。
 *
 * npm 的 `files` 语义：目录名 = 递归整棵子树，`*` / `**` 通配，空串 / `.` = 整包。
 * 只有「精确到文件、且不在该目录下」的条目才算不覆盖。
 */
function sweepsIn(entry, dirName) {
  const value = entry.replace(/^\/+|\.\/?$/g, '')
  if (value === '' || value === '.' || value === '*' || value === '**' || value === '**/*') return true
  const top = dirName.split('/')[0]
  if (value === top) return true
  if (value.includes('*')) return true
  return value.startsWith(`${top}/`)
}

export function checkPackageDelivery(appRoot) {
  const problems = []
  let checked = 0
  for (const { dir } of collectPackageDirs(join(appRoot, studioRel(appRoot, 'packages')))) {
    // 只看真实存在的包：没有 package.json 的目录由第 2 条负责报。
    if (!existsSync(join(dir, 'package.json'))) continue
    checked += 1
    for (const scaffold of DEV_SCAFFOLD_FILES) {
      if (!existsSync(join(dir, scaffold))) continue
      problems.push(
        `${toPosix(relativeOf(appRoot, join(dir, scaffold)))}：包根不得放 Preview.js 一类开发脚手架。` +
          '它们要按宿主的目录形状与依赖布局解析（宿主 `node_modules` / `ui/src`），放进业务包会在' +
          '包搬迁后静默失效（没有 tsconfig 收它们），并被 `npm pack` 带进制品。' +
          '单组件预览写进宿主侧：`ui/scripts/component-shots/`（用例 + `fixtures/host.ts`）。'
      )
    }

    const manifest = readManifest(dir)
    if (!manifest || manifest.__error) continue
    const files = manifest.files
    // 纯后端包 / 能力包同样按源码发布，一律要求白名单；唯一例外是显式声明了
    // `files` 之外的打包方式（`prepublish` 产物目录）。这里只要求「有白名单」这一件事。
    if (!Array.isArray(files) || files.length === 0) {
      problems.push(
        `${toPosix(relativeOf(appRoot, join(dir, 'package.json')))}：缺少 \`files\` 白名单。` +
          '本仓的包按源码发布，没写 `files` 时 npm 会把 `tests/`、`*.test.ts`、`tsconfig.json` 一起打进制品；' +
          '跨仓消费方拿到它们既没用，也让「这个包交付了什么」不可读。写法见 `system-auth`（`["frontend","shared"]`）。'
      )
      continue
    }
    // 有测试目录时，白名单必须让测试落不进去。两种合格写法：
    //   A. 正向白名单里根本没有能覆盖到测试目录的条目（`dist` / `frontend` / `README.md` …）；
    //   B. 显式 `!tests` / `!**/tests` 排掉。
    // 判据是「会不会被打进去」，不是「有没有写 `!`」—— 精确白名单不需要多余的排除行。
    for (const dirName of ['tests', 'backend/tests', 'frontend/tests']) {
      if (!existsSync(join(dir, dirName))) continue
      const positive = files.filter((entry) => typeof entry === 'string' && !entry.startsWith('!'))
      const sweptIn = positive.some((entry) => sweepsIn(entry, dirName))
      const excluded = files.some((entry) => entry === `!${dirName}` || entry === `!${dirName}/` ||
        entry === `!${dirName}/**` || entry === '!**/tests')
      if (sweptIn && !excluded) {
        problems.push(
          `${toPosix(relativeOf(appRoot, join(dir, 'package.json')))}：\`files\` 没有排除 \`${dirName}/\`。` +
            '测试不该进制品：它会跟着每一次搬文件改 import，也会让消费方以为这些用例可以在自己仓里跑。' +
            `写成 \`"!${dirName}"\` 即可（npm 的 \`files\` 支持 \`!\` 前缀）。`
        )
      }
    }
  }
  return { problems, checked }
}

export function checkTestPlacement(appRoot) {
  const problems = []
  let checked = 0
  for (const scope of testPlacementScope(appRoot)) {
    for (const file of walkSources(join(appRoot, scope))) {
      if (!TEST_FILE_RE.test(file)) continue
      const rel = toPosix(relativeOf(appRoot, file))
      if (TEST_DIR_RE.test(rel)) {
        checked += 1
        continue
      }
      checked += 1
      problems.push(
        `${rel}: 测试文件必须放在所属包/工具的 \`tests/\`（或 \`test/\`）目录，不要与源码同目录。` +
          `与源码同目录的测试会跟着 \`frontend/\` 的每一次搬文件改 import 路径，也会被 tsconfig 的 ` +
          `\`packages/**/*\` 通配捞进 program；搬进测试目录后「源码 / 测试」一眼可辨，` +
          `测试命令也不再依赖源码子目录结构。`
      )
    }
  }
  return { problems, checked }
}

// —— 第十七条：装了后端半边，就必须出现在生成物里 ——
//
// 三个生成器（`bundle-controllers` / `entities` / `operations`）的判据是
// 「宿主装了哪些包」= `ui/package.json` ∪ `backend-ts/package.json` 的**直接依赖**，
// 不认识包名，也不扫 `studio/packages`。所以「装一个依赖」现在只要改 `ui` 一处：
// 前端半边在，后端半边自动挂上（纯后端包才需要写 `backend-ts`）。
//
// 但这条判据坏起来是静的：bun workspaces 会把成员 hoist 到根 `node_modules`，
// 所以即使某个包被漏掉，`import '@zjarlin/x/controllers'` 照样解析成功 ——
// 症状不是报错，而是端点静默 404（`system-logger` 就这样丢过四个），
// 构建、类型检查、其余用例全绿。
//
// 这条门禁盯两件事，都必须为 0：
//   A. 装了（`ui` 或 `backend-ts` 任一处）且导出后端半边的包，必须出现在对应的
//      生成物里 —— 抓「生成器判据被改窄了」与「生成物过期没重跑」。
//   B. 生成物里出现的包，必须在宿主依赖里 —— 抓「从依赖里删了包但没重新生成」。
// 判据只认「导出了后端半边」的包：纯前端包自然不参与。
const BACKEND_HALF_EXPORTS = ['./controllers', './entities', './operations']
const BACKEND_MANIFESTS = [
  { file: 'backend-ts/generated/controllers.generated.ts', list: 'CONTROLLER_PACKAGES', key: './controllers' },
  { file: 'backend-ts/generated/entities.generated.ts', list: 'ENTITY_PACKAGES', key: './entities' },
  { file: 'backend-ts/generated/operations.generated.ts', list: 'OPERATION_PACKAGES', key: './operations' }
]

/** 读一份清单的 `dependencies`；读不到或不是合法 JSON 时返回 null（= 无法判定，不报）。 */
function dependenciesOf(appRoot, manifestRel) {
  const file = join(appRoot, manifestRel)
  if (!existsSync(file)) return null
  try {
    return new Set(Object.keys(JSON.parse(readFileSync(file, 'utf8')).dependencies ?? {}))
  } catch {
    return null
  }
}

/**
 * 从生成物里取包名清单。
 *
 * 不 import 生成物：它是 TS，而这道门禁由裸 `node` 跑（和 studio 其余脚本一样）。
 * 取的是 `export const XXX_PACKAGES = [ … ] as const` 里的字符串字面量，
 * 生成器只写这一种形状（`renderManifest` 是唯一写入方）。
 */
function generatedPackagesOf(file, listName) {
  if (!existsSync(file)) return null
  const source = readFileSync(file, 'utf8')
  const start = source.indexOf(`export const ${listName}`)
  if (start < 0) return null
  const open = source.indexOf('[', start)
  const close = source.indexOf(']', open)
  if (open < 0 || close < 0) return null
  return new Set([...source.slice(open + 1, close).matchAll(/['"]([^'"]+)['"]/g)].map((match) => match[1]))
}

export function checkBackendHalves(appRoot) {
  const problems = []
  const ui = dependenciesOf(appRoot, 'ui/package.json')
  const backend = dependenciesOf(appRoot, 'backend-ts/package.json')
  // 缺任何一侧清单都不判定：单仓形态 / 夹具里可能只放了一半。
  if (ui === null && backend === null) return { problems, checked: 0 }

  const packagesRoot = studioDir(appRoot, 'packages')
  if (!existsSync(packagesRoot)) return { problems, checked: 0 }

  // 「装了」= 两处任一声明。这正是生成器的判据，两边必须逐字一致。
  const installed = new Set([...(ui ?? []), ...(backend ?? [])])
  const generated = new Map()
  for (const { file, list, key } of BACKEND_MANIFESTS) {
    generated.set(key, { file, packages: generatedPackagesOf(join(appRoot, file), list) })
  }

  let checked = 0
  for (const { dir } of collectPackageDirs(packagesRoot)) {
    const manifest = readManifest(dir)
    if (!manifest?.name || !installed.has(manifest.name)) continue
    const exported = Object.keys(manifest.exports ?? {})
    const halves = BACKEND_HALF_EXPORTS.filter((key) => exported.includes(key))
    if (!halves.length) continue
    checked += 1
    for (const key of halves) {
      const entry = generated.get(key)
      // 生成物不存在（还没跑过 `bun run bundle:all`）不算缺陷：那条链由
      // `tests/contracts/*-manifest.test.ts` 的逐字比对守，这里只查「装了就得出现在里面」。
      if (entry.packages === null) continue
      if (entry.packages.has(manifest.name)) continue
      problems.push(
        `\`${manifest.name}\` 导出 \`${key}\`，宿主也装了它，但 ${entry.file} 里没有这个包：` +
          `端点会静默不挂（线上表现为 404，构建与类型检查全绿）。` +
          `多半是生成器判据被改窄，或改了依赖没跑 \`bun run bundle:all\`。`
      )
    }
  }

  // 反方向：生成物里的包必须仍在宿主依赖里，否则是「删了依赖没重新生成」。
  for (const [key, entry] of generated) {
    if (entry.packages === null) continue
    for (const name of entry.packages) {
      if (installed.has(name)) continue
      problems.push(
        `${entry.file} 里的 \`${name}\` 已经不在宿主依赖里（\`ui\` / \`backend-ts\` 都没有）：` +
          `生成物指向一个没装的模块，跑 \`bun run bundle:all\` 重新生成。`
      )
    }
  }
  return { problems, checked }
}
