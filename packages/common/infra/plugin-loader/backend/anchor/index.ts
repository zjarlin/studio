/**
 * 模块解析锚点：把 `import('@scope/plugin')` 锚定在一个**显式目录**上。
 *
 * 语义与实测口径见 `helper.ts` 的文件头（那张表是代码注释的一部分，改这里前先读它）。
 * 本文件负责三件事：把 helper 落到盘上、在解析**之前**查盘、把失败翻译成人话。
 */
import { existsSync } from "node:fs"
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { dirname, join, resolve as resolvePath, sep } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath, pathToFileURL } from "node:url"

import {
  HELPER_GITIGNORE,
  HELPER_SOURCE,
  RESOLVE_HELPER_DIR,
  RESOLVE_HELPER_NAME,
  type ModuleResolve,
} from "./helper.ts"
import { resolveBareSpecifier, toFileUrl } from "./bare.ts"

export * from "./helper.ts"
export { resolveBareSpecifier } from "./bare.ts"

/** 重命名被占用时的重试次数（Windows 上杀毒/索引服务会短暂持锁）。 */
const RENAME_ATTEMPTS = 10
/** 每次重试的退避基数（毫秒），按 attempt 线性增长。 */
const RENAME_BACKOFF_MS = 20

export interface ModuleAnchorOptions {
  /**
   * 插件目录：helper 落在 `<dir>/.plugins/`，依赖从 `<dir>` 往上找 `node_modules`。
   *
   * 传绝对路径。相对路径会被 `resolve()` 成 `process.cwd()` 下的绝对路径 ——
   * 那正是本模块要摆脱的东西，所以只在「本地开发 + 已知 cwd」时才这么做。
   */
  readonly dir: string
  /**
   * 目录不可写时的兜底解析器。
   *
   * 默认是 `import.meta.resolve`，即以**本包**为锚。只在「插件目录是只读挂载」
   * 这类部署下用到；此时 {@link ModuleAnchor.helperFile} 如实返回 `undefined`，
   * 且**不做盘上预检** —— 兜底锚点不是插件目录，预检它没有意义。
   */
  readonly fallbackResolve?: ModuleResolve
}

export interface ModuleAnchorImportOptions {
  /**
   * 跳过模块缓存，重新求值一次。
   *
   * 用在「插件被重新安装（换了版本）」：ESM 的模块缓存按 URL 命中，
   * 同一个 URL 永远拿到第一次求值的那份。加一个随机的查询串让 URL 变新，
   * 于是新版插件的模块被真正执行一次 —— 但**用过的旧实例不会被回收**，
   * 那段内存由卸载流程（`PluginEntry.dispose`）负责释放。
   */
  readonly fresh?: boolean
}

export interface ModuleAnchor {
  /** 插件目录（绝对路径）。 */
  readonly dir: string
  /** helper 的绝对路径；目录不可写时为 `undefined`（此时用的是兜底解析器）。 */
  readonly helperFile: string | undefined
  /** 把一个说明符解析成 URL。缺包时抛 {@link PluginModuleNotFoundError}。 */
  resolve(specifier: string): string
  /** 解析后装载；缺包时抛 {@link PluginModuleNotFoundError}。 */
  import(specifier: string, options?: ModuleAnchorImportOptions): Promise<unknown>
}

/**
 * 「插件目录里没有这个包」。
 *
 * `code` 保持 Bun/Node 的 `ERR_MODULE_NOT_FOUND`：调用方已有的
 * `error.code === 'ERR_MODULE_NOT_FOUND'` 判断不该因为换了解析器而失效。
 * 区别只在消息：原始消息只写 `imported from /$bunfs/root/xxx`，看不出缺的是什么、
 * 该往哪个目录装。
 */
export class PluginModuleNotFoundError extends Error {
  override readonly name = "PluginModuleNotFoundError"
  readonly code = "ERR_MODULE_NOT_FOUND"

  constructor(
    readonly specifier: string,
    readonly pluginDir: string,
    readonly anchorFile: string | undefined,
    readonly original: unknown,
  ) {
    super(PluginModuleNotFoundError.messageOf(specifier, pluginDir, anchorFile, original))
  }

