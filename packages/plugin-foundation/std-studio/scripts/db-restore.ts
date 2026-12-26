// 从已验证快照恢复 SQLite 底座。必须在底座停止时执行；默认不覆盖已有目标。
import { Database } from 'bun:sqlite'
import { access, chmod, chown, copyFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { studioDataDir } from '../backend/data-dir.ts'

const args = process.argv.slice(2)
const backup = args.find(arg => !arg.startsWith('--'))
const force = args.includes('--force')
const toIndex = args.indexOf('--to')
const url = process.env.STD_DATABASE_URL ?? `sqlite:${join(studioDataDir(), 'studio.sqlite')}`
if (!backup) {
  console.error('用法：bun run db:restore <备份文件> [--to 目标路径] [--force]')
  process.exit(2)
}
if (!url.startsWith('sqlite:')) {
  console.error('仅支持 SQLite；PostgreSQL 请使用 pg_restore')
  process.exit(2)
}
const target = resolve(toIndex >= 0 ? args[toIndex + 1] ?? '' : url.slice(7))
if (toIndex >= 0 && !args[toIndex + 1]) {
  console.error('--to 需要目标路径')
  process.exit(2)
}

async function exists(path: string) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

if (await exists(target) && !force) {
  console.error(`目标已存在：${target}\n请先停止底座并移走现库，确认后再加 --force 覆盖。`)
  process.exit(1)
}

function verify(path: string) {
  const db = new Database(path, { readonly: true })
  try {
    const integrity = db.query('PRAGMA integrity_check').values()
    const foreign = db.query('PRAGMA foreign_key_check').values()
    if (integrity.length !== 1 || integrity[0]?.[0] !== 'ok') throw Error('完整性检查失败')
    if (foreign.length) throw Error(`存在 ${foreign.length} 条失效外键`)
    const [tenant] = db.query("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='studio_tenant'").values()
    if (!tenant?.[0]) throw Error('不是底座库：缺少 studio_tenant')
    const [history] = db.query("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='runtime_plugin_installation'").values()
    return { pluginsTable: Boolean(history?.[0]) }
  } finally {
    db.close()
  }
}

const info = verify(resolve(backup))
await copyFile(resolve(backup), target)
verify(target)
// 容器常以固定 UID 运行；以 root 恢复时必须显式交还所有权，否则库只读。
if (process.env.STD_DB_OWNER) {
  const match = /^(\d+):(\d+)$/.exec(process.env.STD_DB_OWNER)
  if (!match) {
    console.error('STD_DB_OWNER 格式应为 uid:gid')
    process.exit(2)
  }
  await chown(target, Number(match[1]), Number(match[2]))
  await chmod(target, 0o660)
}
console.log(JSON.stringify({
  restored: target,
  from: resolve(backup),
  pluginsTable: info.pluginsTable,
  owner: process.env.STD_DB_OWNER ?? null,
  warning: '请确认底座已停止后再启动，旧库如需保留请提前改名。',
}))
