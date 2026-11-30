export { PluginRegistryController } from './controller/plugin-registry-controller.ts'
export { PluginRegistryService } from './service/plugin-registry-service.ts'
export {
  applyEntryChange,
  decodeEntryConfig,
  enabledEntries,
  listEntries,
  planRestore,
  removeEntry,
  upsertEntry,
} from './persistence.ts'
export type { RuntimePluginDbPort, RuntimePluginRow } from './persistence.ts'
