import type { App } from 'vue'
import DictTag from './components/dict-tag/DictTag.vue'

/**
 * 把字典标签注册到 Vue 模板的全局组件表。
 *
 * 它以前由 `@zjarlin/ui-kit` 的 `installPageComponents` 一起注册 —— 那一批是「通用 UI
 * 组件」，而 `DictTag` 读的是字典 store，属于字典领域。装不装字典包现在是独立决定：
 * 只要页面模板里写了 `<dict-tag>`，就装上 `@zjarlin/system-dict-ui` 并调用这里。
 */
export function installDictPageComponents(app: App): void {
  app.component('DictTag', DictTag)
}
