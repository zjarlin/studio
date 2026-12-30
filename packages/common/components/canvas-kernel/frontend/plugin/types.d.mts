import type { Component } from 'vue'
import type { Group } from 'leafer-ui'
import type { CanvasEventType } from '../events/event-map.d.mts'
import type { SymbolTemplateParameter } from '../catalog/catalog.mjs'

/** 图元零件：路径或文本，fill/stroke 使用调色板语义键。 */
export interface SymbolPart {
  id: string
  image?: string
  d?: string
  text?: string
  x?: number
  y?: number
  fontSize?: number
  width?: number
  height?: number
  fill?: string
  stroke?: string
  strokeWidth?: number
}

/** 具名端口，坐标在图元本地坐标系（默认 128×128）。 */
export interface SymbolPort {
  id: string
  x: number
  y: number
}

/** 图元定义（与 graphics/catalog 的 SymbolDefinition 兼容）。 */
export interface SymbolDefinition {
  code: string
  category: string
  width: number
  height: number
  parts: SymbolPart[]
  ports: SymbolPort[]
  signals: string[]
  template?: { source: string; parameters?: SymbolTemplateParameter[] }
  html?: { source: string; parameters?: Array<{ name: string; type: 'number' | 'string' | 'boolean'; value: unknown }>; script?: string }
  /**
   * 组件图元：声明「用宿主注册的哪个 Vue 组件来画」。
   * 组件代码由宿主在构建期打进应用（真实 Vue SFC，可用响应式/动画/生命周期），
   * 资产里只保存组件键，不保存可执行源码——因此不新增「资产能跑任意脚本」的风险。
   * parts 仍是必需的静态兜底：缩略图、导出与没有该组件的宿主按它绘制。
   */
  component?: { key: string }
}

/** 只读节点视图：事件/属性回调的上下文，禁止回写文档。 */
export interface SymbolNodeView {
  id: string
  symbol: string
  /** 画布上该节点的显示名；组件可以拿它做标题，不参与持久化校验。 */
  label?: string
  value?: unknown
  quality?: string
  state?: string
  now?: number
  config?: Record<string, unknown>
  /** 宿主注入的页面数据（列表行、分类树、分页与错误），组件只读消费。 */
  data?: Record<string, unknown>
  /** 运行态上下文：变量/函数按标识的最新值（只在图元源码引用 `ctx.标识` 时由宿主注入）。 */
  ctx?: Record<string, unknown>
}

/** 属性贡献：驱动属性面板 schema 化渲染。 */
export interface PropertyContribution {
  key: string
  label: string
  /**
   * `list` 让属性成为可增删排序的配置列表（查询条件、表格列、分类数据、动作），
   * 每项按 `itemSchema` 递归渲染，做到「一切皆配置」。
   */
  /**
   * `json` 表示「一整段 JSON 文档」：表单 schema、图表配置这类结构无法拆成固定字段，
   * 值本身就是校验单位（仍是纯 JSON，不允许函数与脚本）。
   */
  /**
   * `id` 用于标识类字段：字符串与数字都合法（接口返回的雪花 id 常常是数字），
   * 统一按字符串归一化，避免同一份配置因为写入方式不同而校验失败。
   */
  kind: 'text' | 'number' | 'select' | 'color' | 'boolean' | 'binding' | 'list' | 'id' | 'json'
  default?: unknown
  options?: Array<{ label: string; value: string | number }>
  group?: string
  apply?: (value: unknown, node: SymbolNodeView) => Record<string, unknown>
  /** 该字段允许由运行数据覆盖，供数据绑定目标选择。 */
  bindable?: boolean
  /** 数值输入的上下界与步长，供组件 props 契约生成面板控件。 */
  min?: number
  max?: number
  step?: number
  /** 数值单位，只用于面板显示，不参与配置存储。 */
  unit?: string
  /** 列表项的字段定义；仅 kind === 'list' 生效，可逐层嵌套。 */
  itemSchema?: PropertyContribution[]
  /**
   * 选项来源：宿主按 kind 提供候选清单（画面、资源、字段、图元节点、数据表、变量）。
   * `variables` 是变量资源清单，采集历史这类「绑定到变量」的配置用它。
   */
  optionSource?: 'screens' | 'resources' | 'fields' | 'nodes' | 'tables' | 'variables'
  /** 规则型列表：条目形状来自组件源码里这个类型标签（`@itemRules`）。 */
  rule?: string
  /** 列表项的标题字段名；缺省取项内第一个文本字段。 */
  itemLabelKey?: string
  /** 列表项上限；缺省 50，避免配置面板写出体量失控的图纸。 */
  maxItems?: number
  /**
   * 对象写法兼容：配置里给 `{ 键: 值 }` 时，按 `[键字段, 值字段]` 收敛成列表项。
   * 只对显式声明的属性生效，其余列表属性仍只接受数组，避免隐式猜测语义。
   */
  objectEntry?: [string, string]
}