  private static messageOf(
    specifier: string,
    pluginDir: string,
    anchorFile: string | undefined,
    original: unknown,
  ): string {
    const anchor = anchorFile ?? "（锚点目录不可写，已回落到本包位置）"
    const detail = original instanceof Error ? firstLine(original.message) : String(original)
    return [
      `插件依赖解析失败：${specifier}`,
      `  插件目录：${pluginDir}`,
      `  解析锚点：${anchor}`,
      `  原始错误：${detail}`,
      `  处理：在插件目录执行 \`bun add ${specifier}\`（或把该包放进 ${join(pluginDir, "node_modules")}），` +
        `不需要重新编译宿主；若插件目录是只读挂载，把依赖放到宿主可通过该锚点访问的位置。`,
    ].join("\n")
  }
}

function firstLine(text: string): string {
  return text.split("\n", 1)[0] ?? text
}

function isTransientRenameError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  return code === "EACCES" || code === "EPERM" || code === "EBUSY"
}

/**
 * 原子地写一个内容固定的文件。
 *
 * - 内容相同就跳过：helper 是常量，重写只会多一次可能被别人持锁的 `rename`；
 * - 先写同目录临时文件再 `rename`：并发读者只会看到「完整旧文件」或「完整新文件」，
 *   不会读到半截（半截的 helper 会 `SyntaxError`，而那看起来像 loader 的 bug）。
 */
async function writeAtomic(path: string, content: string): Promise<void> {
  const current = await readFile(path, "utf8").catch(() => undefined)
  if (current === content) return
  const temp = `${path}.${process.pid}.${Math.random().toString(36).slice(2, 8)}`
  await writeFile(temp, content)
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(temp, path)
      return
    } catch (error) {
      if (attempt >= RENAME_ATTEMPTS || !isTransientRenameError(error)) {
        await rm(temp, { force: true }).catch(() => undefined)
        throw error
      }
    }
    await sleep(RENAME_BACKOFF_MS * (attempt + 1))
  }
}

/** 同一目录只准备一次；失败时清掉缓存，下一次调用重新尝试。 */
const anchors = new Map<string, Promise<ModuleAnchor>>()

/**
 * 准备一个解析锚点。
 *
 * 幂等且并发安全：同一个目录并发调用只写一次盘。目录不可写（只读挂载）时不抛错 ——
 * 返回一个带兜底解析器的锚点，并让 `helperFile` 为 `undefined`，
 * 这样「部署形态不支持」不会变成「插件系统整体不可用」。
 */
export function createModuleAnchor(options: ModuleAnchorOptions): Promise<ModuleAnchor> {
  const dir = resolvePath(options.dir)
  const cached = anchors.get(dir)
  if (cached) return cached
  const task = prepare(dir, options.fallbackResolve)
  anchors.set(dir, task)
  // 失败不缓存：一次磁盘抖动不该让这个目录永久不可用。
  task.catch(() => {
    if (anchors.get(dir) === task) anchors.delete(dir)
  })
  return task
}

/** 丢弃缓存（用例与「插件目录被删掉重建」的场景需要）。 */
export function forgetModuleAnchor(dir?: string): void {
  if (dir === undefined) anchors.clear()
  else anchors.delete(resolvePath(dir))
}

async function prepare(
  dir: string,
  fallbackResolve: ModuleResolve | undefined,
): Promise<ModuleAnchor> {
  const helperDir = join(dir, RESOLVE_HELPER_DIR)
  const helperFile = join(helperDir, RESOLVE_HELPER_NAME)
  let anchorFile: string | undefined
  let resolve: ModuleResolve

  try {
    await mkdir(helperDir, { recursive: true })
    await writeAtomic(join(helperDir, ".gitignore"), HELPER_GITIGNORE)
    await writeAtomic(helperFile, HELPER_SOURCE)
    const loaded = (await import(/* @vite-ignore */ pathToFileURL(helperFile).href)) as {
      default?: ModuleResolve
    }
    if (typeof loaded.default !== "function") {
      throw new TypeError(`${helperFile} 没有导出 default 解析函数`)
    }
    resolve = loaded.default
    anchorFile = helperFile
  } catch {
    // 只读挂载是合法部署形态。这里不记日志：本模块不知道宿主的日志端口，
    // 而 `helperFile === undefined` 就是可观测的事实。
    resolve = fallbackResolve ?? ((specifier: string) => import.meta.resolve(specifier))
  }

  return buildAnchor(dir, anchorFile, resolve)
}

