import { existsSync } from 'node:fs'
import { openDatabase, type HostDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'

export type Options = {sourceTenant:string;targetTenant:string;apply?:string}
type Migration = (source:HostDatabase,target:HostDatabase,options:Options) => Promise<unknown>

async function connect(key:string) {
  const url = process.env[key]
  if (!url || (url.startsWith('sqlite:') && !existsSync(url.slice(7)))) { throw Error(`请检查 ${key}，数据库文件必须已存在`) }
  return openDatabase(url, { postgresDriver, bunSqliteDriver })
}

async function main(migrate:Migration) {
  const [flag,apply,...rest] = process.argv.slice(2)
  if (flag !== undefined && (flag !== '--apply' || !apply || rest.length)) { throw Error('写入时请指定 --apply <预检摘要>') }
  if (process.env.LEGACY_DATABASE_URL === process.env.MIGRATION_DATABASE_URL) { throw Error('请分别配置独立源库和目标库') }
  const source = await connect('LEGACY_DATABASE_URL')
  try {
    if (source.dialect === 'sqlite') { await source.query('PRAGMA query_only=ON') }
    const target = await connect('MIGRATION_DATABASE_URL')
    try {
      const report = await migrate(source,target,{sourceTenant:process.env.LEGACY_TENANT??'',targetTenant:process.env.MIGRATION_TENANT??'',apply})
      console.log(JSON.stringify(report))
    } finally { await target.close() }
  } finally { await source.close() }
}

export async function runMigration(label:string,migrate:Migration) {
  try { await main(migrate) } catch (error) {
    console.error(`${label}迁移失败：`,error instanceof Error && /^[\u4e00-\u9fff]/.test(error.message) ? error.message : '请检查数据库连接、权限和表结构')
    process.exitCode = 1
  }
}
