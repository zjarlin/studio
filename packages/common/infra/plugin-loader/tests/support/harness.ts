import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** 一个用完即删的临时目录（落到系统 tmp，不碰仓库）。 */
export interface TempDir {
  readonly path: string
  cleanup(): Promise<void>
}

export async function tempDir(prefix = "plugin-loader-"): Promise<TempDir> {
  const path = await mkdtemp(join(tmpdir(), prefix))
  return {
    path,
    cleanup: () => rm(path, { recursive: true, force: true }),
  }
}

/**
 * 在临时目录里铺一个最小的「插件目录」：`node_modules/<name>` 里放一个可解析的包。
 *
 * 手写 `package.json` 而不是 `bun add`：用例不该依赖网络，也不该改宿主的依赖图；
 * 解析锚点要证明的是「锚在这个目录」，不是「包管理器能装包」。
 */
export async function installFakePackage(
  root: string,
  name: string,
  entrySource: string,
): Promise<string> {
  const dir = join(root, "node_modules", ...name.split("/"))
  await mkdir(dir, { recursive: true })
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify(
      { name, version: "0.0.0", type: "module", exports: { ".": "./index.mjs" } },
      null,
      2,
    ),
  )
  await writeFile(join(dir, "index.mjs"), entrySource)
  return dir
}
