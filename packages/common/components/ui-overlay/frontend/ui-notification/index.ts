import { currentUiSkinRegistry, type UiNotificationService } from '../ui-skin/index.ts'

const service = () => currentUiSkinRegistry().requireService<UiNotificationService>('Notification')

export const UiNotification: UiNotificationService = {
  success: (options) => service().success(options),
  warning: (options) => service().warning(options),
  error: (options) => service().error(options),
  info: (options) => service().info(options),
  closeAll: () => service().closeAll(),
}
