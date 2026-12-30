import * as icons from '@element-plus/icons-vue'
import type { Component } from 'vue'

/**
 * 无头图标名：不依赖任何视觉库前缀的短名（`plus`、`arrow-down`、`office-building`）。
 * 视觉库的包名只留在图标源层；`ep:*` 等 iconify 全名只是兼容入口。
 */
export type IconName = string

/** iconify 集合前缀：`radix-icons:` / `ep:` …，原样交给宿主的 iconify 渲染端口。 */
const ICONIFY_SET_PREFIX = /^[a-z0-9-]+:/

/** 本地图标表：键是无头短名（kebab-case），值是图标组件。 */
const localIcons = new Map(
  Object.entries(icons as Record<string, Component>).map(([componentName, component]) => [
    componentName
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .toLowerCase(),
    component,
  ]),
)

/** 无头图标清单：与视觉库前缀无关的短名，按字母序。 */
export const iconOptions = [...localIcons.keys()].sort()

/**
 * 把一个图标名规范成无头短名：`ep:arrow-down` / `arrow-down` 都是 `arrow-down`。
 * `svg-icon:*` 与图标源里没有的 iconify 全名原样返回，交给各自的渲染路径。
 */
export const toIconKey = (name: string): string => {
  const value = name.trim()
  if (!value || value.startsWith('svg-icon:') || !ICONIFY_SET_PREFIX.test(value)) return value
  const local = value.replace(ICONIFY_SET_PREFIX, '')
  return localIcons.has(local) ? local : value
}

/** 解析成本地图标组件；无头短名与兼容的 `ep:*` 都能解析，找不到返回 undefined。 */
export const resolveIcon = (name: string): Component | undefined => {
  const value = toIconKey(name)
  return value && !ICONIFY_SET_PREFIX.test(value) ? localIcons.get(value) : undefined
}

/** 本地图标表是否包含该无头短名；`ep:*` 等兼容名先规整。 */
export const hasLocalIcon = (name: string): boolean => localIcons.has(toIconKey(name))

/** 作为可渲染的组件：无头短名使命中本地图标；找不到时退回有名字的图标组件。 */
export const iconComponentOf = (name: string): Component | string => resolveIcon(name) ?? name