function buildAnchor(dir: string, helperFile: string | undefined, native: ModuleResolve): ModuleAnchor {
  /**
   * 解析顺序（每一层为什么在那，见下面注释）：
   *
   * 1. **裸说明符先自己解**（`bare.ts`）：Bun 会把解析失败的**目录扫描**缓存起来，
   *    于是「先失败、装好包再试」在同一个进程里永远失败（实测：预检 `stat` 也救不了，
   *    因为预检本身不调用 Bun，救不了的是**之后**那次调用）。自己按 `package.json`
   *    的 `exports` 读盘没有缓存，装完立刻生效。
   * 2. 自己解不出来（`imports`、`browser` 字段、嵌套条件…）才交回原生解析器。
   * 3. 原生解析器也失败，才翻译成 {@link PluginModuleNotFoundError}。
   *
   * 反方向也要管：**解析成功之后包被删掉**时 Bun 仍返回旧 URL（缓存正结果），
   * 所以返回前校验目标文件存在，不存在就当缺包 —— 否则错误会以 `ENOENT`
   * 的形式从 `import()` 冒出来，看起来像磁盘坏了。
   */
  const anchored = (specifier: string): string | undefined => {
    if (helperFile === undefined) return undefined
    const from = hostDirOf(dir, helperFile)
    const local = resolveBareSpecifier(from, specifier)
    return local === undefined ? undefined : toFileUrl(local)
  }

  const resolve = (specifier: string): string => {
    const normalized = normalizeSpecifier(specifier, dir, helperFile)
    if (helperFile !== undefined && isBareSpecifier(normalized)) {
      const mine = anchored(normalized)
      if (mine !== undefined) return mine
      // 自己不认识这个形状（或包确实不在）：交回原生解析器，由它给出准确原因。
      try {
        return native(normalized)
      } catch (error) {
        if ((error as { code?: string }).code !== "ERR_MODULE_NOT_FOUND") throw error
        throw new PluginModuleNotFoundError(specifier, dir, helperFile, error)
      }
    }
    let url: string
    try {
      url = native(normalized)
    } catch (error) {
      if ((error as { code?: string }).code !== "ERR_MODULE_NOT_FOUND") throw error
      throw new PluginModuleNotFoundError(specifier, dir, helperFile, error)
    }
    return url
  }

  const anchor: ModuleAnchor = {
    dir,
    helperFile,
    resolve,
    async import(specifier: string, options?: ModuleAnchorImportOptions): Promise<unknown> {
      const url = resolve(specifier)
      const target = asLocalPath(url)
      if (target !== undefined && !existsSync(target)) {
        throw new PluginModuleNotFoundError(
          specifier,
          dir,
          helperFile,
          new Error(
            `解析到 ${target}，但该文件已不存在` +
              `（通常是包被删掉/换版本后进程内的解析缓存还指着旧路径）`,
          ),
        )
      }
      const withQuery =
        options?.fresh === true && target !== undefined
          ? `${url}${url.includes("?") ? "&" : "?"}fresh=${Date.now().toString(36)}`
          : url
      try {
        return await import(/* @vite-ignore */ withQuery)
      } catch (error) {
        if ((error as { code?: string }).code !== "ERR_MODULE_NOT_FOUND") throw error
        // 只有「缺的就是这个说明符」才包装。插件内部缺依赖时保持原样：
        // 那种错误指向插件自己的某一行，换成「插件目录里没有 X」会把人带偏。
        if (!mentionsSpecifier(error, specifier)) throw error
        throw new PluginModuleNotFoundError(specifier, dir, helperFile, error)
      }
    },
  }
  return anchor
}

