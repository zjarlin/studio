#!/usr/bin/env node
// 「组件的文档和截图必须是它自己的一部分」的门禁。
//
// 这条约束写在 AGENTS.md 里，但只靠文档约定防不住：本轮就把 37 张截图放进了集中目录
// `ui-kit/docs/components/`，而 27 个组件根本没有 README —— 读一个组件要跳三处，
// 图片和实现的对应关系只能靠文件名记忆维持。约定越像「风格建议」，越容易在下一次赶工时被绕过。
//
// 判据全都可以机械检查，逐条必须为 0：
//
//   1. 目录即组件：`frontend/components/<Name>/` 有源码，就必须有 `README.md`。
//   2. 截图归属：README 引用的图片必须是 `./docs/*.png`，落在组件自己的目录下。
//      引用 `../../docs/` 或跨组件路径 = 图片又跑回了集中目录。
//   3. 图与文对应：`docs/*.png` 里每张图都要在 README 里被引用。
//      没人引用的图等于死文件——改组件时不会有人想起来同步它。
//   4. 不许没有交代：既没有图、也没写「没有截图 / 为什么没有」的组件视为未完成。
//      依赖外部密钥、真实后端、硬件的组件可以没有图，但必须说清原因。
//   5. 链接可达：README 里指向本仓的相对链接必须能解析到真实文件。
//
// 只查结构与归属，不判断文档质量——那是评审的事。

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

/** 组件目录的默认位置；宿主 ui-kit、独立组件包都用这一层。 */
export const COMPONENT_DIRS = [
  'packages/common/ui-kit/frontend/components',
  'packages/common/icon-rail',
  'packages/common/column-browser'
]

const read = (p) => readFileSync(p, 'utf8')
const isDir = (p) => existsSync(p) && statSync(p).isDirectory()
const images = (text) =>
  [...text.matchAll(/!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((m) => m[1])
const links = (text) =>
  [...text.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((m) => m[1])
/** 外部 / 内联资源不需要落在仓库里。 */
const isExternal = (href) => /^(https?:|data:|mailto:|#)/.test(href)

/**
 * 一个「组件单元」= 一个含 README 的目录。
 *
 * 为什么把 icon-rail / column-browser 也算进来：它们是独立发布的组件包，
 * 同一个约束（文档跟着实现走）没有理由只对 ui-kit 生效。
 */
function componentUnits(studioRoot) {
  const units = []
  for (const rel of COMPONENT_DIRS) {
    const base = join(studioRoot, rel)
    if (!isDir(base)) continue
    // ui-kit 的 components/ 下一层是组件；另外两个目录本身就是组件包。
    const nested = rel.includes('/components') ? true : false
    const candidates = nested
      ? readdirSync(base)
          .map((name) => join(base, name))
          .filter(isDir)
      : [base]
    for (const dir of candidates) units.push(dir)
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
    if (
      isDir(join(dir, 'docs')) &&
      readdirSync(join(dir, 'docs')).some((f) => f.endsWith('.png'))
    ) {
      withShots += 1
    }
  }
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
