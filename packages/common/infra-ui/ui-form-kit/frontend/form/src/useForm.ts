import type { FormInstance } from '@zjarlin/ui-overlay'
import { nextTick, ref, unref } from 'vue'
import type { FormSchema, FormSetPropsType, Recordable } from '@zjarlin/ui-foundation/types/schema'
import type { FormExpose } from '../index.ts'
import type Form from './Form.vue'
import type { FormProps } from './types.ts'

/**
 * `useForm()` —— 命令式操作 `<Form>` 实例的入口（`setValues` / `setSchema` /
 * `addSchema` / `getFormData`）。
 *
 * 它以前在 `frontend/hooks/useForm.ts`：按「是不是 hook」这一**后缀**分目录，
 * 于是同一个功能的组件与操作句柄被拆到两棵树下 —— 改 `Form.vue` 的暴露方法要同时
 * 打开 `hooks/` 与 `components/form/`，而 `hooks/` 里另一个文件（`useCache`）
 * 跟表单毫无关系，只是碰巧也叫 hook。
 *
 * 判据是**领域**不是后缀：这个文件只操作 `Form` 的 `FormExpose`，离开表单包就没有意义，
 * 所以它与 `Form.vue`、`README.md` 同住 `components/form/`，由 `@zjarlin/ui-form-kit/form`
 * 一并导出。`useCache` 跟着它服务的端口走（`@zjarlin/ui-ports/host/storage`），`hooks/` 目录因此消失。
 */
export const useForm = (props?: FormProps) => {
  // From实例
  const formRef = ref<typeof Form & FormExpose>()

  // UiForm实例
  const elFormRef = ref<FormInstance>()

  /**
   * @param ref Form实例
   * @param elRef UiForm实例
   */
  const register = (ref: typeof Form & FormExpose, elRef: FormInstance) => {
    formRef.value = ref
    elFormRef.value = elRef
  }

  const getForm = async () => {
    await nextTick()
    const form = unref(formRef)
    if (!form) {
      console.error('The form is not registered. Please use the register method to register')
    }
    return form
  }

  // 一些内置的方法
  const methods: {
    setProps: (props: Recordable) => void
    setValues: (data: Recordable) => void
    getFormData: <T = Recordable | undefined>() => Promise<T>
    setSchema: (schemaProps: FormSetPropsType[]) => void
    addSchema: (formSchema: FormSchema, index?: number) => void
    delSchema: (field: string) => void
  } = {
    setProps: async (props: FormProps = {}) => {
      const form = await getForm()
      form?.setProps(props)
      if (props.model) {
        form?.setValues(props.model)
      }
    },

    setValues: async (data: Recordable) => {
      const form = await getForm()
      form?.setValues(data)
    },

    /**
     * @param schemaProps 需要设置的schemaProps
     */
    setSchema: async (schemaProps: FormSetPropsType[]) => {
      const form = await getForm()
      form?.setSchema(schemaProps)
    },

    /**
     * @param formSchema 需要新增数据
     * @param index 在哪里新增
     */
    addSchema: async (formSchema: FormSchema, index?: number) => {
      const form = await getForm()
      form?.addSchema(formSchema, index)
    },

    /**
     * @param field 删除哪个数据
     */
    delSchema: async (field: string) => {
      const form = await getForm()
      form?.delSchema(field)
    },

    /**
     * @returns 表单数据
     */
    getFormData: async <T = Recordable>(): Promise<T> => {
      const form = await getForm()
      return form?.formModel as T
    }
  }

  props && methods.setProps(props)

  return {
    register,
    elFormRef,
    methods
  }
}
