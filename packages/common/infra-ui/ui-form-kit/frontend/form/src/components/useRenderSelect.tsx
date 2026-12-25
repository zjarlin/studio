// 表单 schema 类型住在 `@zjarlin/ui-foundation/types/schema`；原先这条相对路径指向
// ui-kit 迁走前的 `frontend/types/schema.ts`，搬家后一直悬空（tsc 只在 include 到它时
// 才报错，页面构建因为 isolatedModules 与 any 边界静默放过）。
import type { ComponentOptions, FormSchema } from '@zjarlin/ui-foundation/types/schema'
import { UiOption, UiOptionGroup } from '@zjarlin/ui-overlay'
import { getSlot } from '@zjarlin/ui-foundation/vue/tsxHelper'
import type { Slots } from 'vue'

export const useRenderSelect = (slots: Slots) => {
  // 渲染 select options
  const renderSelectOptions = (item: FormSchema) => {
    // 如果有别名，就取别名
    const labelAlias = item?.componentProps?.optionsAlias?.labelField
    return item?.componentProps?.options?.map((option) => {
      if (option?.options?.length) {
        return (
          <UiOptionGroup label={option[labelAlias || 'label']}>
            {() => {
              return option?.options?.map((v) => {
                return renderSelectOptionItem(item, v)
              })
            }}
          </UiOptionGroup>
        )
      } else {
        return renderSelectOptionItem(item, option)
      }
    })
  }

  // 渲染 select option item
  const renderSelectOptionItem = (item: FormSchema, option: ComponentOptions) => {
    // 如果有别名，就取别名
    const labelAlias = item?.componentProps?.optionsAlias?.labelField
    const valueAlias = item?.componentProps?.optionsAlias?.valueField

    const { label, value, ...other } = option

    return (
      <UiOption
        {...other}
        label={labelAlias ? option[labelAlias] : label}
        value={valueAlias ? option[valueAlias] : value}
      >
        {{
          default: () =>
            // option 插槽名规则，{field}-option
            item?.componentProps?.optionsSlot
              ? getSlot(slots, `${item.field}-option`, { item: option })
              : undefined
        }}
      </UiOption>
    )
  }

  return {
    renderSelectOptions
  }
}