/** 页面控件向宿主请求数据（筛选、翻页、刷新、选中分类）；宿主负责鉴权、取数与错误反馈。 */
export interface NodeDataRequest {
  nodeId: string
  /**
   * 请求种类：列表查询、分类树刷新、选中分类联动、重置条件、配置动作，
   * 筛选栏专用的 `category`（重新取分类下拉的选项，不是列表查询条件），
   * 以及运行态表单专用的 `submit`（提交用户填写值，`params.source === 'form'`）。
   */
  kind: 'query' | 'refresh' | 'select' | 'reset' | 'action' | 'category' | 'submit'
  params: Record<string, unknown>
}

/** 事件负载：命中后交给事件贡献。 */
export interface EventPayload {
  type: CanvasEventType
  value?: unknown
  nodeId?: string
  pointer?: { x: number; y: number }
}

/** 事件贡献：命中后返回宿主解释的数据；内核不定义动作语义。 */
export interface EventContribution {
  id: string
  kind: CanvasEventType
  label: string
  payloadSchema?: PropertyContribution[]
  onEvent?: (payload: EventPayload, ctx: SymbolNodeView) => unknown[] | void
}

/** 界面贡献：插件向固定插槽注入 Vue 组件。 */
export interface SlotContribution {
  leftPanel?: Component[]
  rightPanel?: Component[]
  inspector?: Component[]
  toolbar?: Component[]
}

/** 已注册代码的渲染上下文；返回清理函数释放图表等外部资源。 */
export interface SymbolRenderContext {
  group: Group
  node: SymbolNodeView
  palette: Record<string, string>
  editing: boolean
  dispatch: (payload: EventPayload) => void
}

/** 单个图元插件：图元 + 属性贡献 + 事件贡献。 */
export interface SymbolPlugin {
  id: string
  name: string
  category: string
  i18nKey?: string
  width: number
  height: number
  parts: SymbolPart[]
  ports: SymbolPort[]
  /** 静态 parts 用于缩略图与 SVG 导出；运行组件通过适配器接入。 */
  component?: Component
  /**
   * 设计态也挂载 Vue 组件，用于页面级控件的所见即所得；
   * 默认仅运行态挂载，保持既有图元行为不变。
   */
  previewComponent?: boolean
  /** 模板参数用于图库静态预览和画布运行时求值。 */
  template?: SymbolDefinition['template']
  render?: (context: SymbolRenderContext) => void | (() => void)
  properties?: PropertyContribution[]
  /** 组件以 properties 声明的标量配置作为 props，并接收宿主解析后的运行值。 */
  propsFromConfig?: boolean
  events?: EventContribution[]
  /**
   * 不进调色板，但仍能按 code 解析。
   *
   * 用于「同一图元已有资产化实现」的旧插件实现：拖拽入口只保留可编辑源码的那一份，
   * 旧 code 继续服务旧图纸、已发布快照与 3D 叠加层（它们按 code 找实现，不看调色板）。
   */
  paletteHidden?: boolean
}

/** 插件包：生命周期 + 若干图元 + 界面贡献。 */
export interface CanvasPlugin {
  id: string
  symbols: SymbolPlugin[]
  slots?: SlotContribution
  setup?: () => void
  dispose?: () => void
}
