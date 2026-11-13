import type { Component } from 'vue'

/**
 * 宿主基础组件端口。
 *
 * Icon / DictTag / CropperAvatar 的唯一实现已下沉到本包 `components/`，宿主启动时把
 * 同一份实现注入这里（Icon / DictTag 同时全局注册给模板）。InputPassword 属于各应用的
 * 视觉基元（密码强度条），由宿主自行实现后注入；CropperAvatar 宿主可覆盖但默认取本包实现。
 *
 * 未注册时返回占位组件（渲染空 span），保证独立预览与单元测试不崩。
 */
export interface HostComponentMap {
  Icon: Component
  DictTag: Component
  InputPassword: Component
  CropperAvatar: Component
  /** 访问租户切换器：绑定宿主路由/标签页行为，由宿主注入，包内只读渲染。 */
  TenantVisit: Component
  /**
   * 登录页设置面板（`@zjarlin/feature-login` 的 `settings` 入口）。
   *
   * 登录页是独立功能包而不是 ui-kit 的一部分：`SettingsDrawer` 属于共享壳，它需要
   * 「登录页页签」，但不能 import 功能包（否则 ui-kit ← feature-login 成环）。
   * 所以这里只留一个端口，宿主启动时把功能包实现注入进来。
   */
  LoginSettings: Component
  /**
   * 登录页预览弹窗（`@zjarlin/feature-login` 的 `preview` 入口）。
   *
   * 由设置面板的 `preview` 事件驱动 `v-model`，弹窗本体（含示例表单与样式）归功能包。
   */
  LoginPreview: Component
}

export type HostComponentName = keyof HostComponentMap

const Placeholder: Component = {
  name: 'HostComponentPlaceholder',
  render: () => null
}

const registry: Partial<HostComponentMap> = {}

/** 宿主启动时注册基础组件。 */
export function configureHostComponents(next: Partial<HostComponentMap>): void {
  Object.assign(registry, next)
}

/** 取宿主注册的基础组件；`any` 返回值避免包内 TSX/模板对具体 props 做静态校验。 */
export function hostComponent(name: HostComponentName): any {
  return registry[name] ?? Placeholder
}
