import { h, type Component, type ComponentPublicInstance, type PropType, type Ref } from 'vue'
import { defineComponent } from 'vue'

/**
 * `Ui*` 皮肤壳的统一实现：渲染当前皮肤组件，透传全部 attrs 与插槽（含 scope），
 * 并把 `surface` 设为皮肤实例的 ref，供无头组件 `$ref` 转发方法（`validate()` / `focus()` 等）。
 */
export const UiProxy = defineComponent({
  name: 'UiProxy',
  inheritAttrs: false,
  props: {
    component: { type: Object as PropType<Component>, required: true },
    surface: { type: Object as PropType<Ref<ComponentPublicInstance | undefined>>, default: undefined },
  },
  setup(props, { attrs, slots }) {
    return () => h(props.component, { ...attrs, ref: props.surface }, slots)
  },
})
