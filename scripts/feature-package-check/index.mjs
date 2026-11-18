#!/usr/bin/env node
// 「一个功能 = 一个包 = 装一个依赖就完整组装」的门禁。
//
// 这条规则以前只写在文档里，唯一的技术约束是「页面目录要叫对」，于是同一份代码被拆成
// 平行目录各放一半：`src/api/iot/alert/**` + `src/api/iot/push-recipient` +
// `src/views/iot/alert/**` + `src/features/alarm/**` 拼出一个告警。装 `@zjarlin/iot-ui`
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
//   3. 依赖声明：包内用了 `@ui-kit/*`、`@zjarlin/system-api/*`、别的功能包别名，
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
//   9. 页面锚点只写名字（`checkPageAnchorSettings`）：`v-meta` 只允许 `parentName` + `name`。
//      目录 URL 归宿主 `ui/pages.config.json` 的 `directories`，退役开关等页面字段归包根
//      `pages.config.json` 的 `pages`——页面自带 `parent` / `path` / `hidden` 之类直接报错，
//      旧名 `group` 也报（改成 `parentName`）。由 ≥2 个包供页面的中文目录必须在宿主目录表里
//      登记：URL 若由某一页钉住，那一页跟着它的包下线就退回中文名拼音，旧目录行认不到 →
//      停用、目录上的角色授权丢失、下面的页面从侧栏消失。这是「一个功能一个包」能不能随时拆
//      的前提——拆包不该改变任何一个 URL。

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, isAbsolute } from 'node:path'
import { DEFAULT_ALIASES, PACKAGE_PROVIDERS } from './aliases.mjs'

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
    prefix.endsWith('/') ? toPosix(isAbsolute(target) ? target : join(appRoot, target)) : toPosix(join(appRoot, target))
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

