#!/usr/bin/env node
// 新功能包脚手架：把「最小功能模板」落成真实目录。
//
// 为什么需要它（而不是继续复制粘贴）：本仓 101 份包清单里有 1205 条依赖声明。迁移前有
// 19 个包名出现多种版本写法（`vue` 曾同时有 `^3.5.0`、`3.5.44` 与 `3.5.12`）。复制一份
// 旧包会把当时的选择一起复制，于是「新包为什么用 3.5.44」永远没人答得上来。模板只留**模板文件真的 import 了**
// 的那一组依赖（频率数字与口径见 `README.md`，现算用 `frequency.mjs`），其余按需再加。
//
// 用法（在仓库根或 studio 根都行）：
//   node studio/scripts/new-package/index.mjs --kind ui-backend --name @zjarlin/demo-ui \
//     --dir studio/packages/biz/demo-ui --slice demo --title 演示 --route /demo/demo \
//     --description "演示包：最小功能模板。"
//
//   --kind      ui | ui-backend | backend | shared（四类半边组合，见 templates.mjs）
//   --name      包名，必须带 scope（`@zjarlin/...`）
//   --dir       目标目录（相对当前 cwd；目录名必须等于包名 `@zjarlin/` 后面的名字；已存在同名文件即失败，绝不覆盖）
//   --slice     页面切片目录名（kebab；默认取包名最后一段去掉 `-ui`）
//   --title     菜单名（中文，写进 `v-meta`；默认取 slice）
//   --route     routeKey（`/` 开头；默认 `/` + 包名最后一段）
//   --description 包描述（必填，`feature-package-check` 与文档门禁都读它）
//   --dry-run   只打印将要写的文件，不落盘
//
// 退出码：0 成功 / 1 参数错误或目标已存在（打印全部冲突，不写半个包）。
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { KINDS, PLACEHOLDERS, REQUIRED, placeholdersIn, renderKind } from './templates.mjs'
import { catalogOf, workspaceRootOf } from './catalog.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))

const USAGE = `用法：node studio/scripts/new-package/index.mjs --kind <${KINDS.join('|')}> --name <@scope/pkg> --dir <目标目录> \\
  [--slice <kebab>] [--title <菜单名>] [--route </前缀>] [--description <包描述>] [--dry-run]`

function parseArgs(argv) {
  const flags = new Map()
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) throw new Error(`无法识别的参数：${arg}`)
    const key = arg.slice(2)
    if (key === 'dry-run') {
      flags.set(key, true)
      continue
    }
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) throw new Error(`--${key} 缺少取值`)
    flags.set(key, value)
    i += 1
  }
  return flags
}

/** `@zjarlin/system-post-ui` → `system-post`；`@zjarlin/demo` → `demo`。 */
export function kebabOfName(name) {
  const bare = name.includes('/') ? name.slice(name.indexOf('/') + 1) : name
  return bare.replace(/-ui$/, '')
}

/** `system-post` → `SystemPost`。 */
export function pascalOf(kebab) {
  return kebab
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
}

const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
const PACKAGE = /^@[a-z][a-z0-9]*(-[a-z0-9]+)*\/[a-z][a-z0-9]*(-[a-z0-9]+)*$/

export function plan(options) {
  const problems = []
  if (!KINDS.includes(options.kind)) problems.push(`--kind 必须是 ${KINDS.join(' / ')}（收到 ${options.kind ?? '(空)'}）`)
  if (!PACKAGE.test(options.name ?? '')) problems.push(`--name 必须是带 scope 的 kebab 包名（如 @zjarlin/system-post-ui）`)
  if (!options.dir) problems.push('--dir 必填')
  // 与 naming-check 同一条规矩：`@zjarlin/<名字>` 必须落在名为 `<名字>` 的目录里。
  if (options.dir && options.name?.startsWith('@zjarlin/')) {
    const declared = options.name.slice('@zjarlin/'.length)
    const dirName = basename(options.dir)
    if (!KEBAB.test(dirName)) {
      problems.push(`--dir 的目录名必须是 kebab（收到 ${dirName}）`)
    } else if (dirName !== declared) {
      problems.push(`--dir 的目录名 \`${dirName}\` 必须与包名 \`${options.name}\` 一致（\`${declared}\`）`)
    }
  }
  if (!KEBAB.test(options.slice ?? '')) problems.push(`--slice 必须是 kebab（收到 ${options.slice ?? '(空)'}）`)
  if (!options.route?.startsWith('/')) problems.push('--route 必须以 `/` 开头（与 Kotlin `routeKey` 同形）')
  if (!options.description?.trim()) problems.push('--description 必填：包清单与文档门禁都读它')
  const missing = REQUIRED.filter((key) => !options[key])
  for (const key of missing) if (!problems.some((p) => p.includes(`--${key === 'slice' ? 'slice' : key}`))) problems.push(`缺少 ${key}`)
  return problems
}

