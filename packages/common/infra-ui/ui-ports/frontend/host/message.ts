import { onResolverChange, getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { UiMessage, UiMessageBox, UiNotification } from '@zjarlin/ui-overlay'
import { HOST_MESSAGE, type HostMessagePort } from '../../shared/message.ts'
import { t } from '@zjarlin/i18n/messages'

/**
 * 宿主消息端口。
 *
 * 页面包不再 auto-import 应用壳的 `useMessage`（那会把宿主词条与壳的路由耦合进包）。
 * 宿主可在启动时注入自己的实现；未注入时使用 element-plus 的等价实现。
 * 按钮文案的兜底词条来自 `@zjarlin/i18n/messages`（`common.ok` / `common.cancel` 等），
 * 与组件查表是同一份扁平表 —— 两处各写一份默认文案就会出现「弹窗按钮与表单按钮不同字」。
 */
export type { ConfirmOptions, HostMessagePort } from '../../shared/message.ts'

const buttons = () => ({
  confirmButtonText: t('common.ok'),
  cancelButtonText: t('common.cancel')
})

const defaultPort: HostMessagePort = {
  info: (content) => UiMessage.info(content),
  error: (content) => UiMessage.error(content),
  success: (content) => UiMessage.success(content),
  warning: (content) => UiMessage.warning(content),
  alert: (content, title = t('common.reminder')) => UiMessageBox.alert(content, title, buttons()),
  alertError: (content, title = t('common.reminder')) =>
    UiMessageBox.alert(content, title, { ...buttons(), type: 'error' }),
  alertSuccess: (content, title = t('common.reminder')) =>
    UiMessageBox.alert(content, title, { ...buttons(), type: 'success' }),
  alertWarning: (content, title = t('common.reminder')) =>
    UiMessageBox.alert(content, title, { ...buttons(), type: 'warning' }),
  notify: (content) => UiNotification.info(content),
  notifyError: (content) => UiNotification.error(content),
  notifySuccess: (content) => UiNotification.success(content),
  notifyWarning: (content) => UiNotification.warning(content),
  confirm: (content, title = t('common.confirmTitle'), options) =>
    UiMessageBox.confirm(content, title, {
      ...buttons(),
      type: options?.type ?? 'warning',
      ...options
    }),
  delConfirm: (content = t('common.delMessage'), title) =>
    UiMessageBox.confirm(content, title ?? t('common.confirmTitle'), {
      ...buttons(),
      type: 'warning'
    }),
  exportConfirm: (content = t('common.exportMessage'), title) =>
    UiMessageBox.confirm(content, title ?? t('common.confirmTitle'), {
      ...buttons(),
      type: 'warning'
    }),
  prompt: (content, title = t('common.reminder')) =>
    UiMessageBox.prompt(content, title, { ...buttons(), type: 'warning' })
}

const fallbackPort: HostMessagePort = defaultPort

let port: HostMessagePort = getServiceOptional(HOST_MESSAGE) ?? fallbackPort

/** 宿主消息实现更换后重新指向新对象（`HOST_MESSAGE` 绑定由宿主插件完成）。 */
onResolverChange(() => {
  port = getServiceOptional(HOST_MESSAGE) ?? fallbackPort
})

/** 与宿主 `useMessage()` 返回值同形的消息门面。 */
export const message: HostMessagePort = {
  info: (content) => port.info(content),
  error: (content) => port.error(content),
  success: (content) => port.success(content),
  warning: (content) => port.warning(content),
  alert: (content, title) => port.alert(content, title),
  alertError: (content, title) => port.alertError(content, title),
  alertSuccess: (content, title) => port.alertSuccess(content, title),
  alertWarning: (content, title) => port.alertWarning(content, title),
  notify: (content) => port.notify(content),
  notifyError: (content) => port.notifyError(content),
  notifySuccess: (content) => port.notifySuccess(content),
  notifyWarning: (content) => port.notifyWarning(content),
  confirm: (content, title, options) => port.confirm(content, title, options),
  delConfirm: (content, title) => port.delConfirm(content, title),
  exportConfirm: (content, title) => port.exportConfirm(content, title),
  prompt: (content, title) => port.prompt(content, title)
}

export const useMessage = (): HostMessagePort => message
export const useMessageBox = () => UiMessageBox
export const useNotification = () => UiNotification
