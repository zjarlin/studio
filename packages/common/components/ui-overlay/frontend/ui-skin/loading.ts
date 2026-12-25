import type { Directive, DirectiveBinding } from 'vue'
import { currentUiSkinRegistry } from './registry.ts'
import type { UiLoadingOptions, UiLoadingService } from './registry.ts'

/**
 * 无头 `v-loading` 的取值：与 Element Plus 指令同形，调用方不用改模板。
 * - `true` / `false`：开关；
 * - 字符串：加载文案；
 * - 对象：`text` 文案 + `background` 底色（`'transparent'` 为透明遮罩）。
 */
export type UiLoadingValue = boolean | string | UiLoadingOptions | null | undefined

const LOADING_STATE = Symbol('zjarlin.ui.loading.state')

interface ElementLoadingState {
  dispose?: () => void
  active?: boolean
  options?: UiLoadingOptions
}

function stateOf(element: HTMLElement): ElementLoadingState {
  return ((element as unknown as Record<symbol, ElementLoadingState>)[LOADING_STATE] ??= {})
}

/**
 * 解析指令入参：显式入参优先，其次是 Element Plus 惯例的 `element-loading-text` /
 * `element-loading-background` 静态属性（无头层只读属性，样式由皮肤决定）。
 */
export function normalizeLoadingOptions(
  value: UiLoadingValue,
  element?: { getAttribute(name: string): string | null }
): UiLoadingOptions {
  const explicit: UiLoadingOptions =
    typeof value === 'string'
      ? { text: value }
      : value && typeof value === 'object'
        ? value
        : {}
  return {
    text: explicit.text ?? element?.getAttribute('element-loading-text') ?? '',
    background: explicit.background ?? element?.getAttribute('element-loading-background') ?? '',
  }
}

/**
 * 把当前皮肤接入 `v-loading`：无皮肤（未装 `UiSkinPlugin`）时静默不动，
 * 皮肤没提供 `loading` 服务时不抛错（无头层不该因为皮肤缺能力把页面搞挂）。
 */
/** 取当前注册表；未安装 `UiSkinPlugin` 时返回 undefined（指令静默）。 */
function activeRegistry(): ReturnType<typeof currentUiSkinRegistry> | undefined {
  try {
    return currentUiSkinRegistry()
  } catch {
    return undefined
  }
}

export function createLoadingDirective(registry = activeRegistry): Directive<HTMLElement, UiLoadingValue> {
  const apply = (element: HTMLElement, binding: DirectiveBinding<UiLoadingValue>) => {
    const state = stateOf(element)
    const loading = registry()?.service<UiLoadingService>('Loading')
    if (!binding.value || !loading) {
      if (state.dispose) {
        state.dispose()
        state.dispose = undefined
      }
      state.active = false
      return
    }
    const options = normalizeLoadingOptions(binding.value, element)
    state.active = true
    state.options = options
    state.dispose = loading.show(element, options)
  }
  return {
    mounted(element, binding) {
      apply(element, binding)
    },
    updated(element, binding) {
      const state = stateOf(element)
      // 布尔值没变时 Vue 不重跑 updated；文案/底色可能换，只有需要时重建遮罩。
      const next = normalizeLoadingOptions(binding.value, element)
      const same = state.active === Boolean(binding.value)
        && state.options?.text === next.text
        && state.options?.background === next.background
      if (same) return
      if (state.dispose) {
        state.dispose()
        state.dispose = undefined
      }
      apply(element, binding)
    },
    unmounted(element) {
      const state = stateOf(element)
      state.dispose?.()
      state.dispose = undefined
      state.active = false
    },
  }
}

/** 供 `app.use(UiSkinPlugin)` 注册的独立指令对象。 */
export const UiLoadingDirective: Directive<HTMLElement, UiLoadingValue> = createLoadingDirective()
