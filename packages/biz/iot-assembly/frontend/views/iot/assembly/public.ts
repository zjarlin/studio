// 「装配」功能切片的公开入口（SPI）。
//
// 宿主和其他切片只依赖这里：
//   * `installAssemblyPanels()` 把装配页签注册进详情工作台；
//   * `ComponentLibraryDrawer` 供「产品与设备」打开组件库；
//   * 文案包供宿主并进全局 i18n。
// 向导、物模型草稿、协议选择、连接校验等内部实现保持私有，重排目录不影响调用方。
export { installAssemblyPanels } from './install'
export { default as ComponentLibraryDrawer } from './authoring/ComponentLibraryDrawer.vue'
export type { AssemblyView, ComponentDefinition, DriverDescriptor, ModelDocument } from './shared/types'
export {
  zhCN as assemblyMessagesZhCN,
  en as assemblyMessagesEn
} from './shared/messages'
export {
  zhCN as modelMessagesZhCN,
  en as modelMessagesEn
} from './shared/modelMessages'
export {
  zhCN as setupMessagesZhCN,
  en as setupMessagesEn
} from './shared/setupMessages'
