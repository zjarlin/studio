import type { Token } from '@zjarlin/cordis-ext/resolver'
import type { UiMessageBoxResult } from '@zjarlin/ui-overlay/ui-skin'

export type MessageBoxData = UiMessageBoxResult

export const HOST_MESSAGE: Token<HostMessagePort> = Symbol.for('host:message')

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
