import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import type { EntryChange } from '@zjarlin/plugin-loader/shared'
import {
  applyEntryChange,
  decodeEntryConfig,
  listEntries,
  removeEntry,
  type RuntimePluginRow,
} from './runtime-plugin-persistence.ts'
import type { PluginRegistryEntryDto } from '../../shared/index.ts'

/** 插件注册表后端 Service，复用宿主唯一的 runtime_plugin 端口。 */
@Single()
export class PluginRegistryService {
  constructor(@inject(GRM_DB) private readonly db: Pick<Db, 'connection'>) {}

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

  private dtoOf(row: RuntimePluginRow): PluginRegistryEntryDto {
    return {
      id: row.id,
      name: row.name,
      ...(row.config === null ? {} : { config: decodeEntryConfig(row) }),
      enabled: row.enabled !== 0,
      sort: row.sort,
    }
  }
}
