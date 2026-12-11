import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import type { EntryChange } from '@zjarlin/plugin-loader/shared'
import {
  applyEntryChange,
  decodeEntryConfig,
  listEntries,
  removeEntry,
  type PluginRegistryDbPort,
  type PluginRegistryRow,
} from './plugin-registry-persistence.ts'
import type { PluginRegistryEntryDto } from '../../shared/index.ts'

/**
 * `/system/runtime-plugin` 的 HTTP 面背后的服务。
 *
 * 它只把库里的行翻成读回形状；「这次变更写哪几列」全在持久化端口里，
 * 这里不再判一遍。连接面直接用端口的 `PluginRegistryDbPort`，不就地展开一遍
 * `Pick<Db, 'connection'>` —— 两处各写一份，收窄的边界就不止一处管了。
 */
@Single()
export class PluginRegistryService {
  constructor(@inject(GRM_DB) private readonly db: PluginRegistryDbPort) {}

  async list(): Promise<PluginRegistryEntryDto[]> {
    const rows = await listEntries(this.db)
    return rows.map((row) => this.dtoOf(row))
  }

  async apply(change: EntryChange): Promise<void> {
    await applyEntryChange(this.db, change)
  }

  async remove(id: string): Promise<void> {
    await removeEntry(this.db, id)
  }

  private dtoOf(row: PluginRegistryRow): PluginRegistryEntryDto {
    return {
      id: row.id,
      name: row.name,
      ...(row.config === null ? {} : { config: decodeEntryConfig(row) }),
      enabled: row.enabled !== 0,
      sort: row.sort,
    }
  }
}
