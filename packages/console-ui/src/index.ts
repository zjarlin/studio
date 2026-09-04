export { ConsoleCatalogPage, parseConsoleSearch, type ConsoleSearch } from './page-host'
export { AppShell, toSplat } from './components/composed/app-shell/app-shell'
export { CatalogProvider, useCatalog } from './catalog/context'
export type { CatalogIndex } from './catalog/types'
export { AccessContextQuerySync, useAccessContextGeneration } from './lib/access-context-sync'
export type { AdminAccessContext } from './lib/access-context'
export {
  consoleFeatureSpis,
  consolePageRegistry,
  createConsolePageRegistry,
  resolvePage,
} from './features/page-registry'
export type {
  ConsoleFeatureSpi,
  ConsolePage,
  ConsolePageProps,
  ConsolePageRegistry,
  Setting,
  Settings,
} from './spi'
export { settingsRegistry } from './settings/contributions'
export { SettingsPanel } from './settings/settings-panel'
