export {
  Component,
  Container,
  createToken,
  decoratedProviderModule,
  InversifyBridge,
  Provides,
  Single,
  inject,
  multiInject,
  type ServiceToken,
  type Token,
} from '../backend/index.ts'

export { createDecoratedContainer } from './container.ts'
export {
  CompiletimePlugin,
  resolveCompiletimePluginOrder,
  type CompiletimePluginPhase,
  type CompiletimePluginType,
} from './compiletime-plugin.ts'
