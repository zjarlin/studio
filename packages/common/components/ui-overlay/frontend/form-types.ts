// 表单域的通用形状（原 element-plus 导出的类型名）。
export interface FormInstance {
  validate: (callback?: (valid: boolean, fields?: Record<string, unknown>) => void) => Promise<boolean>
  validateField: (props?: string | string[], callback?: (valid: boolean) => void) => Promise<boolean>
  resetFields: () => void
  clearValidate: (props?: string | string[]) => void
}

export type FormItemRule = Record<string, unknown>

export interface CascaderOption {
  value?: unknown
  label?: string
  children?: CascaderOption[]
  disabled?: boolean
  [key: string]: unknown
}

export interface CascaderProps {
  value?: string
  label?: string
  children?: string
  disabled?: string
  [key: string]: unknown
}
