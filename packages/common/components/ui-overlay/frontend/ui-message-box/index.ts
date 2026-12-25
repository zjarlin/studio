import { currentUiSkinRegistry, type UiMessageBoxService } from '../ui-skin/index.ts'

const service = () => currentUiSkinRegistry().requireService<UiMessageBoxService>('MessageBox')

/** 确认框入口保持 Element Plus 风格的 Promise 语义，由当前皮肤决定渲染与取消行为。 */
export const UiMessageBox: UiMessageBoxService = {
  alert: (message, title, options) => service().alert(message, title, options),
  confirm: (message, title, options) => service().confirm(message, title, options),
  prompt: (message, title, options) => service().prompt(message, title, options),
}
