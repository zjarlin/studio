// 通用 UI 端口只在编译期注册绑定插件。组件包依赖这里，不再回头依赖装配壳 `ui-kit`。
export {
  HostStorageBean,
  HostViewportCompiletimePlugin,
  IconRendererCompiletimePlugin,
  PageCacheCompiletimePlugin
} from './frontend/di.ts'
