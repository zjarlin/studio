/**
 * Runtime CRUD 的安装钩子：列表区、表单与元数据编辑器都已是
 * `@zjarlin/ui-overlay` 的无头组件，不再注册 Avue，也不再注入字典用的 axios 适配器。
 * 没有全局注册要做，宿主调用它仍是空操作（保留导出，避免调用方一起改）。
 */
export function installRuntimeCrud(): void {
  // 无头组件随 `@zjarlin/ui-overlay` 自己的皮肤插件装配。
}