export function collectPackageDirs(packagesRoot) {
  const out = []
  for (const bucket of readdirSync(packagesRoot, { withFileTypes: true })) {
    if (!bucket.isDirectory()) continue
    const bucketDir = join(packagesRoot, bucket.name)
    for (const entry of readdirSync(bucketDir, { withFileTypes: true })) {
      if (entry.isDirectory()) out.push({ dir: join(bucketDir, entry.name), key: `${bucket.name}/${entry.name}` })
    }
  }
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
  const packagesRoot = join(appRoot, 'studio', 'packages')
  if (!existsSync(packagesRoot)) return { problems: [`找不到页面包目录：${toPosix(relative(appRoot, packagesRoot))}`], packages: [] }
  const resolveSpec = createResolver(appRoot, options.aliases ?? DEFAULT_ALIASES)

  // 全仓调用方索引：用来区分「只有本切片在用」和「模块级共享」。
  const scanRoots = [join(appRoot, 'studio', 'packages'), join(appRoot, 'ui', 'src')].filter(existsSync)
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
          `功能必须整包搬（package.json + pages.ts + ${views.viewsDirective}/），否则宿主装上也不会被发现。`
      )
      continue
    }
    if (!pagesExport) {
      if (hasViews) {
        problems.push(`${key}（${manifest.name}）：有 ${views.viewsDirective}/ 但没有导出 \`./pages\`，页面不会被装配。`)
      }
      continue
    }
    // 规则 1：包清单契约。
    if (pagesExport !== CONTRACT.pagesExport) {
      problems.push(`${key}（${manifest.name}）：\`exports['./pages']\` 必须是 \`${CONTRACT.pagesExport}\`（当前 ${pagesExport}）`)
      continue
    }
    const entry = join(dir, CONTRACT.pagesExport)
    if (!existsSync(entry)) {
      problems.push(`${key}（${manifest.name}）：${CONTRACT.pagesExport} 不存在`)
      continue
    }
    if (!hasViews) {
      problems.push(`${key}（${manifest.name}）：页面必须落在 ${viewsDirs}（当前两个目录都没有）`)
      continue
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
  const packagesRoot = join(appRoot, 'studio', 'packages')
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
// 只有线上点菜单时才是空页。water-treatment 就是这样丢了 5 个页面
// （iot/alert/{config,record,recipient}、iot/rule/{engine,databridge}）。
//
// 为什么不能只按「菜单前缀」判定：`iot/` 这种宽前缀会被 `@zjarlin/iot-ui` 覆盖，
// 告警/规则整个包都没装，前缀判定照样绿——它对本次事故完全失效。
//
// 所以按 component 判定。component 的「现行」状态由仓库里写下的两种事实合成：
//
//   A. 显式状态改写（iot-platform 的写法）。按版本顺序重放迁移，只认真的动了状态的语句：
//      `SET ... "status" = 0 / "visible" = FALSE` 停用，`= 1 / TRUE` 启用；语句里
//      `SET "component" = 'x'` 的 x 是新锚点（随该语句的显隐状态），同语句 `WHERE`
//      里的旧路径被改写走、记停用；只按列表启停（没有 `SET "component"`）的语句
//      让这批路径直接取语句状态。只改排序/名称/图标的语句不动状态。
//   B. 白名单放行（water-treatment 的写法）。`NOT (... "component" LIKE 'x/%' ...)` 里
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
  const roots = [join(appRoot, 'backend/src/main/resources/db/migration'), join(appRoot, 'studio/lib')]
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
  const packagesRoot = join(appRoot, 'studio/packages')
  if (!existsSync(packagesRoot)) return { providers, installed: readInstalledPackages(appRoot) }
  const installed = readInstalledPackages(appRoot)
  for (const { dir } of collectPackageDirs(packagesRoot)) {
    const manifest = readManifest(dir)
    if (!manifest?.name || manifest.exports?.['./pages'] !== CONTRACT.pagesExport) continue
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

// —— 页面锚点只写名字：目录 URL 归宿主目录表，退役开关归包内配置 ——
//
// `v-meta` 只回答两件事：这页叫什么（`name`）、挂在哪个中文目录下（`parentName`）。
// 目录的 URL 与页面的功能性字段（`path` / `hidden` / `disabled` / `button` / `permission` /
// `keepAlive` / `alwaysShow` / `icon` / `order`）不写在模板里：
//   * 中文目录名 → URL 前缀由宿主 `ui/pages.config.json` 的 `directories` 决定；
//   * 页面自己的覆盖字段落在包根 `pages.config.json` 的 `pages`，跟着提供页面的包一起走。
//
// 为什么必须分开放：目录属于**应用的路由命名空间**，不归任何页面包。URL 一旦由某个页面上的
// `parent` 钉住，那一页跟着它的包一起下线，目录就退回中文名拼音——`system_menu` 里旧目录行按
// URL 认领不到 → 停用，`role_menu_mapping` 上的目录授权一并失效，下面所有页面从侧栏消失。
// 这条也是「一个功能一个包」能不能随时拆的前提：拆包不该改变任何一个 URL。
//
// 于是规则分两半：
//   A. 页面锚点（文件里第一个 `v-meta` 对象，以及任何带 `parentName` / `group` 的对象）只许写
//      `name` / `parentName`。写了 `parent` 等页面功能字段就报错，并指路包内配置；旧名 `group`
//      单独报、指路 `parentName`。按钮上的 `v-meta`（无 parentName 且不是首个对象）不参与——
//      按钮写 `permission` 是既有合法写法。
//   B. 由 ≥2 个包供页面的中文目录必须在宿主 `ui/pages.config.json` 的 `directories` 里登记；
//      单包独占的目录不强制（包不在，页面也不在，URL 不会漂）。

/** 页面锚点里不许出现的键：要么归宿主目录表，要么归包内 `pages.config.json` 的 `pages`。 */
const PAGE_ANCHOR_FORBIDDEN = [
  'parent',
  'path',
  'hidden',
  'disabled',
  'button',
  'permission',
  'keepAlive',
  'alwaysShow',
  'icon',
  'order'
]

export function checkPageAnchorSettings(appRoot) {
  const problems = []
  const packagesRoot = join(appRoot, 'studio', 'packages')
  if (!existsSync(packagesRoot)) return { problems }

  const dirs = new Map() // 中文目录名 → { packages:Set<key>, pages:Set<component> }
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
        for (const field of PAGE_ANCHOR_FORBIDDEN) {
          if (!Object.hasOwn(fields, field)) continue
          problems.push(
            `${at}（${key} 的 \`${component}\`）的页面锚点写了 \`${field}\`：页面锚点只写 ` +
              `\`parentName\` + \`name\`。目录 URL 归宿主 ui/pages.config.json 的 directories，` +
              `其余字段写进本包 \`pages.config.json\` 的 \`pages\`。`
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
        const entry = dirs.get(parentName) ?? { packages: new Set(), pages: new Set() }
        entry.packages.add(key)
        entry.pages.add(component)
        dirs.set(parentName, entry)
      })
    }
  }

  // 宿主目录表：中文目录名 → URL 前缀。文件不存在 = 空表（所有目录都算未登记）。
  const registered = new Set()
  const hostConfigFile = join(appRoot, 'ui', 'pages.config.json')
  if (existsSync(hostConfigFile)) {
    let parsed
    try {
      parsed = JSON.parse(readFileSync(hostConfigFile, 'utf8'))
    } catch (error) {
      problems.push(`ui/pages.config.json 不是合法 JSON：${error.message}`)
    }
    const directories = parsed?.directories
    if (directories && typeof directories === 'object' && !Array.isArray(directories)) {
      for (const name of Object.keys(directories)) registered.add(name)
    }
  }

  for (const [name, { packages, pages }] of [...dirs].sort()) {
    // 单包独占的目录不会因为拆包漂（包不在，页面也不在），不强制登记。
    if (packages.size < 2) continue
    if (registered.has(name)) continue
    const owners = [...packages].sort()
    const pageList = [...pages].sort()
    const sample = pageList.slice(0, 4).map((c) => `\`${c}\``).join('、')
    const more = pageList.length > 4 ? ` 等 ${pageList.length} 个页面` : ''
    problems.push(
      `目录「${name}」由 ${owners.join('、')} 共 ${owners.length} 个包供页面（${sample}${more}），` +
        `但宿主 ui/pages.config.json 的 directories 里没有登记它：目录 URL 不再由某一页钉住，` +
        `未登记就退回中文名拼音——system_menu 里旧目录行按 URL 认不到会停用，` +
        `role_menu_mapping 上的目录授权一并丢失，下面的页面从侧栏消失。` +
        `请在宿主 \`ui/pages.config.json\` 的 \`directories\` 里登记 \`${name}: '<URL>'\`。`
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
// 干净检出上 `npm ci` 直接失败；本地则因为 node_modules 里留着上一轮的软链，看着一切正常。
// water-treatment 的 main 一度就是这样：`7ca17d7` 加了 `@zjarlin/axios-configuration`，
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
  const studioRoot = toPosix(join(appRoot, 'studio'))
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