function main() {
  let flags
  try {
    flags = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`[new-package] ${error.message}\n${USAGE}`)
    process.exit(1)
  }
  if (flags.has('help')) {
    console.log(USAGE)
    return
  }

  const name = flags.get('name')
  const kind = flags.get('kind')
  const kebab = name ? kebabOfName(name) : ''
  const pascal = kebab ? pascalOf(kebab) : ''
  const options = {
    kind,
    name,
    dir: flags.get('dir') ?? '',
    pascal,
    kebab,
    slice: flags.get('slice') ?? kebab,
    title: flags.get('title') ?? flags.get('slice') ?? kebab,
    route: flags.get('route') ?? (kebab ? `/${kebab}` : ''),
    description: flags.get('description') ?? ''
  }

  const problems = plan(options)
  if (problems.length) {
    console.error(`[new-package] 参数不合格 ${problems.length} 项：`)
    for (const problem of problems) console.error(`  - ${problem}`)
    console.error(USAGE)
    process.exit(1)
  }

  const files = renderKind(kind, options)
  const leftover = placeholdersIn(files)
  if (leftover.length) {
    // 占位符漏替换等于把模板塞进源码，比不生成更糟：能编译、能跑，只是名字全错。
    console.error(`[new-package] 渲染后仍有占位符残留（模板有 bug）：\n  ${leftover.join('\n  ')}`)
    process.exit(1)
  }
  void PLACEHOLDERS

  const target = resolve(flags.get('dir'))
  const conflicts = Object.keys(files).filter((file) => existsSync(join(target, file)))
  if (conflicts.length) {
    console.error(`[new-package] 目标里已有 ${conflicts.length} 个同名文件，拒绝覆盖（${target}）：`)
    for (const file of conflicts) console.error(`  - ${file}`)
    process.exit(1)
  }

  // 模板的清单写 `catalog:<组>`：根清单缺组或缺条目时，`bun install` 会报
  // `is not in the catalog`，而错误发生在安装时、离生成点很远，所以这里提前提醒。
  // 只提醒、不失败 —— 目录可能是给另一个工作区准备的。
  const root = workspaceRootOf(HERE)
  if (root !== null) {
    const { manifest: rootManifest } = catalogOf(root)
    const manifest = JSON.parse(files['package.json'])
    const missing = []
    const fields = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
    for (const field of fields) {
      for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
        if (typeof spec !== 'string' || !spec.startsWith('catalog:')) continue
        const group = spec.slice('catalog:'.length)
        const table = group === '' ? rootManifest.catalog : rootManifest.catalogs?.[group]
        if (!table || !Object.hasOwn(table, name)) missing.push(group ? `catalog:${group}/${name}` : name)
      }
    }
    if (missing.length) {
      const unique = [...new Set(missing)]
      console.error(`[new-package] 工作区根 ${root} 的 catalogs 里缺 ${unique.length} 项：${unique.join(', ')}`)
      console.error('  `bun install` 会报 `is not in the catalog`。先用 catalog.mjs --emit 核对并写进根清单。')
    }
  }

  if (flags.get('dry-run')) {
    console.log(`[new-package] --dry-run：将写入 ${target}：`)
    for (const file of Object.keys(files)) console.log(`  ${file}`)
    return
  }

  for (const [file, content] of Object.entries(files)) {
    const full = join(target, file)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content)
  }

  // 相对路径只在目标落在 cwd 之内才有意义；落在 /tmp 这类外部目录时直接打印绝对路径，
  // 否则得到一串 `../../../../../tmp/...`，照着敲一定出错。
  const rel = relative(process.cwd(), target).split('\\').join('/')
  const pkgDir = rel && !rel.startsWith('..') ? rel : target
  console.log(`[new-package] 已生成 ${Object.keys(files).length} 个文件 → ${pkgDir}（kind=${kind}）`)
  console.log('')
  // 步骤编号必须是连着的：`--kind backend` 没有页面那一步，写死 1/2/3 就会出现「跳过 2」。
  const steps = []
  steps.push(`宿主装配：在 ui/package.json 声明 "${name}": "workspace:*"（或 file: 指向本目录）`)
  if (kind === 'ui' || kind === 'ui-backend') {
    steps.push(`页面：把 frontend/views/${options.slice}/index.vue 的 v-meta 改成真实的 parentName / name`)
  }
  if (kind === 'backend' || kind === 'ui-backend') {
    steps.push('端点：backend/controller 里已经挂了一条 GET .../page，其余端点按需加')
    steps.push('装配表：跑 `bun run bundle:controllers`，不要手改 controllers.generated.ts')
  }
  steps.push(`验收：bun run --cwd ${pkgDir} typecheck && bun run --cwd ${pkgDir} test`)
  steps.push('门禁：node studio/scripts/feature-package-check/cli.mjs && node studio/scripts/naming-check/cli.mjs')
  console.log('下一步：')
  steps.forEach((step, i) => console.log(`  ${i + 1}. ${step}`))
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) main()
