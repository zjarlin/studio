// 登录页展示能力的公开入口。
//
// `./page` 是路由页（宿主懒加载挂载，不传 props）；`./settings` / `./preview` 是
// 宿主注入给 `@zjarlin/ui-kit` 的 `SettingsDrawer` 的组件端口实现。
// 配置契约不在这里定义，见 `@zjarlin/config-center` 的 `login.mjs`。
export { default as LoginPage } from './LoginPage.vue'
export { default as LoginPresentation } from './LoginPresentation.vue'
export { default as LoginSettings } from './LoginSettings.vue'
export { default as LoginPreviewDialog } from './LoginPreviewDialog.vue'
export { default as ImagePicker } from './ImagePicker.vue'
export { messages as loginMessages } from './messages'
export { exportLoginConfiguration, LoginExportError } from './export.mjs'
export {
  DEFAULT_LOGIN_CONFIGURATION,
  normalizeLoginConfiguration,
  validateLoginConfiguration,
  type LoginConfiguration
} from '../../config-center/frontend/login.mjs'
