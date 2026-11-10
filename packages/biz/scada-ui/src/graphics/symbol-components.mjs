// 组件图元注册表：资产里只存组件键，组件实现由宿主在构建期打进应用。
// 这样「复杂图元用真 Vue 写」（响应式、动画、生命周期、Element Plus 控件）
// 与「资产不含可执行源码」可以同时成立：
// - 资产被复制、导入、共享时只会带一个键，不会带代码；
// - 没有注册该键的宿主自动退回静态 parts，不会白屏或报错。
import { shallowReactive } from 'vue'

const components = shallowReactive(new Map())

/** 注册一批组件图元：{ key: Component }。重复键直接覆盖，便于热更新。 */
export function registerSymbolComponents(definitions) {
  for (const [key, component] of Object.entries(definitions ?? {})) {
    if (!component) continue
    components.set(key, component)
  }
}

/** 注销：宿主卸载插件或替换实现时调用。 */
export function unregisterSymbolComponents(keys) {
  for (const key of keys ?? []) components.delete(key)
}

/** 按组件键取实现；没有注册返回 undefined，调用方据此回退 parts。 */
export function resolveSymbolComponent(key) {
  return key ? components.get(key) : undefined
}

/** 已注册的组件键，供编辑器只列出当前宿主真正能画的组件。 */
export function listSymbolComponents() {
  return [...components.keys()].sort()
}
