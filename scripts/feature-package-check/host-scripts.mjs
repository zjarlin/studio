// 宿主验收脚本的门禁：**凡是要在裸 `node` 下加载 studio 源码的，必须带别名加载器**。
//
// 事故背景（2026-11-17，两次中断 TeamCity 的 dev 与 prod 流水线）：组态拆成 12 个功能包后，
// 包内源码一律按浅别名互引（`@scada-kernel/graphics/scene.mjs`、`@canvas-kernel/catalog/...`）。
// 这些不是 npm 包名，只有 Vite 与 `tsc` 认识；`ui/scripts/verify-*.mjs` 里有一半是裸
// `node scripts/xxx.mjs`，一进 studio 模块就 `ERR_MODULE_NOT_FOUND: Cannot find package
// '@canvas-kernel/template'`。CI 脚本是 `set -eu`，一条红就中断后面所有步骤。
//
// 报错本身很像「环境没装依赖」，实际是**脚本入口少了 `--import`**：
//   node --import ./scripts/scada/register-dependencies.mjs scripts/verify-xxx.mjs
// 手写 Vite config 的脚本还有第二处：`resolve.alias` 要铺 `...studioAliases()`，
// 否则浏览器里的 fixture 页同样解析不到（那条由 `ui/scripts/verify-scada-feature-packages.mjs`
// 在 182 上按产物断言，不在本门禁的静态范围内）。
//
// 判据纯静态：从脚本入口出发，沿**相对路径** import 走传递闭包（与 Node 实际加载顺序一致），
// 闭包内任何一处出现 studio 源码别名，就要求该条 `package.json` script 带加载器。
// 遍历只在相对 import 上继续——裸包名由各包自己的 node_modules 提供，与别名无关。
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { DEFAULT_ALIASES } from './aliases.mjs'

