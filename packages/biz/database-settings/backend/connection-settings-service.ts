import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import type { ConnectionInput, ConnectionSettings, ConnectionView } from '../shared/index.ts'

/** 页面只可指定文件名；不能把 SQLite 的写回目标指向部署目录以外。 */
export function parseConnection(value: unknown): ConnectionInput {
  if (typeof value === 'object' && value !== null && 'dialect' in value) {
    if (value.dialect === 'sqlite' && 'filename' in value && typeof value.filename === 'string'
      && /^[\p{L}\p{N}_-][\p{L}\p{N}_. -]{0,120}\.(?:sqlite3?|db)$/iu.test(value.filename)) {
      return { dialect: 'sqlite', filename: value.filename }
    }
    if (value.dialect === 'postgres' && 'url' in value && typeof value.url === 'string' && value.url.length <= 4096) {
      const url = URL.parse(value.url)
      // 禁止通过 DSN 指定本地证书、Unix socket 或其它驱动专用参数。
      if (url && ['postgres:', 'postgresql:'].includes(url.protocol) && /^[\w.[\]:-]+$/.test(url.hostname)
        && /^\/[\w.%-]+$/.test(url.pathname) && !url.hash
        && [...url.searchParams].every(([key, mode]) => key === 'sslmode' && ['disable', 'require', 'verify-full'].includes(mode))
        && url.searchParams.size <= 1 && url.username && url.password) {
        return { dialect: 'postgres', url: url.href }
      }
    }
  }
  throw new Error('请填写有效的 PostgreSQL 连接串（含账号密码）或 SQLite 文件名')
}

export function describeConnection(input: ConnectionInput): ConnectionView {
  if (input.dialect === 'sqlite') return { dialect: 'sqlite', target: basename(input.filename) }
  const url = URL.parse(input.url)
  if (!url) throw new Error('部署的 PostgreSQL 地址格式无效')
  return { dialect: 'postgres', target: `${url.host}${url.pathname}` }
}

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
