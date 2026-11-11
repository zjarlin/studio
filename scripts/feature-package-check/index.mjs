#!/usr/bin/env node
// 「一个功能 = 一个包 = 装一个依赖就完整组装」的门禁。
//
// 这条规则以前只写在文档里，唯一的技术约束是「页面目录要叫对」，于是同一份代码被拆成
// 平行目录各放一半：`src/api/iot/alert/**` + `src/api/iot/push-recipient` +
// `src/views/iot/alert/**` + `src/features/alarm/**` 拼出一个告警。装 `@zjarlin/iot-ui`
// 并不等于装上告警，因为告警的 API 在别的目录、样式在别的地方，换一个宿主就得再拼一遍。
//
// 所以把「完备」定义成可机械判定的六条，逐条必须为 0：
//
//   1. 包清单契约：导出 `./pages` → 包根 `pages.ts`，页面落在 `<包>/src/views`。
//      这是 page-packages.ts 的发现契约；破了它，装上了也静默不注册。
//   2. 半成品包：目录里有 `src/views`，却没有 `package.json` 或没有 pages 入口。
//      这是最危险的一种坏法——文件搬走了、清单没跟着搬，磁盘上看着像功能包，
//      实际既不能被发现、也没有依赖声明，`git submodule update` 之后宿主直接白屏。
//   3. 依赖声明：包内用了 `@ui-kit/*`、`@zjarlin/system-api/*`、别的功能包别名，
//      就必须写进本包清单；否则「只装这一个包」的宿主装不起来。
//   4. 平行目录：`src/views/<切片>/**` 引用的同包实现只服务这一个切片 → 功能被拆成两处，
//      该实现要搬进切片内。被 ≥2 个切片用、或被包外真实调用方用，才算模块级共享。
//   5. 跨切片直连：`views/<A>` 只能经 `views/<B>/public.ts` 依赖 B，不能伸手进 B 的内部文件。
//   6. 悬空引用：包内相对路径 / 别名路径解析不到文件 = 搬家没改完的残留。

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, isAbsolute } from 'node:path'
import { DEFAULT_ALIASES, PACKAGE_PROVIDERS } from './aliases.mjs'

export const CONTRACT = {
  pagesExport: './pages.ts',
  viewsDirective: 'src/views',
  slicePublicEntry: 'public.ts'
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

  for (const { dir, key } of collectPackageDirs(packagesRoot)) {
    const manifest = readManifest(dir)
    const viewsDir = join(dir, CONTRACT.viewsDirective)
    const hasViews = existsSync(viewsDir)
    const pagesExport = manifest?.['exports']?.['./pages']
    if (!manifest && !hasViews) continue
    if (manifest && manifest.__error) {
      problems.push(`${key}：package.json 无法解析（${manifest.__error}）`)
      continue
    }
    // 规则 2：半成品包。搬了目录没搬清单，比「没搬」更危险：看着像包，实际发现不到。
    if (!manifest) {
      problems.push(
        `${key}：只有 ${CONTRACT.viewsDirective}/ 没有 package.json。` +
          `功能必须整包搬（package.json + pages.ts + src/），否则宿主装上也不会被发现。`
      )
      continue
    }
    if (!pagesExport) {
      if (hasViews) {
        problems.push(`${key}（${manifest.name}）：有 ${CONTRACT.viewsDirective}/ 但没有导出 \`./pages\`，页面不会被装配。`)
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
      problems.push(`${key}（${manifest.name}）：页面必须落在 ${CONTRACT.viewsDirective}/（当前目录没有）`)
      continue
    }
    discovered.push({ name: manifest.name, dir, key, manifest, viewsDir })
  }

  const dirsByName = new Map(discovered.map((p) => [p.dir, p]))

  for (const pkg of discovered) {
    const declared = new Set([
      ...Object.keys(pkg.manifest.dependencies ?? {}),
      ...Object.keys(pkg.manifest.peerDependencies ?? {}),
      ...Object.keys(pkg.manifest.devDependencies ?? {})
    ])
    const srcDir = join(pkg.dir, 'src')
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
          const targetSlice = sliceOf(target)
          const relToViews = toPosix(relative(targetPkg.viewsDir, target))
          if (targetPkg.dir !== pkg.dir) {
            // 别的功能包：只能走对方公开入口或包名导出。
            if (relToViews !== CONTRACT.slicePublicEntry) {
              problems.push(`${at} -> ${spec}（跨包直连 ${targetPkg.name} 内部文件；只能走该包 public.ts 或包名导出）`)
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
        `${pkg.name}：${CONTRACT.viewsDirective}/../${root}/ 只服务 views/${[...users][0]}/，功能被拆成两处（应搬进该切片内）`
      )
    }
  }

  // 让「已发现包」去重后返回，供调用方打印摘要。
  for (const pkg of discovered) seen.add(pkg.name)
  return { problems, packages: discovered.map((p) => ({ name: p.name, dir: p.dir })) }
}

/** 找出所有 `src/views` 存在的包目录，用于报告覆盖面。 */
export function summarize(appRoot) {
  const packagesRoot = join(appRoot, 'studio', 'packages')
  if (!existsSync(packagesRoot)) return []
  return collectPackageDirs(packagesRoot)
    .filter(({ dir }) => existsSync(join(dir, CONTRACT.viewsDirective)))
    .map(({ dir, key }) => {
      const manifest = readManifest(dir)
      return { key, name: manifest?.name ?? '(无 package.json)', pages: manifest?.['exports']?.['./pages'] ?? null }
    })
}
