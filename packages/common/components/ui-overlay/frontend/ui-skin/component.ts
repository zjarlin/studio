import { computed, ref, type Component, type ComponentPublicInstance, type ComputedRef, type Ref } from 'vue'
import { useUiSkin } from './skin.ts'

export type UiSkinComponentExposure = Record<string, (...args: any[]) => any>

export interface UiSkinComponentHandle {
  readonly component: ComputedRef<Component>
  readonly surface: Ref<ComponentPublicInstance | undefined>
  readonly exposed: UiSkinComponentExposure
}

/**
 * 无头组件壳的统一实现：解析当前皮肤、持有底层实例，并把 `$ref` 上的组件方法动态转发给当前皮肤。
 * 这样 `validate()`、`focus()`、`clearValidate()` 等 Element/BUI 公开实例方法无需在核心逐个声明。
 */
export function useUiSkinComponent(name: string): UiSkinComponentHandle {
  const skin = useUiSkin()
  const component = computed<Component>(() => {
    const found = skin.component(name, false)
    if (!found) {
      throw new Error(`当前 UI 皮肤没有注册 ${name} 组件`)
    }
    return found
  })
  // 注意：返回值里的 component 是 computed，无头组件模板 <component :is="component"> 每次渲染都会
  // 重新解析当前皮肤的组件对象，皮肤切换时无需重挂载。
  const surface = ref<ComponentPublicInstance>()
  const exposed = new Proxy({} as UiSkinComponentExposure, {
    get(_target, key) {
      if (typeof key !== 'string') {
        return undefined
      }
      if (key === '$el') {
        return surface.value?.$el
      }
      const source = surface.value as unknown as Record<string, unknown> | undefined
      const value = source?.[key]
      return typeof value === 'function' ? value.bind(source) : value
    },
  })
  return { component, surface, exposed }
}