// 与 Node / Vite 的解析顺序一致：省略扩展名或指向目录时要补全。
const SUFFIXES = ['', '.mjs', '.ts', '.js', '.mts', '.tsx', '.jsx', '.vue', '/index.mjs', '/index.ts']
// 单条脚本的闭包上限：防止误把整个 studio 拖进来时无界遍历（真实最大约 40 个文件）。
const MAX_FILES = 400
const SOURCE_RE = /\.(mjs|ts|js|mts|tsx|jsx|vue)$/
const IMPORT_RE = /(?:from\s+|import\s*\(\s*|require\(\s*|import\s+)['"]([^'"]+)['"]/g
// 加载器就是这两个名字，写在 `--import` 或 `NODE_OPTIONS` 里都算。
const LOADER_RE = /register-dependencies\.mjs|resolve-dependencies\.mjs/

const toPosix = (p) => p.split('\\').join('/')

/**
 * 去掉注释再扫 import。
 *
 * 必须做：脚本里常把 ``import { usePageAgent } from '<别名>'`` 写在注释里当例子（`aliases.mjs`
 * 的说明注释就是这种形状），直接正则会把注释当成真实引用，于是「只引别名表做比对」的脚本
 * 被误报成缺加载器（`test:scada-packages:browser` 就是这种误报）。
 * 字符串里的 `//`（`https://`）不能当行注释。
 */
function stripComments(text) {
  let out = ''
  let index = 0
  // 0 = 代码，1 = 单/双引号字符串，2 = 模板字符串，3 = 行注释，4 = 块注释，5 = HTML 注释
  let state = 0
  while (index < text.length) {
    const char = text[index]
    const next = text[index + 1]
    if (state === 0) {
      if (char === '/' && next === '/') {
        state = 3
        index += 2
        continue
      }
      if (char === '/' && next === '*') {
        state = 4
        index += 2
        continue
      }
      if (char === '<' && next === '!' && text.startsWith('<!--', index)) {
        state = 5
        index += 4
        continue
      }
      if (char === "'" || char === '"') {
        state = 1
        out += char
        index += 1
        continue
      }
      if (char === '`') {
        state = 2
        out += char
        index += 1
        continue
      }
      out += char
      index += 1
      continue
    }
    if (state === 1) {
      if (char === '\\') {
        out += char + (next ?? '')
        index += 2
        continue
      }
      if (char === "'" || char === '"' || char === '\n') state = 0
      out += char
      index += 1
      continue
    }
    if (state === 2) {
      if (char === '\\') {
        out += char + (next ?? '')
        index += 2
        continue
      }
      if (char === '`') state = 0
      out += char
      index += 1
      continue
    }
    if (state === 3) {
      if (char === '\n') {
        state = 0
        out += char
      }
      index += 1
      continue
    }
    if (state === 4) {
      if (char === '*' && next === '/') {
        state = 0
        index += 2
        continue
      }
      if (char === '\n') out += char
      index += 1
      continue
    }
    if (char === '-' && next === '-' && text.startsWith('-->', index)) {
      state = 0
      index += 3
      continue
    }
    index += 1
  }
  return out
}

/** studio 侧的别名前缀（`@/` 指向宿主 `ui/src`，与 studio 无关，排除）。 */
function studioPrefixes(aliases) {
  return aliases
    .filter(([, target]) => typeof target === 'string' && target.startsWith('studio/'))
    .map(([prefix]) => prefix)
    // 前缀相同的必须长的在前，与 Vite 的匹配顺序一致。
    .sort((a, b) => b.length - a.length)
}

/** 补全到真实文件（`.vue` / 目录 / 省略扩展名都认）。 */
function resolveRelative(base, spec) {
  const clean = spec.split('?')[0]
  for (const suffix of SUFFIXES) {
    const candidate = base + suffix
    if (!existsSync(candidate)) continue
    if (statSync(candidate).isFile()) return candidate
  }
  return null
}

/**
 * 从入口脚本出发，看传递闭包（只走相对 import）里有没有 studio 源码别名。
 *
 * `diagnostics`（可选）会收到闭包规模与**断链清单**：相对 import 解析不到真实文件时既不算
 * 命中也不能静默当成「没有依赖」——夹具把 `../../` 写成三层场景里的两级，断链后断言全绿，
 * 这就是它藏得住的地方。诊断只做取证，判定仍是「命中别名 + 缺加载器」。
 * @returns {{ spec: string, file: string } | null} 命中的第一处，用于报错定位
 */
export function findStudioAliasUse(entryFile, prefixes, diagnostics = null) {
  const seen = new Set()
  const queue = [resolve(entryFile)]
  const unresolved = []
  while (queue.length && seen.size < MAX_FILES) {
    const file = queue.shift()
    if (seen.has(file) || !existsSync(file) || !SOURCE_RE.test(file)) continue
    seen.add(file)
    const text = stripComments(readFileSync(file, 'utf8'))
    IMPORT_RE.lastIndex = 0
    let match
    while ((match = IMPORT_RE.exec(text))) {
      const spec = match[1]
      if (prefixes.some((prefix) => spec.startsWith(prefix))) return { spec, file }
      if (!spec.startsWith('.')) continue
      const next = resolveRelative(resolve(dirname(file), spec), '')
      if (next) queue.push(next)
      else unresolved.push({ spec, file })
    }
  }
  if (diagnostics) {
    diagnostics.files = seen.size
    diagnostics.unresolved = unresolved
  }
  return null
}

/**
 * 一条 `package.json` script 里所有会在裸 `node` 下执行的入口（cwd 是 `ui/`）。
 *
 * 逐段扫（`&&` / `;` / `|` 切分），每段按空白切成 token：`node` 之后、下一个命令之前的
 * 第一个「以 `.mjs` 结尾且不是 flag 的值」就是入口。不能只靠一条正则——
 * `node --import ./x/register-dependencies.mjs scripts/verify-a.mjs` 里有两处 `.mjs`，
 * 而加载器那个只是 `--import` 的值；把它当入口会让「已带加载器」的脚本反过来被判缺加载器。
 */
function nodeEntries(command) {
  const out = []
  for (const segment of command.split(/&&|;|\|\|?/)) {
    const tokens = segment.trim().split(/\s+/).filter(Boolean)
    const at = tokens.findIndex((token) => token === 'node')
    if (at < 0) continue
    let skipNext = false
    for (const token of tokens.slice(at + 1)) {
      if (skipNext) {
        skipNext = false
        continue
      }
      // `--import <值>` / `-r <值>` / `--loader <值>` 的值不是入口。
      if (/^(?:--import|--loader|-r|--require|--experimental-loader)$/.test(token)) {
        skipNext = true
        continue
      }
      if (token.startsWith('-')) continue
      if (!token.endsWith('.mjs')) continue
      const entry = token.replace(/^\.\//, '')
      if (entry.startsWith('scripts/') && !LOADER_RE.test(entry)) out.push(entry)
      break
    }
  }
  return out
}

/**
 * 第十一条：宿主 `ui/package.json` 里那些会在裸 `node` 下加载 studio 源码的脚本，
 * 必须带 `--import ./scripts/scada/register-dependencies.mjs`。
 * @param {string} appRoot 应用仓库根（含 `studio/` 与 `ui/`）
 * @param {{ aliases?: [string, string][] }} [options]
 */
export function checkHostScripts(appRoot, options = {}) {
  const problems = []
  const prefixes = studioPrefixes(options.aliases ?? DEFAULT_ALIASES)
  const manifestPath = join(appRoot, 'ui', 'package.json')
  if (!existsSync(manifestPath)) return { problems, checked: 0, guarded: 0, unresolved: [] }
  const uiRoot = join(appRoot, 'ui')
  const scripts = JSON.parse(readFileSync(manifestPath, 'utf8')).scripts ?? {}

  let checked = 0
  let guarded = 0
  // 相对 import 解析不到真实文件的清单（取证用，不作为不合格项：夹具、JSON、动态路径都合法）。
  const unresolved = []
  for (const [name, command] of Object.entries(scripts)) {
    if (typeof command !== 'string') continue
    const hasLoader = LOADER_RE.test(command)
    for (const entry of nodeEntries(command)) {
      const entryPath = join(uiRoot, entry)
      if (!existsSync(entryPath)) {
        problems.push(`ui/package.json 的 \`${name}\` 指向 \`${entry}\`，但文件不存在。`)
        continue
      }
      checked += 1
      const diagnostics = { files: 0, unresolved: [] }
      const hit = findStudioAliasUse(entryPath, prefixes, diagnostics)
      for (const item of diagnostics.unresolved) {
        unresolved.push(`${name}（\`${entry}\`）→ \`${item.spec}\` ← ${toPosix(relative(appRoot, item.file))}`)
      }
      if (!hit) continue
      guarded += 1
      if (hasLoader) continue
      const where = toPosix(relative(appRoot, hit.file))
      problems.push(
        `ui/package.json 的 \`${name}\`（\`${entry}\`）会用裸 \`node\` 加载 studio 源码，` +
          `而 \`${where}\` 用了源码别名 \`${hit.spec}\` —— 缺 \`--import ./scripts/scada/register-dependencies.mjs\`，` +
          'CI 的 `set -eu` 会在这里中断整条流水线。'
      )
    }
  }
  return { problems, checked, guarded, unresolved }
}
