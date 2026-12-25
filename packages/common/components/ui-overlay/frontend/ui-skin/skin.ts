import { inject, type App, type Component, type InjectionKey } from 'vue'
import { UI_SKIN, UiSkinRegistry, setActiveUiSkinRegistry, type UiSkin, type UiSkinName } from './registry.ts'
import { UiLoadingDirective } from './loading.ts'

export type {
  SkinComponent,
  UiMessageBoxAction,
  UiMessageBoxResult,
  UiMessageBoxService,
  UiMessageService,
  UiNotificationService,
  UiLoadingOptions,
  UiLoadingService,
  UiSkin,
  UiSkinDescriptor,
  UiSkinName,
  UiSkinOption,
} from './registry.ts'
export {
  currentUiSkinRegistry,
  UI_SKIN,
  UiSkinRegistry,
  createSkinResolver,
  resolveSkinComponent,
  setActiveUiSkinRegistry,
} from './registry.ts'

export interface UiSkinHandle {
  readonly name: UiSkinName | undefined
  /** 当前皮肤里名为 `name` 的组件；找不到时抛错（或 `required=false` 时返回 undefined）。 */
  component(name: string, required?: boolean): Component | undefined
}

/**
 * 皮肤组合式入口。组件在 setup 里 `const skin = useUiSkin()`，
 * 模板里用 `<component :is="skin.component('Button')" …>` 渲染当前皮肤的实现。
 *
 * 显式传 `registry` 时优先用它（便于测试注入）；否则 inject 应用级注册表。
 */
export function useUiSkin(registry?: UiSkinRegistry, fallback: InjectionKey<UiSkinRegistry> = UI_SKIN): UiSkinHandle {
  const resolved = registry ?? inject(fallback)
  if (!resolved) {
    throw new Error('未提供 UI 皮肤注册表：请在应用入口 provide(UI_SKIN) 或安装 UiSkinPlugin')
  }
  return {
    get name(): UiSkinName | undefined {
      return resolved.active()?.name
    },
    component(name: string, required = true): Component | undefined {
      const found = resolved.active()?.components[name]
      if (!found && required) {
        throw new Error(`当前 UI 皮肤「${resolved.active()?.name ?? '未激活'}」缺少组件 ${name}`)
      }
      return found
    },
  }
}

/** 应用插件：给 `app.use()` 用，让所有子组件都能 inject 到皮肤注册表。 */
export const UiSkinPlugin = {
  install(app: App, options: { registry: UiSkinRegistry }) {
    setActiveUiSkinRegistry(options.registry)
    app.provide(UI_SKIN, options.registry)
    // 无头 `v-loading`：皮肤提供 `Loading` 服务时由它画遮罩，没装插件/没提供能力时静默。
    app.directive('loading', UiLoadingDirective)
  },
}

export { useUiSkinComponent, type UiSkinComponentExposure, type UiSkinComponentHandle } from './component.ts'
export { UiLoadingDirective, createLoadingDirective, normalizeLoadingOptions, type UiLoadingValue } from './loading.ts'
