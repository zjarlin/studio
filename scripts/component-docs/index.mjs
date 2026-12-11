#!/usr/bin/env node
// 「组件的文档和截图必须是它自己的一部分」的门禁。
//
// 这条约束写在 AGENTS.md 里，但只靠文档约定防不住：本轮就把 37 张截图放进了集中目录
// `ui-kit/docs/components/`，而 27 个组件根本没有 README —— 读一个组件要跳三处，
// 图片和实现的对应关系只能靠文件名记忆维持。约定越像「风格建议」，越容易在下一次赶工时被绕过。
//
// 判据全都可以机械检查，逐条必须为 0：
//
//   1. 目录即组件：`frontend/components/<component-name>/` 有源码，就必须有 `README.md`。
//      高阶组合件住在唯一允许的分组 `frontend/components/high-level/<component-name>/`，规则不变；
//      分组目录本身不是组件（没有源码，也就不要求 README 与截图），且只允许一层。
//   2. 截图归属：README 引用的图片必须是 `./docs/*.png`，落在组件自己的目录下。
//      引用 `../../docs/` 或跨组件路径 = 图片又跑回了集中目录。
//   3. 图与文对应：`docs/*.png` 里每张图都要在 README 里被引用。
//      没人引用的图等于死文件——改组件时不会有人想起来同步它。
//   4. 不许没有交代：既没有图、也没写「没有截图 / 为什么没有」的组件视为未完成。
//      依赖外部密钥、真实后端、硬件的组件可以没有图，但必须说清原因。
//   5. 链接可达：README 里指向本仓的相对链接必须能解析到真实文件。
//   6. 索引完整：包级 `README.md` 必须链接到每个组件自己的 README。
//   7. 表不对空：README 表格里写的 prop / 事件名必须在源码里真的存在。
//      改名、删 prop 时最容易漏掉文档；这种错读者按文档写代码会直接不生效，
//      而作者看 diff 只会看到「改了一个 props」。
//      没有这一条，新组件会「有文档但进不去」——人从包首页根本发现不了它。
//
// 只查结构与归属，不判断文档质量——那是评审的事。

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

/** 组件目录的默认位置；宿主 ui-kit、独立组件包都用这一层。 */
export const COMPONENT_DIRS = [
  'packages/common/ui-kit/frontend/components',
  'packages/common/components/icon-rail',
  'packages/common/components/finder',
  // 驾驶舱槽位：组件住在 `frontend/components/<name>/`，与 ui-kit 同一布局。
  'packages/common/components/large-screen-cockpit/frontend/components',
  // ui-kit 组件拆分后的功能包。每包只放一类组件，文档与截图必须跟着源码走。
  'packages/common/components/ui-icon/frontend',
  'packages/common/components/ui-overlay/frontend',
  'packages/common/components/ui-uploader/frontend',
  'packages/common/components/ui-editor/frontend',
  'packages/common/components/ui-map-picker/frontend',
  'packages/common/components/ui-compose/frontend/components',
  'packages/common/infra-ui/ui-data-view/frontend',
  'packages/common/infra-ui/ui-form-kit/frontend',
  'packages/common/infra-ui/navigation/frontend/components',
  // 领域包里的组件：`DictTag` / `DictSelect` 从 ui-kit 搬到字典域后，文档与截图跟着实现走，
  // 就必须继续被这条门禁盯着 —— 否则「搬走即失守」，下次改它没人发现文档腐化。
  'packages/system/system-dict/frontend/components'
]

