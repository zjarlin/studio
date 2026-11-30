/**
 * 自己解析裸说明符（`@scope/pkg`、`pkg/sub`），不走 Bun 的解析器。
 *
 * ## 为什么必须自己来（实测，bun 1.4.2）
 *
 * Bun 会把**解析失败**记进进程级的模块图缓存，而且缓存粒度是**目录扫描**，
 * 不只是说明符：
 *
 * | 做法 | 先失败、装好包再试 |
 * | --- | --- |
 * | `import.meta.resolve` | 仍失败 |
 * | `import.meta.resolve` + 先 `stat` 预检（确认包已存在） | 仍失败 |
 * | `createRequire().resolve` | 仍失败 |
 * | `Bun.resolveSync` | 仍失败 |
 * | **换一个全新的进程** | 成功 |
 * | 同一脚本在 **Node** 下 | 成功（Node 不缓存失败） |
 *
 * 而「运行期装一个插件、立刻能用、不重启宿主」正是本包存在的理由。所以裸说明符
 * 由这里按 Node 的规则自己解析：只读盘，没有缓存，装完就能用。
 *
 * ## 支持范围（够用即可，不认识就交回原生解析器）
 *
 * - `package.json` 的 `exports`：字符串、条件对象（优先 `import` → `module` → `default`
 *   → `require`）、带 `*` 模式的子路径、`./sub` 精确子路径；
 * - 没有 `exports` 时退回 `module` → `main` → `index.js`；
 * - 找不到就返回 `undefined`，调用方决定是抛「缺包」还是交回原生解析器
 *   （原生解析器可能认识我们没实现的部分，例如 `imports`、`browser` 字段）。
 *
 * 刻意**不**实现：`imports`（`#alias`）、`browser` 字段替换、多候选数组、
 * 嵌套条件（`node` → `import`）。这些出现在插件里时，原生解析器若也失败，
 * 错误消息已经足够定位（点名说明符与插件目录）。
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"

interface PackageManifest {
  readonly name?: string
  readonly exports?: unknown
  readonly module?: string
  readonly main?: string
}

const CONDITION_ORDER = ["import", "module", "default", "require", "node"] as const

/** 从 `dir` 往上找 `node_modules/<name>/package.json`；找不到返回 `undefined`。 */
export function findPackageDir(fromDir: string, name: string): string | undefined {
  let current = fromDir
  for (;;) {
    const candidate = join(current, "node_modules", ...name.split("/"))
    if (existsSync(join(candidate, "package.json"))) return candidate
    const parent = dirname(current)
    if (parent === current) return undefined
    current = parent
  }
}

/**
 * 解析一个裸说明符到本地文件。
 *
 * @returns 绝对路径；解析不出来时 `undefined`。
 */
export function resolveBareSpecifier(fromDir: string, specifier: string): string | undefined {
  const parsed = splitBareSpecifier(specifier)
  if (parsed === undefined) return undefined
  const packageDir = findPackageDir(fromDir, parsed.name)
  if (packageDir === undefined) return undefined
  const manifest = readManifest(packageDir)
  if (manifest === undefined) return undefined

  const subpath = parsed.subpath === "" ? "." : `./${parsed.subpath}`
  const entry =
    resolveExports(manifest.exports, subpath) ??
    (subpath === "." ? (manifest.module ?? manifest.main ?? "index.js") : `./${parsed.subpath}`)
  return existingFile(join(packageDir, entry))
}

/** `@scope/pkg/a/b` → `{ name: '@scope/pkg', subpath: 'a/b' }`；裸包名 → `subpath: ''`。 */
function splitBareSpecifier(specifier: string): { name: string; subpath: string } | undefined {
  const parts = specifier.split("/")
  if (specifier.startsWith("@")) {
    if (parts.length < 2 || parts[1] === "") return undefined
    return { name: `${parts[0]}/${parts[1]}`, subpath: parts.slice(2).join("/") }
  }
  if (parts[0] === "") return undefined
  return { name: parts[0]!, subpath: parts.slice(1).join("/") }
}

function readManifest(packageDir: string): PackageManifest | undefined {
  try {
    const text = readFileSync(join(packageDir, "package.json"), "utf8")
    const parsed: unknown = JSON.parse(text)
    if (parsed === null || typeof parsed !== "object") return undefined
    return parsed as PackageManifest
  } catch {
    // `package.json` 坏了 / 不是 JSON：交给原生解析器报（它的消息更准确）。
    return undefined
  }
}

/**
 * 按 Node 的 `exports` 规则取一个目标。
 *
 * 只处理「一段」目标值（字符串 / 条件对象 / 数组取第一项），不递归处理嵌套条件 ——
 * 递归条件在真实插件里几乎只用来分 `import`/`require`，上面那层已经覆盖。
 */
function resolveExports(exportsField: unknown, subpath: string): string | undefined {
  if (typeof exportsField === "string") {
    return subpath === "." ? exportsField : undefined
  }
  if (exportsField === null || typeof exportsField !== "object") return undefined
  const record = exportsField as Record<string, unknown>
  const keys = Object.keys(record)

  // 条件对象（根级）：`{ import: './x.mjs', require: './x.cjs' }`
  if (!keys.some((key) => key.startsWith("."))) {
    return subpath === "." ? pickCondition(record) : undefined
  }

  // 精确命中优先于模式。
  if (Object.hasOwn(record, subpath)) return pickCondition(record[subpath])
  const pattern = keys.find(
    (key) => key.includes("*") && matchesPattern(key, subpath),
  )
  if (pattern === undefined) return undefined
  const target = pickCondition(record[pattern])
  if (target === undefined) return undefined
  return target.replace("*", wildcardOf(pattern, subpath) ?? "")
}

function matchesPattern(pattern: string, subpath: string): boolean {
  const [prefix, suffix] = splitPattern(pattern)
  if (suffix === undefined) return false
  return subpath.startsWith(prefix) && subpath.endsWith(suffix) && subpath.length >= prefix.length + suffix.length
}

function wildcardOf(pattern: string, subpath: string): string | undefined {
  const [prefix, suffix] = splitPattern(pattern)
  if (suffix === undefined) return undefined
  return subpath.slice(prefix.length, subpath.length - suffix.length)
}

function splitPattern(pattern: string): [string, string | undefined] {
  const star = pattern.indexOf("*")
  if (star < 0) return [pattern, undefined]
  return [pattern.slice(0, star), pattern.slice(star + 1)]
}

function pickCondition(value: unknown): string | undefined {
  if (typeof value === "string") return value
  if (Array.isArray(value)) {
    for (const item of value) {
      const picked = pickCondition(item)
      if (picked !== undefined) return picked
    }
    return undefined
  }
  if (value === null || typeof value !== "object") return undefined
  const record = value as Record<string, unknown>
  for (const condition of CONDITION_ORDER) {
    if (!Object.hasOwn(record, condition)) continue
    const picked = pickCondition(record[condition])
    if (picked !== undefined) return picked
  }
  return undefined
}

/** 目标可能是目录（老式 `main: "."`），此时补 `index.js`。 */
function existingFile(path: string): string | undefined {
  try {
    const info = statSync(path)
    if (info.isFile()) return path
    if (info.isDirectory()) {
      for (const candidate of ["index.js", "index.mjs", "index.cjs"]) {
        const file = join(path, candidate)
        if (existsSync(file)) return file
      }
    }
  } catch {
    return undefined
  }
  return undefined
}

/** 把本地路径变成 `file:` URL（`import()` 只吃 URL 或裸说明符）。 */
export function toFileUrl(path: string): string {
  return pathToFileURL(path).href
}
