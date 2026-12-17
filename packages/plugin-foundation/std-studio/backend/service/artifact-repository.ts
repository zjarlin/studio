import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { verifyArtifact, type Artifact, type Release } from '../model/artifact.ts'

type Selection = Pick<Release, 'id' | 'version' | 'sha256'> & { enabled: number }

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
      if (!sqlite) return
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

  list() {
    return this.db.query<Selection>(`SELECT i.id, a.version, i.sha256, i.enabled
      FROM runtime_plugin_installation i JOIN runtime_plugin_artifact a ON i.sha256=a.sha256 AND i.id=a.id`)
  }

  async read(id: string, version: string, sha256: string) {
    const [row] = await this.db.query<{archive:Uint8Array}>(`SELECT archive FROM runtime_plugin_artifact
      WHERE id=? AND version=? AND sha256=?`,[id,version,sha256])
    if (row) return verifyArtifact(Buffer.from(row.archive), { id, version, sha256 }, 'upload')
  }

  select(item: Artifact, enabled: boolean) {
    return this.db.query(`INSERT INTO runtime_plugin_installation(id,sha256,enabled) VALUES(?,?,?)
      ON CONFLICT(id) DO UPDATE SET sha256=excluded.sha256, enabled=excluded.enabled`,
    [item.manifest.id, item.sha256, Number(enabled)])
  }

  remove(id: string) {
    return this.db.query('DELETE FROM runtime_plugin_installation WHERE id=?', [id])
  }
}
