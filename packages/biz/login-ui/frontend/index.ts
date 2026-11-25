// 登录页展示能力的公开入口。
//
// `./page` 是路由页；`./cordis-plugin` 组合编辑器与预览，向设置中心贡献页签。
// 配置契约不在这里定义，见 `@zjarlin/config-center` 的 `login.mjs`。
export {
    DEFAULT_LOGIN_CONFIGURATION,
    normalizeLoginConfiguration,
    validateLoginConfiguration,
    type LoginConfiguration
} from '../../../common/infra/config-center/frontend/login.mjs'
export { exportLoginConfiguration, LoginExportError } from './export.mjs'
export { default as ImagePicker } from './ImagePicker.vue'
export { default as LoginPresentation } from './LoginPresentation.vue'
export { default as LoginPreviewDialog } from './LoginPreviewDialog.vue'
export { default as LoginSettings } from './LoginSettings.vue'
export { messages as loginMessages } from './messages'