const read = (p) => readFileSync(p, 'utf8')
const isDir = (p) => existsSync(p) && statSync(p).isDirectory()
const images = (text) =>
  [...text.matchAll(/!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((m) => m[1])
const links = (text) =>
  [...text.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((m) => m[1])
/** 外部 / 内联资源不需要落在仓库里。 */
const isExternal = (href) => /^(https?:|data:|mailto:|#)/.test(href)

const SOURCE_FILE = /\.(vue|ts|tsx)$/
const entriesOf = (dir) =>
  readdirSync(dir).filter((name) => name !== 'node_modules' && !name.startsWith('.'))
const isSourceFile = (dir, name) => SOURCE_FILE.test(name) && !isDir(join(dir, name))
const hasSource = (dir) => entriesOf(dir).some((name) => isSourceFile(dir, name))
/** 分组目录：没有直接源码，除 README 外不夹带其它文件。 */
const isGroupDir = (dir) =>
  !hasSource(dir) && !entriesOf(dir).some((name) => !isDir(join(dir, name)) && name !== 'README.md')

/**
 * 收集一个 components 根下的组件单元。
 *
 * 目录规则只有两条：
 *
 *   - **有直接源码**：它是组件，源码/README/docs 必须同目录；
 *   - **没有直接源码、且除 README 外没有别的文件**：它是分组目录（如 `high-level/`），
 *     它的直接子目录才是组件。分组目录自己不是组件，不要求截图，也不进组件索引。
 *
 * 分组**只允许一层**（`components/high-level/<component-name>/`）。再往下还有目录说明该拆成独立包，
 * 所以这里不继续下钻 —— 门禁静默漏检一个深层组件，比让作者以为「套得越深越有组织」更安全。
 * 同理，只有 `docs/` 的历史残留目录既没有源码也不是分组，直接跳过（与迁移前行为一致）。
 */
function collectUnits(base) {
  const units = []
  for (const name of entriesOf(base)) {
    if (name === 'types' || name === 'assets') continue
    const dir = join(base, name)
    if (!isDir(dir)) continue
    if (hasSource(dir)) {
      units.push(dir)
      continue
    }
    if (!isGroupDir(dir)) continue
    for (const sub of entriesOf(dir)) {
      const child = join(dir, sub)
      if (isDir(child) && hasSource(child)) units.push(child)
    }
  }
  return units
}

/**
 * 一个「组件单元」= 一个含 README 的目录。
 *
 * 为什么把 icon-rail / finder 也算进来：它们是独立发布的组件包，
 * 同一个约束（文档跟着实现走）没有理由只对 ui-kit 生效。
 */
function componentUnits(studioRoot) {
  const units = []
  for (const rel of COMPONENT_DIRS) {
    const base = join(studioRoot, rel)
    if (!isDir(base)) continue
    // ui-kit 的 components/ 下一层是组件或分组；另外两个目录本身就是组件包。
    // 用 endsWith 而不是 includes：`packages/common/components/icon-rail` 也含 `/components`，
    // 按 includes 判会把独立组件包当成「组件容器」，进去找它下面的组件目录（一个也找不到）。
    if (rel.endsWith('/components') || rel.endsWith('/frontend')) units.push(...collectUnits(base))
    else units.push(base)
  }
  return units
}

/** 方向 1、2、3、4：README 与截图的归属。 */
export function checkUnit(dir, problems = []) {
  const name = dir.split('/').slice(-1)[0]
  const readmeFile = join(dir, 'README.md')
  const docsDir = join(dir, 'docs')
  const shots = isDir(docsDir) ? readdirSync(docsDir).filter((f) => f.endsWith('.png')) : []

  if (!existsSync(readmeFile)) {
    // 只有 docs/ 或只有源码都算坏：这正是「截图跑丢」和「文档没跟上」两种事故。
    problems.push(`${name}: 缺少 README.md（组件文档必须和实现同目录）`)
    return problems
  }

  const text = read(readmeFile)
  const referenced = images(text)

  for (const href of referenced) {
    if (isExternal(href)) continue
    if (!href.startsWith('./docs/')) {
      problems.push(
        `${name}: README 引用的截图不在 ./docs/ 下（${href}）。` +
          `图片必须落在组件自己的 docs/，不能用 ../ 指向集中目录。`
      )
      continue
    }
    if (!existsSync(resolve(dirname(readmeFile), href))) {
      problems.push(`${name}: README 引用了不存在的图片 ${href}`)
    }
  }

  const referencedNames = new Set(
    referenced.filter((h) => h.startsWith('./docs/')).map((h) => h.slice('./docs/'.length))
  )
  for (const shot of shots) {
    if (!referencedNames.has(shot)) {
      problems.push(`${name}: docs/${shot} 没有被 README 引用（死文件，改组件时不会有人同步它）`)
    }
  }

  const hasShot = shots.length > 0 && referencedNames.size > 0
  const explains = /没有截图|无法截图|为什么没有/.test(text)
  if (!hasShot && !explains) {
    problems.push(
      `${name}: 既没有截图，也没有说明「为什么没有」。` +
        `依赖外部密钥 / 真实后端 / 硬件的组件可以没有图，但要在 README 里写明原因。`
    )
  }

  return problems
}

/** 方向 5：README 里的相对链接可达。 */
export function checkLinks(dir, problems = []) {
  const readmeFile = join(dir, 'README.md')
  if (!existsSync(readmeFile)) return problems
  const name = dir.split('/').slice(-1)[0]
  for (const href of links(read(readmeFile))) {
    if (isExternal(href)) continue
    const clean = decodeURI(href.split('#')[0].split('?')[0])
    if (!clean) continue
    if (!existsSync(resolve(dirname(readmeFile), clean))) {
      problems.push(`${name}: README 链接指向不存在的路径 ${href}`)
    }
  }
  return problems
}

/**
 * 方向 6：包级 README 的组件索引必须覆盖全部组件。
 *
 * 只要求「每个组件至少在索引里出现一次」，不校验列顺序、描述文字：
 * 那是排版偏好，用门禁管排版只会让人去改措辞而不是修文档。
 */
export function checkIndexes(studioRoot, problems = []) {
  for (const rel of COMPONENT_DIRS) {
    const base = join(studioRoot, rel)
    if (!isDir(base) || (!rel.endsWith('/components') && !rel.endsWith('/frontend'))) continue
    // 包级 README 在 `frontend/` 的上一层：components 目录位于
    // `<pkg>/frontend/components/`，索引在 `<pkg>/README.md`。
    const indexFile = rel.endsWith('/frontend')
      ? join(studioRoot, rel, '../README.md')
      : join(studioRoot, rel, '../../README.md')
    if (!existsSync(indexFile)) {
      problems.push(`缺少包级 README（${relative(studioRoot, indexFile)}），组件索引无从登记`)
      continue
    }
    const text = read(indexFile)
    // 按**解析后的真实文件**比对，而不是按组件名：组件可以住在分组目录里
    // （`./frontend/components/high-level/auth/README.md`），名字匹配会把两种位置混为一谈。
    const linked = new Set(
      [...text.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)]
        .map((m) => m[1])
        .filter((href) => !isExternal(href))
        .map((href) => resolve(dirname(indexFile), decodeURI(href.split('#')[0].split('?')[0])))
    )
    for (const dir of collectUnits(base)) {
      if (linked.has(resolve(join(dir, 'README.md')))) continue
      const rel = relative(dirname(indexFile), join(dir, 'README.md')).split('\\').join('/')
      const name = dir.split('/').slice(-1)[0]
      problems.push(
        `包级 README 没有登记组件 ${name}：` +
          `在组件表里加一行 \`[\`${name}\`](./${rel})\`。` +
          `有文档但索引里点不到，等于没有。`
      )
    }
  }
  return problems
}

/**
 * 方向 7：README 表格里的 prop / 事件名必须出现在源码里。
 *
 * 只查「名字是否存在」，不比对类型与默认值：那需要真正的类型信息，
 * 正则做不准，做不准的检查只会产生噪音。名字对不上是文档腐化里最常见、
 * 也最容易自动抓的一种。
 *
 * 表格里第一列是 `default` / `footer` 这类插槽名时跳过：插槽不进 props 定义。
 */
const SLOT_NAMES = new Set([
  'default',
  'footer',
  'header',
  'icon',
  'actions',
  'preview',
  'fallback',
  'empty',
  'title'
])
export function checkPropTables(dir, problems = []) {
  const readmeFile = join(dir, 'README.md')
  if (!existsSync(readmeFile)) return problems
  const text = read(readmeFile)
  const mentioned = [...text.matchAll(/^\| `([A-Za-z][\w]*)`/gm)].map((m) => m[1])
  if (!mentioned.length) return problems

  // 组件目录里的全部源码（含 src/ 与子目录实现）。
  const sources = []
  const walk = (current) => {
    for (const entry of readdirSync(current)) {
      if (entry === 'docs' || entry === 'node_modules') continue
      const full = join(current, entry)
      if (isDir(full)) walk(full)
      else if (/\.(vue|ts|tsx)$/.test(entry) && entry !== 'README.md') sources.push(read(full))
    }
  }
  walk(dir)
  const body = sources.join('\n')
  const name = dir.split('/').slice(-1)[0]

  for (const prop of new Set(mentioned)) {
    if (SLOT_NAMES.has(prop)) continue
    // prop 名既可能出现在 props 定义里，也可能出现在 emits / 插槽作用域里（如 `data`）。
    // 用词边界匹配，避免 `title` 命中 `titleText` 之类的巧合。
    if (!new RegExp(`\\b${prop}\\b`).test(body)) {
      problems.push(
        `${name}: README 表格里的 \`${prop}\` 在源码里找不到同名 prop / 事件。` +
          `改名或删除 prop 时请同步文档，否则读者按文档写代码不会生效。`
      )
    }
  }
  return problems
}

/** 全量检查。 */
export function checkComponentDocs({ studioRoot }) {
  const problems = []
  let units = 0
  let withShots = 0
  for (const dir of componentUnits(studioRoot)) {
    // 只认「有源码的组件目录」：README.md / docs 这些文件不是单元。
    const hasSource = readdirSync(dir).some(
      (f) => f.endsWith('.vue') || f.endsWith('.ts') || f.endsWith('.tsx')
    )
    if (!hasSource) continue
    units += 1
    checkUnit(dir, problems)
    checkLinks(dir, problems)
    checkPropTables(dir, problems)
    if (
      isDir(join(dir, 'docs')) &&
      readdirSync(join(dir, 'docs')).some((f) => f.endsWith('.png'))
    ) {
      withShots += 1
    }
  }
  checkIndexes(studioRoot, problems)
  return { problems, units, withShots }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const studioRoot = resolve(dirname(new URL(import.meta.url).pathname), '../..')
  const { problems, units, withShots } = checkComponentDocs({ studioRoot })
  if (problems.length) {
    console.log(`[component-docs] 失败 ${problems.length} 条：`)
    for (const p of problems) console.log(`  ✗ ${p}`)
    process.exit(1)
  }
  console.log(`[component-docs] 通过：${units} 个组件，${withShots} 个自带截图。`)
}