/**
 * 「从哪开始找 `node_modules`」。
 *
 * 有 helper 时是**插件目录**（`<dir>/.plugins/resolve.mjs` 的上两级）；
 * 没有 helper（只读挂载）时是 `dir` 自己 —— 兜底解析器用原生锚点，
 * 这一层只喂给自己实现的解析器，所以必须给出一个有意义的起点。
 */
function hostDirOf(dir: string, helperFile: string | undefined): string {
  return helperFile === undefined ? dir : dirname(dirname(helperFile))
}

/** 裸说明符 = 不带 `.` 开头、也不是绝对路径 / URL scheme。 */
function isBareSpecifier(specifier: string): boolean {
  if (specifier.startsWith(".") || specifier.startsWith("/")) return false
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(specifier)) return false
  return true
}

/**
 * 从裸说明符里取出**包名**。
 *
 * `@scope/pkg/sub/path` → `@scope/pkg`；`pkg/sub` → `pkg`。
 * 其它形状（相对路径、URL）返回 `undefined`。
 */
export function packageNameOf(specifier: string): string | undefined {
  if (!isBareSpecifier(specifier)) return undefined
  const parts = specifier.split("/")
  if (specifier.startsWith("@")) {
    if (parts.length < 2 || parts[1] === "") return undefined
    return `${parts[0]}/${parts[1]}`
  }
  return parts[0] === "" ? undefined : parts[0]
}

/** `file:` URL 变成本地路径；`node:` / `data:` / 其它 scheme 返回 `undefined`。 */
function asLocalPath(url: string): string | undefined {
  if (!url.startsWith("file:")) return undefined
  try {
    return fileURLToPath(url)
  } catch {
    return undefined
  }
}

/**
 * 相对说明符锚在**插件目录**，不是 `.plugins/` 目录。
 *
 * `import.meta.resolve('./x.mjs')` 是相对 helper 文件算的，于是 `./x.mjs` 会变成
 * `<dir>/.plugins/x.mjs` —— 与插件作者的直觉（相对自己的文件）差一层目录，
 * 而症状是「文件明明在插件目录里，却报找不到」。
 *
 * 扩展名不补（ESM 语义：写全），目录 index 也不猜。
 */
function normalizeSpecifier(specifier: string, dir: string, helperFile: string | undefined): string {
  if (!specifier.startsWith(".")) return specifier
  // 只有确实装上了 helper 时才需要「纠正」这一层；兜底解析器下没有 `.plugins/` 可偏。
  if (helperFile === undefined) return specifier
  // `resolvePath(dir, './x.mjs')` → `<dir>/x.mjs`；再转成 URL 让解析器只做「文件是否存在」。
  return pathToFileURL(resolvePath(dir, specifier)).href
}

function mentionsSpecifier(error: unknown, specifier: string): boolean {
  const message = error instanceof Error ? error.message : ""
  return message.includes(`'${specifier}'`) || message.includes(`"${specifier}"`)
}

/** helper 是否已经落盘（诊断用，不触发创建）。 */
export function moduleAnchorExists(dir: string): boolean {
  return existsSync(join(resolvePath(dir), RESOLVE_HELPER_DIR, RESOLVE_HELPER_NAME))
}

/** 把 URL 变回可读路径（`node:` / `data:` 原样返回，便于日志）。 */
export function urlToDisplayPath(url: string): string {
  const target = asLocalPath(url)
  return target ?? url
}

/** helper 所在目录（诊断/文档用）。 */
export function moduleAnchorDir(dir: string): string {
  return join(resolvePath(dir), RESOLVE_HELPER_DIR)
}

/** 诊断：某个包在插件目录里解析到的绝对路径；不存在返回 `undefined`。 */
export async function moduleAnchorPackagePath(
  dir: string,
  specifier: string,
): Promise<string | undefined> {
  const name = packageNameOf(specifier)
  if (name === undefined) return undefined
  let current = resolvePath(dir)
  for (;;) {
    const candidate = join(current, "node_modules", ...name.split("/"))
    const manifest = join(candidate, "package.json")
    if (existsSync(manifest)) {
      const info = await stat(manifest).catch(() => undefined)
      return info === undefined ? undefined : candidate.split(sep).join("/")
    }
    const parent = dirname(current)
    if (parent === current) return undefined
    current = parent
  }
}
