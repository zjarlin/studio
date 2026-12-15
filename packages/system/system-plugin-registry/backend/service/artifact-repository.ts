import { placeholderOf } from '@zjarlin/tgm-ext/contract'
import { namedResultOf } from '@zjarlin/tgm-ext/backend'
import type { PluginRegistryDbPort } from './plugin-registry-persistence.ts'
import { verifyArtifact, type Artifact } from '../model/artifact.ts'

export interface Installation {
  id: string
  version: string
  sha256: string
  enabled: number
}

export class ArtifactRepository {
  constructor(private readonly db: PluginRegistryDbPort) {}

  private async query<T extends object>(sql: string, values: (string | number)[] = []) {
    let index = 0
    const dialect = this.db.connection().placeholder
    const statement = sql.replace(/\?/g, () => placeholderOf(dialect, ++index))
    return namedResultOf<T>(await this.db.client().rawSql(statement, values)).rows
  }

  list() {
    return this.query<Installation>('SELECT i.id, a.version, i.sha256, i.enabled FROM runtime_plugin_installation i JOIN runtime_plugin_artifact a ON i.sha256=a.sha256 AND i.id=a.id')
  }

  async read(id: string, version: string, sha256: string) {
    const [row] = await this.query<{ sha256: string; source: string; archive_base64: string }>(
      'SELECT sha256, source, archive_base64 FROM runtime_plugin_artifact WHERE id=? AND version=?', [id, version])
    if (!row) {
      return undefined
    }
    if (row.sha256 !== sha256) {
      throw new Error(`同版本摘要冲突：${id}@${version}`)
    }
    return verifyArtifact(Buffer.from(row.archive_base64, 'base64'), { id, version, sha256 }, row.source)
  }

  async save(artifact: Artifact) {
    const { manifest, sha256, bytes, source } = artifact
    await this.query('INSERT INTO runtime_plugin_artifact (id, version, sha256, manifest, source, archive_base64) VALUES (?, ?, ?, ?, ?, ?)',
      [manifest.id, manifest.version, sha256, Buffer.from(artifact.files['manifest.json']!).toString(), source, bytes.toString('base64')])
  }

  async select(artifact: Artifact, enabled: boolean) {
    await this.query('INSERT INTO runtime_plugin_installation (id, sha256, enabled) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET sha256=excluded.sha256, enabled=excluded.enabled',
      [artifact.manifest.id, artifact.sha256, enabled ? 1 : 0])
  }

  async remove(id: string) {
    await this.query('DELETE FROM runtime_plugin_installation WHERE id=?', [id])
  }
}
