// SQLite 底座快照：VACUUM INTO 一致性备份，校验完整性与外键后输出摘要。
import { Database } from 'bun:sqlite'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { studioDataDir } from '../backend/data-dir.ts'

const url = process.env.STD_DATABASE_URL ?? `sqlite:${join(studioDataDir(), 'studio.sqlite')}`
if (!url.startsWith('sqlite:')) {
  console.error('仅支持 SQLite 现场库；PostgreSQL 请使用 pg_dump')
  process.exit(2)
}
const source = resolve(url.slice(7))
const dir = resolve(process.env.STD_BACKUP_DIR ?? 'backups')
const keep = Number(process.env.STD_BACKUP_KEEP ?? 10)
if (!Number.isInteger(keep) || keep < 1) {
  console.error('STD_BACKUP_KEEP 必须是正整数')
  process.exit(2)
}
await mkdir(dir, { recursive: true, mode: 0o700 })
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const target = join(dir, `studio-${stamp}-${crypto.randomUUID().slice(0, 8)}.sqlite`)
const db = new Database(source, { readonly: true })
try {
  db.query('VACUUM INTO ?').run(target)
} finally {
  db.close()
}
const copy = new Database(target, { readonly: true })
try {
  const integrity = copy.query('PRAGMA integrity_check').values()
  const foreign = copy.query('PRAGMA foreign_key_check').values()
  if (integrity.length !== 1 || integrity[0]?.[0] !== 'ok') throw Error('备份完整性检查失败')
  if (foreign.length) throw Error(`备份存在 ${foreign.length} 条失效外键，拒绝作为回滚点`)
  const [tenant] = copy.query("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='studio_tenant'").values()
  if (!tenant?.[0]) throw Error('备份不是底座库：缺少 studio_tenant')
} finally {
  copy.close()
}
const bytes = await readFile(target)
const sha256 = createHash('sha256').update(bytes).digest('hex')
const targetName = basename(target)
const files = (await readdir(dir)).filter(name => /^studio-.*\.sqlite$/.test(name)).sort()
let removed = 0
while (files.length > keep) {
  const old = files.shift()
  if (old && old !== targetName) {
    await rm(join(dir, old), { force: true })
    removed++
  }
}
const kept = (await readdir(dir)).filter(name => /^studio-.*\.sqlite$/.test(name)).length
console.log(JSON.stringify({ path: target, bytes: bytes.byteLength, sha256, kept, removed }))
