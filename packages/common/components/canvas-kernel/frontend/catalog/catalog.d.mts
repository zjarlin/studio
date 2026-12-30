import type { SymbolSourcePackage } from '../template/source-package.mjs'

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
/**
 * 端口 = 连线锚点 + 可选的工艺语义。
 *
 * `medium` / `direction` 是图元自己知道的工艺事实：声明后 3D 转换直接采用，
 * 不再按设备类型猜介质。`mechanical` 表示机械连接（如电机出轴），不生成工艺端口。
 * 三者都不写 = 未声明，仅自定义图元会这样，转换时兜底并在报告里汇总说明。
 */
export interface SymbolPort {
  id: string
  x: number
  y: number
  medium?: string
  direction?: 'in' | 'out' | 'both'
  mechanical?: boolean
}
export interface SymbolTemplateParameter {
  name: string
  type: 'number' | 'string' | 'boolean'
  value: number | string | boolean
}

/** 图元模板：源码 + 参数默认值。画布按节点 config 覆盖参数后重新求值。 */
export interface SymbolTemplate {
  source: string
  parameters: SymbolTemplateParameter[]
}

export interface SymbolHtml {
  source: string
  /** 原始 Vue SFC；source 保存可在沙箱运行的编译结果。 */
  vueSource?: string
  /** 完整多文件源码包；运行仍使用受沙箱约束的 source 编译产物。 */
  sourcePackage?: SymbolSourcePackage
  parameters: SymbolTemplateParameter[]
  /** 取值脚本：一行一个 `name = 表达式`，结果并入 HTML 渲染作用域。 */
  script?: string
}

/** 标准 SVG 图元：只保留源码，绘制仍用解析出的 parts。 */
export interface SymbolSvg {
  source: string
}

/**
 * 图表图元：图表类型 + 展示参数 + 示例数据。
 * 运行时若有接口/点位数据，按同一份声明重新生成 parts；没有就用示例数据画空态。
 */
export interface SymbolChart {
  kind: 'LINE' | 'BAR' | 'PIE' | 'GAUGE' | 'RADAR'
  label?: string
  unit?: string
  decimals?: number
  min?: number
  max?: number
  data?: unknown[]
  series?: { label?: string; points?: { x: number; y: number }[] }[]
}

/** 与 3D DSL 的 `EQUIPMENT_TYPES` 同一份名单（内核不 import 业务包，靠测试对表）。 */
export type SymbolEquipmentType =
  | 'basin'
  | 'circular-basin'
  | 'tank'
  | 'pump'
  | 'blower'
  | 'mixer'
  | 'scraper'
  | 'motor'
  | 'valve'
  | 'filter'
  | 'heat-exchanger'
  | 'cooling-tower'

export interface SymbolDefinition {
  code: string
  name?: string
  category: string
  width: number
  height: number
  parts: SymbolPart[]
  ports: SymbolPort[]
  signals: string[]
  /** 资产 API 提供的来源版本；快照始终携带完整定义。 */
  assetVersion?: { id: string; revision: number }
  /** 不依赖业务场景类型的有界 JSON 组合；消费方负责业务字段适配。 */
  composition?: SymbolComposition
  /**
   * 默认编译成的 3D 设备族；仪表与管段没有对应族，因此不写。
   * 名单与 3D DSL 的 `EQUIPMENT_TYPES` 逐字对齐，测试会校验两边不漂移。
   */
  equipmentType?: SymbolEquipmentType
  /** SVG 模板：求值成 parts，与 html 二选一。 */
  template?: SymbolTemplate
  /** HTML 图元：排版后截快照绘制，与 template 二选一。 */
  html?: SymbolHtml
  /** 标准 SVG 来源（AI 生成入口），与 template / html / chart 四选一。 */
  svg?: SymbolSvg
  /** 图表图元：类型 + 示例数据；运行时按接口数据重新生成 parts。 */
  chart?: SymbolChart
  /**
   * 组件图元：只保存宿主注册的组件键。组件源码属于应用，不属于资产，
   * 因此资产里不放可执行代码；没有该组件的宿主按 parts 绘制。
   */
  component?: { key: string }
  /** 调色板不列出该图元（旧插件实现）；按 code 解析与引用回退仍然有效。 */
  paletteHidden?: boolean
  /** 面板属性声明（模板/HTML 参数的中文名等元数据），按 `key` 对应参数 `name`。 */
  properties?: SymbolPropertyDeclaration[]
}
export interface SymbolPropertyDeclaration {
  key: string
  label?: string
  kind?: 'text' | 'number' | 'select' | 'color' | 'boolean' | 'binding' | 'list' | 'id' | 'json'
  default?: unknown
}
export interface SymbolComposition {
  version: 1
  /** 公开端口指向本层子节点的端口，锚点与语义由子端口派生。 */
  portMappings?: CompositionPortMapping[]
  scene: {
    version: 1
    width: number
    height: number
    nodes: Record<string, unknown>[]
    shapes: Record<string, unknown>[]
    connections: Record<string, unknown>[]
  }
  definitions: SymbolDefinition[]
}
export interface CompositionPortMapping {
  id: string
  node: string
  port: string
}
export type SymbolState = 'idle' | 'running' | 'alarm' | 'offline'
export const SYMBOL_CATEGORIES: string[]
export const SYMBOL_STATES: SymbolState[]
export function symbolPalette(state?: SymbolState, theme?: import("../theme/canvas-theme.d.mts").CanvasTheme): Record<string, string>
/**
 * 按 code 在调用方传入的 catalog 里查图元。
 *
 * 图元定义存数据库（iot_scada_asset, kind='SYMBOL'），内核不再内置任何几何，
 * 所以 catalog 必填：漏传即抛错，不静默回落到代码里的图元表。
 */
export function findSymbol(code: string, catalog: SymbolDefinition[]): SymbolDefinition
export function validateSymbolDefinition(value: unknown): SymbolDefinition
