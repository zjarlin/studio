/**
 * 前端插件契约。
 *
 * 与 JVM 侧 `PluginManifest` 一一对应：菜单、页面、控件、接口、主题与品牌都是可组装资产，
 * 宿主只负责装载与组装，不感知业务语义。清单按当前菜单粒度划分插件。
 */

/** 资产种类，取值与 JVM 侧 `PluginAssetKind` 对齐。 */
export type PluginAssetKind =
  | 'menu'
  | 'page'
  | 'widget'
  | 'api'
  | 'theme'
  | 'branding'
  | 'panel'
  | 'command'

/** 一条可组装资产；`kind + key` 全局唯一，`revision` 变化代表需要热更新。 */
export interface PluginAsset {
  kind: PluginAssetKind
  key: string
  revision: string
  payload?: unknown
}

/** 前端插件描述：清单的前端半边。 */
export interface PluginDescriptor {
  id: string
  name: string
  version: string
  revision: string
  requires?: string[]
  enabled?: boolean
  assets: PluginAsset[]
}

/** 品牌贡献：左上角文案、Logo 与主题变量。 */
export interface BrandingContribution {
  title?: string
  logo?: string
  themeTokens?: Record<string, string>
}

/** 品牌解析结果，始终可渲染。 */
export interface ResolvedBranding {
  title: string
  logo: string
  themeTokens: Record<string, string>
}

/** 页面控件贡献：拖拽搭建时的最小可放置单元。 */
export interface WidgetContribution {
  key: string
  name: string
  /** 控件渲染入口，可为组件或元素标记；内核不解释其内部结构。 */
  component?: unknown
  element?: unknown
  /** 来源到后端接口资产的映射，页面节点的 config.source 据此绑定接口。 */
  apiBySource?: Record<string, string>
}

/** 页面节点：拖拽搭建产物的一个节点，children 用于容器嵌套。 */
export interface PageNode {
  id: string
  widget: string
  config?: Record<string, unknown>
  children?: PageNode[]
  /** 设计器画布坐标，供设计态还原；运行态可忽略。 */
  position?: { x: number; y: number; scale?: number; rotation?: number }
  label?: string
}

/** 设计器画布节点：与 `DrawingNode` 兼容的最小子集。 */
export interface SceneNode {
  id: string
  symbol: string
  x?: number
  y?: number
  scale?: number
  rotation?: number
  label?: string
  config?: Record<string, unknown>
}

/** 设计器画布文档。 */
export interface SceneDocument {
  nodes: SceneNode[]
}

/** 页面资产：内核统一消费的页面形态。 */
export interface PageAsset {
  kind: 'page'
  key: string
  revision: string
  payload: PageContribution
}

/** 节点到后端接口的绑定结果。 */
export interface PageApiBinding {
  nodeId: string
  widget: string
  source: string
  api: string
}

/** 页面贡献：拖拽搭建产物本身。 */
export interface PageContribution {
  key: string
  title: string
  route: string
  order?: number
  nodes: PageNode[]
}

/** 菜单贡献：一个菜单项；父级由 parent 声明，缺省挂到根。 */
export interface MenuContribution {
  key: string
  title: string
  route?: string
  icon?: string
  parent?: string
  order?: number
}

/** 解析后的页面节点，控件贡献随节点一起下发。 */
export interface ResolvedPageNode {
  id: string
  widget: string
  widgetName: string
  config: Record<string, unknown>
  children: ResolvedPageNode[]
}

/** 解析后的页面：可直接交给渲染宿主。 */
export interface ResolvedPage {
  pluginId: string
  key: string
  title: string
  route: string
  order: number
  nodes: ResolvedPageNode[]
}

/** 组装后的路由/菜单项。 */
export interface RouteEntry {
  name: string
  path: string
  title: string
  icon?: string
  parent?: string
  order: number
  pluginId: string
  source: 'page' | 'menu'
}

/** 热更新结果：变更集与校验错误。 */
export interface PluginSetResult {
  ok: boolean
  errors: string[]
  added: string[]
  updated: string[]
  removed: string[]
  unchanged: string[]
}
