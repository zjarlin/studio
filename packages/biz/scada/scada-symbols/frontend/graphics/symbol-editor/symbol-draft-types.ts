import type { SymbolSourcePackage } from '../symbol-source-package/index.mjs'

// 图元草稿的共享类型：模板/HTML 两个编辑模式与宿主对话框共用一份，避免同名接口各写一份后互不兼容。
export interface SymbolDraftPart {
  id: string
  d?: string
  fill?: string
  stroke?: string
  strokeWidth?: number
  text?: string
  x?: number
  y?: number
  fontSize?: number
  image?: string
  width?: number
  height?: number
}

/** 图元的四种编辑方式；草稿里并存，界面按当前模式只渲染一个编辑器。模板归入 `html`（源码页）。 */
export type SymbolDraftMode = 'static' | 'html' | 'chart' | 'component'

export interface SymbolTemplateParameter {
  name: string
  type: 'number' | 'string' | 'boolean'
  value: number | string | boolean
}

export interface SymbolDraft {
  code: string
  name: string
  category: string
  width: number
  height: number
  parts: SymbolDraftPart[]
  ports: { id: string; x: number; y: number }[]
  signals: string[]
  /** 模板源码；空串表示该图元不是模板生成的。 */
  template: string
  /** HTML 图元源码；与 template 二选一，空串表示不是 HTML 图元。 */
  html: string
  /** 原始 Vue SFC；运行时使用已编译的 html。 */
  vueSource?: string
  /** 多文件源码包；与编译产物 html 分开保存。 */
  sourcePackage?: SymbolSourcePackage
  /** HTML 图元的取值脚本；一行一个 `name = 表达式`，结果并入 HTML 渲染作用域。 */
  script: string
  /** 标准 SVG 源码（AI 生成入口）；只用于再次编辑，绘制仍走 parts。 */
  svg: string
  /** 图表声明；非图表图元为 undefined。运行时按接口数据重新生成 parts。 */
  chart?: Record<string, unknown>
  /**
   * 组件图元的组件键：指向宿主在构建期注册的 Vue 组件。
   * 资产里只存键、不存源码，组件缺失时自动回退 parts。
   */
  component?: string
  parameters: SymbolTemplateParameter[]
}
