<script setup lang="ts">
import { getCurrentInstance, useAttrs } from 'vue'
import type { FormItemRule } from '../form-types'
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiFormItem', inheritAttrs: false })
const props = defineProps<{
  prop?: string | string[]
  label?: string
  labelWidth?: string | number
  required?: boolean
  rules?: FormItemRule | FormItemRule[]
  error?: string
  showMessage?: boolean
  inlineMessage?: boolean
  size?: '' | 'large' | 'default' | 'small'
  for?: string
  validateStatus?: '' | 'success' | 'error' | 'validating'
  statusIcon?: boolean
  /** 标签尾缀（如「必填」「选填」）。不是校验语义，只供皮肤渲染。 */
  tag?: string
  tagType?: 'required' | 'optional'
  showTag?: boolean
}>()
const { component, surface, exposed } = useUiSkinComponent('FormItem')
defineExpose(exposed)

const attrs = useAttrs()
const instance = getCurrentInstance()

/**
 * 只把「有值」的键交给皮肤。
 *
 * 不能直接写 `v-bind="{ ...$attrs, ...props }"`：Vue 会对未传的 Boolean prop 做归一化
 * （showTag → false），展开后会把 $attrs 里的真值盖掉；也不能把 props 里的 'tag' 之外的键丢掉
 * （label / error / required 是组件声明的 prop，不放进 v-bind 就会被 Vue 当成 attrs 传给皮肤，
 * 皮肤拿到的 label 会是 undefined）。所以：attrs 全保留 + 声明过的 props 只挑有值的那个覆盖。
 */
function bindProps(): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...(attrs as Record<string, unknown>) }
  const values = props as unknown as Record<string, unknown>
  for (const key of Object.keys(values)) {
    const value = values[key]
    if (value !== undefined && value !== false) {
      merged[key] = value
    }
  }
  // showTag 是布尔：只在调用方显式传了 false 时才下发 false；未传时不写键（皮肤按「显示」处理）。
  if (props.showTag === false && 'showTag' in (instance?.vnode.props ?? {})) {
    merged.showTag = false
  }
  return merged
}
</script>

<template>
  <component :is="component" ref="surface" v-bind="bindProps()">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </component>
</template>
