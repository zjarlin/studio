import './styles.css'

export * from './components'
export { message as BuiMessage, messageBox as BuiMessageBox, notification as BuiNotification } from './message'
export * from './icons'

export type FormInstance = {
  validate: (callback?: (valid: boolean, fields?: Record<string, unknown>) => void) => Promise<boolean>
  validateField: (props?: string | string[], callback?: (valid: boolean) => void) => Promise<boolean>
  resetFields: () => void
  clearValidate: (props?: string | string[]) => void
}
export type FormItemRule = Record<string, unknown>
