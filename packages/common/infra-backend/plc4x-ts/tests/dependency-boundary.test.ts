import { describe, expect, test } from "bun:test"
import { readFileSync, readdirSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"

/**
 * 依赖边界：本包是通用 PLC 协议库，必须能被单独安装、单独测试，
 * 也要能跑在没有平台日志库的宿主里。
 *
 * 判据放在用例里而不是只靠约定：`dependencies` 里多一条 `@zjarlin/*` 或
 * 某个日志库都不会让编译失败，只会让「装一个协议库」悄悄变成「装半套平台」。
 * 日志出口是本包自己的 {@link PlcLogger} 函数端口，宿主适配一次即可。
 */
const here = dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(readFileSync(join(here, "..", "package.json"), "utf8")) as {
  readonly dependencies?: Readonly<Record<string, string>>
  readonly peerDependencies?: Readonly<Record<string, string>>
}

const declared = {
  ...manifest.dependencies,
  ...manifest.peerDependencies,
}

/** 递归收集 `shared/` 与 `backend/` 下的源码文件（不含测试与声明之外的产物）。 */
function sourceFilesOf(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...sourceFilesOf(full))
      continue
    }
    if (entry.name.endsWith(".ts")) out.push(full)
  }
  return out
}

/**
 * 源码里的 `@zjarlin/*` 引用。
 *
 * 只看 `dependencies` 不够：bun workspaces 会 hoist，没写进清单的 import 在仓库里
 * 照样解析得到，而单独安装时才会炸。两条判据一起才守得住「通用库能脱离平台安装」。
 */
function platformImportsOf(): string[] {
  const hits: string[] = []
  for (const part of ["shared", "backend"]) {
    for (const file of sourceFilesOf(join(here, "..", part))) {
      const text = readFileSync(file, "utf8")
      // 静态 `import … from` 与动态 `import()` 都算：两者都会在单独安装时解析失败。
      for (const match of text.matchAll(/(?:from|import\()\s*['"](@zjarlin\/[^'"]+)['"]/g)) {
        hits.push(`${relative(join(here, ".."), file)}: ${match[1]}`)
      }
    }
  }
  return hits
}

const LOGGING_LIBRARIES = [
  "@zjarlin/platform-logger",
  "pino",
  "winston",
  "log4js",
  "bunyan",
  "consola",
  "signale",
]

describe("依赖边界", () => {
  test("不依赖日志库：日志出口只是本包的函数端口", () => {
    const logging = Object.keys(declared).filter(
      (name) => LOGGING_LIBRARIES.includes(name) || /^@zjarlin\/.*logger/.test(name),
    )
    expect(logging).toEqual([])
  })

  test("不依赖任何 @zjarlin 包：通用协议库可以脱离平台单独安装", () => {
    const platform = Object.keys(declared).filter((name) => name.startsWith("@zjarlin/"))
    expect(platform).toEqual([])
  })

  test("源码里不 import 任何 @zjarlin 包（清单漏写时 hoist 会让它在仓库内静默可用）", () => {
    expect(platformImportsOf()).toEqual([])
  })
})
