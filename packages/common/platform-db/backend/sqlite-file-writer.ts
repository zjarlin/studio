import { mkdir, open, rename, rm } from "node:fs/promises"
import { dirname } from "node:path"

import type { SqliteFileWriter } from "./contract.ts"

/**
 * `SqliteFileWriter` 的 Node / Bun 实现：把 sql.js 内存库原子写回文件。
 *
 * ## 为什么它单独一个文件、并且不被驱动静态 import
 *
 * `typeorm-connection.ts` 会整个进浏览器产物（`backend-ts/src/browser-runtime.ts`
 * 调 `sqljsDriver.connect` 在页面里建库）。文件系统那部分做成注入端口
 * （见 `contract.ts` 的 `SqliteFileWriter`）：浏览器不传 `location`、也不传本实现，
 * 于是浏览器图里不再出现 `node:fs/promises` / `node:path`。
 *
 * 本文件只由「确实要有文件」的调用方 import —— 目前是
 * `backend-ts/src/database/runtime.ts`（服务端）与 `@zjarlin/system-database`
 * 的文件迁移路径。`exports` 里没有它：它是实现细节，不该被功能包随手引用。
 */
export const nodeSqliteFileWriter: SqliteFileWriter = {
  /** 原子替换：先写同目录临时文件，`fsync` 后再 `rename`，失败不破坏原文件。 */
  async write(location: string, bytes: Uint8Array): Promise<void> {
    const directory = dirname(location)
    await mkdir(directory, { recursive: true })
    const temporary = `${location}.${process.pid}.${Date.now()}.tmp`
    const handle = await open(temporary, "wx")
    try {
      await handle.writeFile(bytes)
      await handle.sync()
    } finally {
      await handle.close()
    }

    try {
      await rename(temporary, location)
    } catch (error) {
      await rm(temporary, { force: true })
      throw error
    }
  },
}
