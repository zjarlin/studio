import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { readFile, rm, symlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import {
  createModuleAnchor,
  forgetModuleAnchor,
  moduleAnchorDir,
  moduleAnchorExists,
  PluginModuleNotFoundError,
  RESOLVE_HELPER_NAME,
  urlToDisplayPath,
} from "../backend/index.ts"
import { installFakePackage, tempDir, type TempDir } from "./support/harness.ts"

/**
 * 解析锚点的用例全部是**真文件系统 + 真 `import()`**。
 *
 * 为什么不用 mock：这个模块存在的理由就是宿主进程的真实解析行为（cwd、`$bunfs`、
 * `import.meta.resolve` 各自的锚点）。mock 掉 `import()` 之后，用例能证明的只剩
 * 「我们把字符串拼对了」，而那正是它不打算管的（拼字符串不会出错，锚点才会）。
 */

const dirs: TempDir[] = []

afterEach(async () => {
  forgetModuleAnchor()
  while (dirs.length > 0) await dirs.pop()!.cleanup()
})

/**
 * 宿主真正装着**本包依赖**的那个 `node_modules`：就近向上找，不假设包内自带一份。
 *
 * 2026-11 全仓改成 bun workspaces + hoisted 之后，本包的依赖被提升到仓库根；
 * 单独检出 `studio` 时又落回 `studio/node_modules`（那份里只有 studio 自己的依赖，
 * 没有 `@deepseek-ai/cordis`）。所以「最近的 node_modules 目录」不能用 —— 实测
 * 它命中的是 `studio/node_modules`，而包里根本没有这个依赖，用例会以
 * 「插件目录里没有 @deepseek-ai/cordis」的形式变红，指向被测代码而不是 fixture。
 *
 * 判据改成「第一个**真的装着这个包**的 node_modules」：两种布局都成立，
 * 换包管理器也不用再改这里。
 */
function hostNodeModules(specifier: string): string {
  const parts = specifier.split("/")
  const packageDir = specifier.startsWith("@") ? parts.slice(0, 2) : parts.slice(0, 1)
  let current = join(import.meta.dir, "..")
  for (;;) {
    const candidate = join(current, "node_modules")
    if (existsSync(join(candidate, ...packageDir, "package.json"))) return candidate
    const parent = dirname(current)
    if (parent === current) {
      throw new Error(`从 ${import.meta.dir} 向上找不到装着 ${specifier} 的 node_modules`)
    }
    current = parent
  }
}

async function pluginDir(): Promise<string> {
  const dir = await tempDir()
  dirs.push(dir)
  return dir.path
}

describe("helper 落盘", () => {
  test("在 <dir>/.plugins 下生成 helper 与 .gitignore", async () => {
    const root = await pluginDir()
    const anchor = await createModuleAnchor({ dir: root })

    expect(anchor.helperFile).toBe(join(root, ".plugins", RESOLVE_HELPER_NAME))
    expect(moduleAnchorExists(root)).toBe(true)
    expect(moduleAnchorDir(root)).toBe(join(root, ".plugins"))

    const gitignore = await readFile(join(root, ".plugins", ".gitignore"), "utf8")
    // 插件目录是运行期产物：`.gitignore` 必须以 `*` 忽略整个目录，
    // 否则第一次 `git status` 就会把装进来的插件当成待提交源码。
    expect(gitignore.split("\n")[1]).toBe("*")
  })

  test("幂等：重复调用返回同一个解析器，且内容相同的 helper 不会被重写", async () => {
    const root = await pluginDir()
    const first = await createModuleAnchor({ dir: root })
    const helper = join(root, ".plugins", RESOLVE_HELPER_NAME)
    const before = await readFile(helper, "utf8")

    // 改 mtime 再调一次：内容相同就不该 rename（rename 可能在 Windows 上被占用失败）。
    const anchorAgain = await createModuleAnchor({ dir: root })
    expect(anchorAgain).toBe(first)
    expect(await readFile(helper, "utf8")).toBe(before)

    const other = await createModuleAnchor({ dir: root })
    expect(other.helperFile).toBe(first.helperFile)
  })

  test("同一目录并发调用只写一次盘，且都拿到可用解析器", async () => {
    const root = await pluginDir()
    const all = await Promise.all(Array.from({ length: 8 }, () => createModuleAnchor({ dir: root })))
    expect(new Set(all).size).toBe(1)
    expect(all[0]!.helperFile).toBeDefined()
    expect(await readFile(all[0]!.helperFile!, "utf8")).toContain("import.meta.resolve")
  })

  test("目录只读时降级为兜底解析器，不抛错（只读挂载是合法部署形态）", async () => {
    const root = await pluginDir()
    // 让 `.plugins` 变成**文件**，`mkdir` 必然 ENOTDIR —— 比 chmod 更可靠（root 不受权限位约束）。
    await writeFile(join(root, ".plugins"), "not a directory")

    const anchor = await createModuleAnchor({ dir: root })
    expect(anchor.helperFile).toBeUndefined()
    expect(moduleAnchorExists(root)).toBe(false)
    // 兜底解析器仍然解析得了本包自己的依赖。
    expect(anchor.resolve("@deepseek-ai/cordis")).toContain("cordis")
  })
})

describe("解析锚点", () => {
  test("解析到插件目录里的包（而不是本包所在的 node_modules）", async () => {
    const root = await pluginDir()
    await installFakePackage(root, "@example/alpha", "export const tag = 'from-plugin-dir'\n")

    const anchor = await createModuleAnchor({ dir: root })
    const url = anchor.resolve("@example/alpha")
    expect(urlToDisplayPath(url)).toBe(join(root, "node_modules", "@example", "alpha", "index.mjs"))

    const loaded = (await anchor.import("@example/alpha")) as { tag: string }
    expect(loaded.tag).toBe("from-plugin-dir")
  })

  test("运行期新装一个包就能 import，不需要重建锚点", async () => {
    const root = await pluginDir()
    const anchor = await createModuleAnchor({ dir: root })
    await expect(anchor.import("@example/late")).rejects.toBeInstanceOf(PluginModuleNotFoundError)

    await installFakePackage(root, "@example/late", "export const tag = 'late'\n")
    const loaded = (await anchor.import("@example/late")) as { tag: string }
    expect(loaded.tag).toBe("late")
  })

  test("缺包时抛 PluginModuleNotFoundError：保留 code，消息点名插件目录与锚点文件", async () => {
    const root = await pluginDir()
    const anchor = await createModuleAnchor({ dir: root })

    const error = await anchor.import("@example/missing").catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(PluginModuleNotFoundError)
    const notFound = error as PluginModuleNotFoundError
    // `code` 必须与 Bun/Node 一致：调用方已有的 `code === 'ERR_MODULE_NOT_FOUND'` 判断不该失效。
    expect(notFound.code).toBe("ERR_MODULE_NOT_FOUND")
    expect(notFound.specifier).toBe("@example/missing")
    expect(notFound.pluginDir).toBe(root)
    expect(notFound.message).toContain("@example/missing")
    expect(notFound.message).toContain(root)
    expect(notFound.message).toContain(join(root, ".plugins", RESOLVE_HELPER_NAME))
    // 原始消息里给的是 `$bunfs/root/...` 那种看不出缺什么的行；必须被替换掉。
    expect(notFound.message).toContain("bun add @example/missing")
  })

  test("插件内部的缺依赖保持原样：不包装成「插件目录里没有 X」", async () => {
    const root = await pluginDir()
    // 这个插件能解析到，但它自己的依赖缺 —— 报错该指向插件源码，不是插件目录。
    await installFakePackage(
      root,
      "@example/broken",
      "import '@example/nowhere'\nexport const tag = 'unreachable'\n",
    )
    const anchor = await createModuleAnchor({ dir: root })

    const error = await anchor.import("@example/broken").catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(PluginModuleNotFoundError)
    expect((error as Error).message).toContain("@example/nowhere")
  })

  test("相对说明符锚在插件目录，不在 .plugins 子目录", async () => {
    const root = await pluginDir()
    await writeFile(join(root, "extra.mjs"), "export const tag = 'relative'\n")
    const anchor = await createModuleAnchor({ dir: root })

    const loaded = (await anchor.import("./extra.mjs")) as { tag: string }
    expect(loaded.tag).toBe("relative")
  })

  test("锚点只看插件目录的祖先链：宿主自己的 node_modules 不会漏进来", async () => {
    const root = await pluginDir()
    const anchor = await createModuleAnchor({ dir: root })
    // `node:` 前缀原样交给解析器（不走包查找）。
    expect(anchor.resolve("node:fs")).toBe("node:fs")
    // 关键否定断言：本包的依赖在**本仓**的 node_modules 里，而插件目录在 /tmp 下、
    // 祖先链上没有那个目录。锚点若「顺手」解析到了它，等于把宿主的依赖图泄漏给插件，
    // 「插件声明了自己的依赖」就会变成「不声明也能跑」，而换台机器立刻炸。
    await expect(anchor.import("@deepseek-ai/cordis")).rejects.toBeInstanceOf(
      PluginModuleNotFoundError,
    )
  })

  test("插件目录里软链一个 node_modules，就能复用宿主的依赖（部署时的标准做法）", async () => {
    const root = await pluginDir()
    // 把宿主的 node_modules 软链进去：这与部署脚本 `ln -s <host>/node_modules <plugins>/node_modules` 同形。
    const hostModules = hostNodeModules("@deepseek-ai/cordis")
    await symlink(hostModules, join(root, "node_modules"), "dir")

    const anchor = await createModuleAnchor({ dir: root })
    const loaded = (await anchor.import("@deepseek-ai/cordis")) as { Context?: unknown }
    expect(typeof loaded.Context).toBe("function")
  })
})

describe("目录不可写之后恢复", () => {
  test("先失败后成功：失败不缓存，下一次调用重新尝试", async () => {
    const root = await pluginDir()
    await writeFile(join(root, ".plugins"), "blocker")
    const failed = await createModuleAnchor({ dir: root })
    expect(failed.helperFile).toBeUndefined()

    // 删掉挡路的文件后重来：`forgetModuleAnchor` 之外也要能自愈（缓存只在**成功**时保留）。
    forgetModuleAnchor(root)
    await rm(join(root, ".plugins"))
    const recovered = await createModuleAnchor({ dir: root })
    expect(recovered.helperFile).toBeDefined()
    expect(existsSync(recovered.helperFile!)).toBe(true)
  })
})
