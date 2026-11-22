import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { ConnectionInput, ConnectionSettings, ConnectionView } from '../shared/index.ts'
import { describeConnection, parseConnection } from './connection-policy.ts'

export async function readOverride(file: string): Promise<ConnectionInput | null> {
  let contents: string
  try {
    contents = await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
  try {
    return parseConnection(JSON.parse(contents))
  } catch {
    throw new Error('数据库连接覆盖文件无效，请由运维修复或移走该文件后重启')
  }
}

/**
 * 主数据库连接的领域服务（简单业务：没有第二个实现，也不需要独立 Repository）。
 *
 * 已启动的目标保持不变；只有通过检查的完整配置才会原子替换下次启动配置。
 */
export class ConnectionSettingsService {
  constructor(
    private readonly file: string,
    private readonly deployment: ConnectionView,
    readonly startup: ConnectionInput | null,
    private readonly verify: (input: ConnectionInput) => Promise<void>,
  ) {}

  async state(): Promise<ConnectionSettings> {
    const saved = await readOverride(this.file)
    return {
      active: this.startup ? describeConnection(this.startup) : this.deployment,
      next: saved ? describeConnection(saved) : this.deployment,
      restartRequired: JSON.stringify(saved) !== JSON.stringify(this.startup),
      overridden: saved !== null,
    }
  }

  async save(input: ConnectionInput): Promise<void> {
    const value = parseConnection(input)
    await this.verify(value)
    await mkdir(dirname(this.file), { recursive: true, mode: 0o700 })
    const tmp = `${this.file}.${randomUUID()}.tmp`
    try {
      await writeFile(tmp, JSON.stringify(value), { mode: 0o600, flag: 'wx' })
      await rename(tmp, this.file)
    } finally {
      await rm(tmp, { force: true })
    }
  }

  async reset(): Promise<void> {
    await rm(this.file, { force: true })
  }
}
