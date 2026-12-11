import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { SqliteFileReader, SqliteFileWriter } from './contract.ts'

/**
 * sql.js 内存库的**文件读写**：只有 Node / Bun 形态用得到。
 *
 * ## 为什么它单独一个文件、并且不被驱动静态 import
 *
 * `driver/sqljs.ts` 是运行时中立的方言实现：契约测试（Node/Bun + 内存库）与
 * 浏览器形态都会 import 它。任何 `node:*` 静态 import 都会把「有没有文件系统」
 * 焊进模块求值期，构建器还可能把它降级成 `undefined` —— 缺陷只在真正写盘时才炸。
 *
 * 所以文件系统做成注入端口（{@link SqliteFileWriter} / {@link SqliteFileReader}），
 * 本文件只由「确实要有文件」的调用方 import：本包的 `./node-connection`
 * （`nodeSqliteFileReader` / `nodeSqliteFileWriter` 从那里装进 `DbConnectOptions`），
 * 以及桌面壳一类自带进程的宿主。
 */

export const nodeSqliteFileWriter: SqliteFileWriter = {
  /** 原子替换：先写同目录临时文件，`fsync` 后再 `rename`，失败不破坏原文件。 */
  async write(location: string, bytes: Uint8Array): Promise<void> {
    const directory = dirname(location)
    await mkdir(directory, { recursive: true })
    const temporary = `${location}.${process.pid}.${Date.now()}.tmp`
    const handle = await open(temporary, 'wx')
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
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  },
}
