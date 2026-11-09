import { ElMessage, ElMessageBox, ElNotification, type MessageBoxData } from 'element-plus'
import { t } from './i18n'

/**
 * 宿主消息端口。
 *
 * 页面包不再 auto-import 应用壳的 `useMessage`（那会把宿主 i18n 词条与壳的路由耦合进包）。
 * 宿主可在启动时注入自己的实现；未注入时使用 element-plus 的等价实现。
 */
export interface ConfirmOptions {
  type?: 'success' | 'warning' | 'info' | 'error'
  confirmButtonText?: string
  cancelButtonText?: string
}

export interface HostMessagePort {
  info: (content: string) => void
  error: (content: string) => void
  success: (content: string) => void
  warning: (content: string) => void
  alert: (content: string, title?: string) => unknown
  alertError: (content: string, title?: string) => unknown
  alertSuccess: (content: string, title?: string) => unknown
  alertWarning: (content: string, title?: string) => unknown
  notify: (content: string) => void
  notifyError: (content: string) => void
  notifySuccess: (content: string) => void
  notifyWarning: (content: string) => void
  confirm: (content: string, title?: string, options?: ConfirmOptions) => Promise<MessageBoxData>
  delConfirm: (content?: string, title?: string) => Promise<MessageBoxData>
  exportConfirm: (content?: string, title?: string) => Promise<MessageBoxData>
  prompt: (content: string, title?: string) => Promise<MessageBoxData>
}

const buttons = () => ({
  confirmButtonText: t('common.ok'),
  cancelButtonText: t('common.cancel')
})

const defaultPort: HostMessagePort = {
  info: (content) => ElMessage.info(content),
  error: (content) => ElMessage.error(content),
  success: (content) => ElMessage.success(content),
  warning: (content) => ElMessage.warning(content),
  alert: (content, title = t('common.reminder')) => ElMessageBox.alert(content, title, buttons()),
  alertError: (content, title = t('common.reminder')) =>
    ElMessageBox.alert(content, title, { ...buttons(), type: 'error' }),
  alertSuccess: (content, title = t('common.reminder')) =>
    ElMessageBox.alert(content, title, { ...buttons(), type: 'success' }),
  alertWarning: (content, title = t('common.reminder')) =>
    ElMessageBox.alert(content, title, { ...buttons(), type: 'warning' }),
  notify: (content) => ElNotification.info(content),
  notifyError: (content) => ElNotification.error(content),
  notifySuccess: (content) => ElNotification.success(content),
  notifyWarning: (content) => ElNotification.warning(content),
  confirm: (content, title = t('common.confirmTitle'), options) =>
    ElMessageBox.confirm(content, title, {
      ...buttons(),
      type: options?.type ?? 'warning',
      ...options
    }),
  delConfirm: (content = t('common.delMessage'), title) =>
    ElMessageBox.confirm(content, title ?? t('common.confirmTitle'), {
      ...buttons(),
      type: 'warning'
    }),
  exportConfirm: (content = t('common.exportMessage'), title) =>
    ElMessageBox.confirm(content, title ?? t('common.confirmTitle'), {
      ...buttons(),
      type: 'warning'
    }),
  prompt: (content, title = t('common.reminder')) =>
    ElMessageBox.prompt(content, title, { ...buttons(), type: 'warning' })
}

let port: HostMessagePort = defaultPort

/** 宿主启动时注入自己的 message 实现（可选）。 */
export function configureHostMessage(next: HostMessagePort): void {
  port = { ...defaultPort, ...next }
}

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

/** 兼容 `const message = useMessage()` 的写法。 */
export const useMessage = (): HostMessagePort => message
