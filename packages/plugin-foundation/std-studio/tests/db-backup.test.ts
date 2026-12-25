import { expect, setDefaultTimeout, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 子进程的 cwd 必须是包根：`scripts/db-backup.mjs` 是相对 `cwd` 解析的，
// 从 studio 根目录跑 `bun test` 也要能找到脚本。
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// 一个用例里要起 6 次子进程跑备份/恢复脚本；CI runner 冷缓存时实测 7.1s（#455），
// 默认 5s 会把它判成超时，而不是失败。
setDefaultTimeout(30_000)

function run(script: string, args: string[], env: Record<string, string>) {
  return Bun.spawnSync([process.execPath, script, ...args], {
    cwd: packageRoot, env: { ...process.env, ...env }, stdout: 'pipe', stderr: 'pipe',
  })
}

function studio(path: string) {
  const db = new Database(path)
  db.exec(`CREATE TABLE studio_tenant(id TEXT PRIMARY KEY,name TEXT);
    INSERT INTO studio_tenant VALUES('default','default');
    CREATE TABLE runtime_plugin_installation(id TEXT PRIMARY KEY);`)
  db.close()
}

test('底座快照校验、保留份数与恢复保护', () => {
  const dir = mkdtempSync(join(tmpdir(), 'studio backup '))
  try {
    const source = join(dir, 'source.sqlite')
    const backups = join(dir, 'backups')
    studio(source)
    const env = { STD_DATABASE_URL: `sqlite:${source}`, STD_BACKUP_DIR: backups, STD_BACKUP_KEEP: '2' }
    const first = run('scripts/db-backup.mjs', [], env)
    expect(first.exitCode).toBe(0)
    const report = JSON.parse(first.stdout.toString()) as { path: string; sha256: string; kept: number }
    expect(existsSync(report.path)).toBe(true)
    expect(createHash('sha256').update(readFileSync(report.path)).digest('hex')).toBe(report.sha256)
    run('scripts/db-backup.mjs', [], env)
    const third = run('scripts/db-backup.mjs', [], env)
    const kept = JSON.parse(third.stdout.toString()) as { path: string; kept: number; removed: number }
    expect(kept.kept).toBe(2)
    expect(kept.removed).toBeGreaterThanOrEqual(1)

    const restored = join(dir, 'restored.sqlite')
    const restore = run('scripts/db-restore.mjs', [kept.path, '--to', restored], env)
    expect(restore.exitCode).toBe(0)
    const db = new Database(restored, { readonly: true })
    try { expect(db.query('SELECT id FROM studio_tenant').values()).toEqual([['default']]) } finally { db.close() }
    expect(run('scripts/db-restore.mjs', [kept.path, '--to', restored], env).exitCode).toBe(1)
    expect(run('scripts/db-restore.mjs', [kept.path, '--to', restored, '--force'], env).exitCode).toBe(0)
    const owned = run('scripts/db-restore.mjs', [kept.path, '--to', restored, '--force'], { ...env, STD_DB_OWNER: '1000:1000' })
    // 非 root 的 macOS 本机无法 chown 到 1000；root 环境（CI 容器）才校验所有者。
    if (process.getuid?.() === 0) {
      expect(owned.exitCode).toBe(0)
      const stat = statSync(restored)
      expect([stat.uid, stat.gid]).toEqual([1000, 1000])
      expect(stat.mode & 0o777).toBe(0o660)
    }

    const plain = join(dir, 'plain.sqlite')
    new Database(plain).close()
    expect(run('scripts/db-backup.mjs', [], { ...env, STD_DATABASE_URL: `sqlite:${plain}` }).exitCode).not.toBe(0)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
