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
} from './service/plugin-registry-persistence.ts'
export type {
  PluginRegistryDbPort,
  PluginRegistryRow,
} from './service/plugin-registry-persistence.ts'
