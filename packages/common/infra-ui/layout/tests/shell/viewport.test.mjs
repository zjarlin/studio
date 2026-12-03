// 断点的唯一真相在 `@zjarlin/ui-kit/shared/viewport`，但**真正会被浏览器执行**的却是
// 散在 43 个 `.vue` / `.css` 里的 `@media (max-width: …)`。这两边一旦不一致，
// 症状是「CSS 说是桌面、JS 说是手机」——没有报错，只是某一屏排版不对，
// 而且只在 767 < w <= 767.9 这一段（分数 DPR、Windows 显示缩放）出现。
//
// 所以这里不测「函数返回什么」，测**仓库里的字面量**：
//   1. JS 侧 `MOBILE_QUERY` 必须正好是 767.9px 的 `max-width`；
//   2. CSS 侧所有 `max-width: 767…px`（md 断点的补集）必须与它逐字相同；
//   3. 断点常量只有一处定义（布局包是转发，不再写第二份数字）。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { MOBILE_MAX_WIDTH, MOBILE_QUERY } from '@zjarlin/ui-kit/shared/viewport'
import { MOBILE_QUERY as LAYOUT_QUERY } from '../../frontend/shell/viewport.ts'

const repoRoot = fileURLToPath(new URL('../../../../../../../', import.meta.url))
const uiKitDir = join(repoRoot, 'studio/packages/common/ui-kit')
const scanRoots = [join(repoRoot, 'studio/packages'), join(repoRoot, 'ui/src')]

/**
 * 递归列出 `.vue` / `.css`；跳过 node_modules / dist / 生成产物。
 *
 * 还要去掉**未跟踪**的文件（`git ls-files --others`）。判据与 `ui/scripts/format-check.mjs`
 * 同一口径：工作树里随时有别人正在写的半成品。实测 2026-12-02 晚，
 * `packages/common/` 下同时存在 `plugin-market/`（未跟踪，正从 `infra-ui/plugin-market/`
 * 搬出去）与 `infra-ui/plugin-market/` 两份同名文件，未跟踪那份还带着旧的 `767px`。
 * 扫工作目录的结果是**本机会红、CI 全绿**——最糟的一种门禁：开发者被噪音劝退，
 * 真正该拦的「提交了私货断点」反而没人看。
 *
 * 两种检出形态都要能跑：studio 单独检出时 `.git` 就是它自己的仓库根，命令不变；
 * 没有 git（源码压缩包）时退回全量扫描 —— 那时不存在「未跟踪的 WIP」这个问题。
 */
function listStyleFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) listStyleFiles(full, out)
    else if (/\.(vue|css)$/.test(entry.name)) out.push(full)
  }
  return out
}

/**
 * 工作树里**没有**进版本库的那些路径。拿不到 git 就返回空集（源码压缩包形态）。
 *
 * 宿主仓与 studio 子模块是**两个**仓库：宿主 `git ls-files` 看不到 `studio/` 里的文件
 * （那只是一个 gitlink），所以两边都要问，各自按自己的仓库根还原成绝对路径。
 */
function untrackedFiles() {
  const out = new Set()
  for (const repo of [repoRoot, join(repoRoot, 'studio')]) {
    let stdout
    try {
      stdout = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], {
        cwd: repo,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024
      })
    } catch {
      continue
    }
    for (const file of stdout.split('\0')) {
      if (file) out.add(join(repo, file))
    }
  }
  return out
}

/** 去掉注释再取 `@media (...)` 里的 `max-width` 数值，避免把文档里的例子当成真实样式。 */
function maxWidthsOf(source) {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '')
  // `<style>` 之外的模板注释已经去掉；`//` 行注释留着，下面的正则不会跨行匹配。
  const widths = []
  for (const media of css.matchAll(/@media\b([^{]*)\{/g)) {
    for (const match of media[1].matchAll(/max-width\s*:\s*([\d.]+)px/g)) {
      widths.push(Number(match[1]))
    }
  }
  return widths
}

test('MOBILE_QUERY 是 md 断点的补集（767.9px，与 UnoCSS lt-md：逐字一致）', () => {
  assert.equal(MOBILE_MAX_WIDTH, 767.9)
  assert.equal(MOBILE_QUERY, '(max-width: 767.9px)')
})

test('布局包转发的就是 ui-kit 的那一个常量，不是第二份字面量', () => {
  assert.equal(LAYOUT_QUERY, MOBILE_QUERY)
})

test('断点数值只在 ui-kit 的 shared/viewport.ts 里出现一次', () => {
  const sources = listStyleFiles(join(repoRoot, 'studio/packages/common'))
  const offenders = []
  for (const file of sources) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(/export const MOBILE_MAX_WIDTH\s*=\s*([\d.]+)/g)) {
      if (Number(match[1]) !== MOBILE_MAX_WIDTH) {
        offenders.push(`${relative(repoRoot, file)}: ${match[1]}`)
      }
      if (!relative(repoRoot, file).startsWith('studio/packages/common/ui-kit/shared/')) {
        offenders.push(`${relative(repoRoot, file)}: 又定义了一份 MOBILE_MAX_WIDTH`)
      }
    }
  }
  assert.deepEqual(offenders, [], '断点常量必须只有一处定义')
})

test('CSS 里的 767… 媒体查询与 JS 常量逐字一致', () => {
  const untracked = untrackedFiles()
  const files = scanRoots.flatMap((dir) => listStyleFiles(dir)).filter((f) => !untracked.has(f))
  assert.ok(files.length > 300, `扫描范围不对，只找到 ${files.length} 个样式文件`)

  const offenders = []
  for (const file of files) {
    for (const width of maxWidthsOf(readFileSync(file, 'utf8'))) {
      // 只盯 md 断点这一段（767 / 767.9 / 768 之类）。其它像素值是各页面自己的
      // 局部断点，不在本用例的职责里（它们由 `check-breakpoints` 单独管）。
      if (width >= 767 && width < 768) {
        if (width !== MOBILE_MAX_WIDTH) {
          offenders.push(`${relative(repoRoot, file)}: max-width: ${width}px`)
        }
      }
      if (width === 768) {
        offenders.push(
          `${relative(repoRoot, file)}: max-width: 768px —— md 断点的补集是 767.9px，` +
            '写 768 会在 767.9 < w <= 768 与 UnoCSS 的 md: 重叠',
        )
      }
    }
  }
  assert.deepEqual(offenders, [], 'CSS 断点与 JS 常量不一致：\n' + offenders.join('\n'))
})
