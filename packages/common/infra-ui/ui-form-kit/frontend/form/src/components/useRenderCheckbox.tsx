// 表单 schema 类型住在 `@zjarlin/ui-foundation/types/schema`（原 ui-kit `frontend/types/schema.ts`，已迁走）。
import type { FormSchema } from '@zjarlin/ui-foundation/types/schema'
import { UiCheckbox, UiCheckboxButton } from '@zjarlin/ui-overlay'
import { defineComponent } from 'vue'

export const useRenderCheckbox = () => {
  const renderCheckboxOptions = (item: FormSchema) => {
    // 如果有别名，就取别名
    const labelAlias = item?.componentProps?.optionsAlias?.labelField
    const valueAlias = item?.componentProps?.optionsAlias?.valueField
    const Com = (item.component === 'Checkbox' ? UiCheckbox : UiCheckboxButton) as ReturnType<
      typeof defineComponent
    >
    return item?.componentProps?.options?.map((option) => {
      const { ...other } = option
      return (
        <Com {...other} label={option[valueAlias || 'value']}>
          {option[labelAlias || 'label']}
        </Com>
      )
    })
  }

  return {
    renderCheckboxOptions
  }
}
