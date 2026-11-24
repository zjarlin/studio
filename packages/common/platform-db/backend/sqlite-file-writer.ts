import { mkdir, open, readFile, rename, rm } from "node:fs/promises"
import { dirname } from "node:path"

import type { SqliteFileReader, SqliteFileWriter } from "./contract.ts"

/**
 * sql.js 内存库的**文件读写**：只有 Node / Bun 形态用得到。
 *
 * ## 为什么它单独一个文件、并且不被驱动静态 import
 *
 * `backend/connection-sqljs.ts` 会整个进浏览器产物（`backend-ts/src/browser-runtime.ts`
 * 在页面里建库）。文件系统那部分做成注入端口（见 `contract.ts` 的
 * `SqliteFileWriter` / `SqliteFileReader`）：浏览器不传 `location`、也不传本实现，
 * 于是浏览器图里不再出现 `node:fs/promises` / `node:path`。
 *
 * 本文件只由「确实要有文件」的调用方 import —— 目前是宿主的
 * `backend-ts/src/database/runtime.ts`（服务端）与 `@zjarlin/system-database`
 * 的文件迁移路径。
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

/**
 * 读回内存库字节。
 *
 * 文件不存在返回 `undefined`（= 首次启动、空库起），**不**吞掉其它错误：
 * 把 `EACCES` 也当成空库会让下一次落盘把原有数据整份覆盖掉。
 */
export const nodeSqliteFileReader: SqliteFileReader = {
  async read(location: string): Promise<Uint8Array | undefined> {
    try {
      return await readFile(location)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
      throw error
    }
  },
}
