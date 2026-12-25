import { currentUiSkinRegistry, type UiMessageService } from '../ui-skin/index.ts'

const service = () => currentUiSkinRegistry().requireService<UiMessageService>('Message')

/** 命令式消息入口：调用发生在组件 setup 之外，因此从 UiSkinPlugin 登记的当前注册表取适配器。 */
export const UiMessage: UiMessageService = {
  success: (message, options) => service().success(message, options),
  warning: (message, options) => service().warning(message, options),
  error: (message, options) => service().error(message, options),
  info: (message, options) => service().info(message, options),
  closeAll: () => service().closeAll(),
}
