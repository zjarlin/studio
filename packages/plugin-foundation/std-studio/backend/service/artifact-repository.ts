import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { verifyArtifact, type Artifact, type Release } from '../model/artifact.ts'

type Selection = Pick<Release, 'id' | 'version' | 'sha256'> & { enabled: unknown; autoUpdate: boolean }
export type ArtifactVersion = { version: string; sha256: string; manifest: string; source: string; installed: boolean; autoUpdate: boolean }
export type ArtifactReference = Pick<Release, 'id' | 'version' | 'sha256'>

function bit(value: unknown): boolean {
  return value === true || value === 1 || value === '1'
}

export class ArtifactRepository {
  constructor(private readonly db: HostDatabase) {}

  async initialize() {
    const sqlite = this.db.dialect === 'sqlite'
    if (sqlite) await this.db.query('PRAGMA journal_mode=WAL')
    const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8')
    await this.db.transaction(async tx => {
      for (const sql of schema.split(';').filter(s => s.trim())) {
        await tx.query(sqlite ? sql : sql.replace('archive BLOB', 'archive BYTEA'))
      }
      if (!sqlite) {
        await tx.query('ALTER TABLE runtime_plugin_installation ADD COLUMN IF NOT EXISTS auto_update INTEGER NOT NULL DEFAULT 1')
        return
      }
      const selectionColumns = await tx.query<{name:string}>('PRAGMA table_info(runtime_plugin_installation)')
      if (!selectionColumns.some(c => c.name === 'auto_update')) {
        await tx.query('ALTER TABLE runtime_plugin_installation ADD COLUMN auto_update INTEGER NOT NULL DEFAULT 1')
      }
      const columns = await tx.query<{name:string}>('PRAGMA table_info(runtime_plugin_artifact)')
      if (!columns.some(c => c.name === 'archive_base64')) return
      await tx.query("ALTER TABLE runtime_plugin_artifact ADD COLUMN archive BLOB NOT NULL DEFAULT X''")
      const rows = await tx.query<{sha256:string}>('SELECT sha256 FROM runtime_plugin_artifact')
      for (const {sha256} of rows) {
        const [row] = await tx.query<{archive_base64:string}>('SELECT archive_base64 FROM runtime_plugin_artifact WHERE sha256=?',[sha256])
        const bytes = Buffer.from(row!.archive_base64,'base64')
        if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw Error(`历史制品损坏：${sha256}`)
        await tx.query('UPDATE runtime_plugin_artifact SET archive=? WHERE sha256=?',[bytes,sha256])
      }
      await tx.query('ALTER TABLE runtime_plugin_artifact DROP COLUMN archive_base64')
      await tx.query(`UPDATE runtime_plugin_artifact SET source='upload' WHERE source='market'
        OR sha256 IN (SELECT sha256 FROM runtime_plugin_installation)`)
    })
  }

  async uploads(): Promise<Release[]> {
    const rows = await this.db.query<{manifest:string;sha256:string}>("SELECT manifest,sha256 FROM runtime_plugin_artifact WHERE source='upload'")
    return rows.map(({manifest,sha256}) => ({ ...JSON.parse(manifest), sha256 }))
  }

  async upload(bytes: Buffer): Promise<Release> {
    const {manifest,sha256,files} = verifyArtifact(bytes, undefined, 'upload')
    const {id,version} = manifest
    const rows = await this.db.query(`INSERT INTO runtime_plugin_artifact(id,version,sha256,manifest,source,archive)
      VALUES(?,?,?,?,'upload',?) ON CONFLICT(id,version) DO UPDATE SET source='upload'
      WHERE runtime_plugin_artifact.sha256=excluded.sha256 RETURNING sha256`,
      [id,version,sha256,Buffer.from(files['manifest.json']!).toString(),bytes])
    if (!rows.length) throw Error(`同版本摘要冲突：${id}@${version}`)
    return {...manifest,sha256}
  }

  async list(): Promise<Selection[]> {
    const rows = await this.db.query<Selection & { enabled: unknown; auto_update: unknown }>(`SELECT i.id, a.version, i.sha256, i.enabled, i.auto_update
      FROM runtime_plugin_installation i JOIN runtime_plugin_artifact a ON i.sha256=a.sha256 AND i.id=a.id`)
    return rows.map(row => ({ ...row, autoUpdate: bit(row.auto_update) }))
  }

  async versions(id: string): Promise<ArtifactVersion[]> {
    const rows = await this.db.query<{version:string;sha256:string;manifest:string;source:string;installed:unknown;auto_update:unknown}>(
      `SELECT a.version, a.sha256, a.manifest, a.source,
        CASE WHEN i.id IS NOT NULL THEN 1 ELSE 0 END AS installed, i.auto_update
       FROM runtime_plugin_artifact a
       LEFT JOIN runtime_plugin_installation i ON i.id=a.id AND i.sha256=a.sha256
       WHERE a.id=? ORDER BY a.version`, [id])
    return rows.map(row => ({
      version: row.version,
      sha256: row.sha256,
      manifest: row.manifest,
      source: row.source,
      installed: bit(row.installed),
      autoUpdate: bit(row.auto_update),
    }))
  }

  async find(id: string, version: string, sha256?: string): Promise<ArtifactReference | undefined> {
    const rows = await this.db.query<ArtifactReference>(
      `SELECT id, version, sha256 FROM runtime_plugin_artifact WHERE id=? AND version=?${sha256 ? ' AND sha256=?' : ''} LIMIT 1`,
      sha256 ? [id, version, sha256] : [id, version])
    return rows[0]
  }

  async findByDigest(id: string, sha256: string): Promise<ArtifactReference | undefined> {
    const rows = await this.db.query<ArtifactReference>(
      'SELECT id, version, sha256 FROM runtime_plugin_artifact WHERE id=? AND sha256=? LIMIT 1',
      [id, sha256])
    return rows[0]
  }

  async read(id: string, version: string, sha256: string) {
    const [row] = await this.db.query<{archive:Uint8Array}>(`SELECT archive FROM runtime_plugin_artifact
      WHERE id=? AND version=? AND sha256=?`,[id,version,sha256])
    if (row) return verifyArtifact(Buffer.from(row.archive), { id, version, sha256 }, 'upload')
  }

  async select(item: Artifact, enabled: boolean, autoUpdate?: boolean): Promise<boolean> {
    const [current] = await this.db.query<{ sha256: string; enabled: unknown; auto_update: unknown }>(
      'SELECT sha256, enabled, auto_update FROM runtime_plugin_installation WHERE id=?', [item.manifest.id])
    const nextAutoUpdate = autoUpdate ?? (current ? bit(current.auto_update) : true)
    if (current && current.sha256 === item.sha256 && bit(current.enabled) === enabled && bit(current.auto_update) === nextAutoUpdate) {
      return false
    }
    await this.db.query(`INSERT INTO runtime_plugin_installation(id,sha256,enabled,auto_update) VALUES(?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET sha256=excluded.sha256, enabled=excluded.enabled, auto_update=excluded.auto_update`,
    [item.manifest.id, item.sha256, Number(enabled), Number(nextAutoUpdate)])
    return true
  }

  remove(id: string) {
    return this.db.query('DELETE FROM runtime_plugin_installation WHERE id=?', [id])
  }
}
