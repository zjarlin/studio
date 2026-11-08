import type { Component } from 'vue'

/**
 * 宿主基础组件端口。
 *
 * 页面包不得 import 应用壳的 `@/components/*`：Icon / DictTag / InputPassword /
 * CropperAvatar 属于各应用的视觉基元（图标体系、密码强度条、裁剪弹窗实现不同），
 * 由宿主在启动时注册，包内按名字取。
 *
 * 未注册时返回占位组件（渲染空 span），保证独立预览与单元测试不崩。
 */
export interface HostComponentMap {
  Icon: Component
  DictTag: Component
  InputPassword: Component
  CropperAvatar: Component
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
