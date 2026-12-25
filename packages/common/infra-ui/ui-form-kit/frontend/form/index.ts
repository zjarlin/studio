import Form from './src/Form.vue'
import type {
  FormSchema,
  FormSetPropsType,
  Recordable
} from '@zjarlin/ui-foundation/types/schema'
import { UiForm, type FormInstance } from '@zjarlin/ui-overlay'

export interface FormExpose {
  setValues: (data: Recordable) => void
  setProps: (props: Recordable) => void
  delSchema: (field: string) => void
  addSchema: (formSchema: FormSchema, index?: number) => void
  setSchema: (schemaProps: FormSetPropsType[]) => void
  formModel: Recordable
  // `ComponentRef` 不是全局类型（element-plus 也没导出过它），这里用
  // element-plus 自己的 `FormInstance`；`UiForm` 的实例就是它。
  getElFormRef: () => FormInstance
}

/**
 * 表单域的唯一入口：组件、操作句柄与它暴露给外部的接口形状。
 *
 * `useForm` 以前在 `frontend/hooks/useForm.ts`（按「是不是 hook」这一后缀分目录），
 * 现在与 `Form.vue` 同住 `src/` 并由这里导出 —— 用 `<Form>` 和用 `useForm()`
 * 是同一件事的两种写法，不该让人翻两棵树。
 */
export { Form }
export { useForm } from './src/useForm.ts'
export type { FormProps } from './src/types.ts'
