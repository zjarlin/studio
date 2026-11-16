// 宿主能力声明：不同宿主提供的后端能力不一样，页面只显示当前宿主真的能用的入口。
//
// - iot-platform（JVM + 资产库）默认全开；
// - 只有画面存储的宿主（例如 Rust/Tauri 的 DICS）用 `configureCanvasWorkspace`
//   把工具、工程包、回收站与图元库收敛到实际实现过的范围，
//   避免页面出现点了必失败的按钮，也避免宿主再写第二份页面。
import type { Component } from 'vue'
import type { WorkspaceTool } from './contracts'

/**
 * 表单图元提交的载荷：画布只回答「谁提交了什么」，
 * 写到哪个业务接口由宿主决定，内核不猜后端契约。
 */
export interface FormSubmitPayload {
  /** 提交时所在的画面实例 id；宿主用它区分多开画面。 */
  viewId: string
  /** 提交的表单图元 id（与 `visibleWhen` 里的 `<图元 id>#<字段名>` 同源）。 */
  nodeId: string
  /** 表单当前值表，已由运行态 formStore 合并过。 */
  values: Record<string, unknown>
  /** 图元原始请求参数，宿主自定义上下文（例如提交按钮来源）时使用。 */
  params: Record<string, unknown>
}

export type FormSubmitHandler = (payload: FormSubmitPayload) => void | Promise<void>

export interface CanvasWorkspaceCapabilities {
  /** 工作台可见工具；第一个作为默认工具。 */
  tools?: WorkspaceTool[]
  /** 工程包导入 / 导出。 */
  bundles?: boolean
  /** 画面回收站。 */
  archivedViews?: boolean
  /** 画面模板。 */
  templates?: boolean
  /** 运行态入口（生成运行链接）。 */
  runtimeEntry?: boolean
  /** 图元库（在线编写图元模板）。 */
  symbolLibrary?: boolean
  /** 接口库（在线编写接口与调用逻辑）。 */
  apiLibrary?: boolean
  /** 画面资产变更历史。 */
  assetHistory?: boolean
  /** 按「设备 + 点位」绑定（没有设备模型的宿主关掉）。 */
  deviceBindings?: boolean
  /**
   * 分类维护面板（筛选栏齿轮点开的内容）。
   *
   * 它是宿主提供的组件而不是画布自带的实现：分类维护要写业务接口，
   * 属于宿主能力；画布只负责把「打开哪一类」这个意图传出去。
   * 宿主不注入时齿轮照常显示，但点了没有任何反应——比分两套 UI 好。
   */
  categoryManager?: Component
  /**
   * 表单图元提交。
   *
   * 表单值只活在运行态（发布快照里没有用户输入），所以「提交去哪」只能由宿主决定。
   * 不注入时运行态会明确提示「未配置提交接口」并保留已填的值，不静默吞掉提交流程。
   */
  formSubmit?: FormSubmitHandler
}

/** 布尔与工具类能力的默认值；`categoryManager` 是可选注入，没有默认实现。 */
const defaults: Required<
  Omit<CanvasWorkspaceCapabilities, 'categoryManager' | 'formSubmit'>
> = {
  tools: ['drawing', 'workshop', 'variables', 'functions', 'devices', 'flows', 'run-link'],
  bundles: true,
  archivedViews: true,
  templates: true,
  runtimeEntry: true,
  symbolLibrary: true,
  apiLibrary: true,
  assetHistory: true,
  deviceBindings: true
}

let configured: CanvasWorkspaceCapabilities = {}

/** 宿主启动时调用；未声明的能力保持默认（全开）。 */
export function configureCanvasWorkspace(capabilities: CanvasWorkspaceCapabilities): void {
  configured = { ...capabilities }
}

export function canvasWorkspaceCapabilities(): Required<
  Omit<CanvasWorkspaceCapabilities, 'categoryManager' | 'formSubmit'>
> &
  Pick<CanvasWorkspaceCapabilities, 'categoryManager' | 'formSubmit'> {
  // 宿主仍可能声明旧工具名（symbols / apis）：统一映射到工作台入口，
  // 顶部两个页签由 workshopTab 区分，不靠工具名。
  const legacy: Record<string, WorkspaceTool> = { symbols: 'workshop', apis: 'workshop' }
  const requested =
    Array.isArray(configured.tools) && configured.tools.length
      ? configured.tools
      : defaults.tools
  const tools = [...new Set(requested.map((tool) => legacy[tool] ?? tool))]
  // 能编辑画面的宿主同时提供画面矩阵，沿用同一套存储能力。
  if (tools.includes('drawing') && !tools.includes('views')) {
    tools.push('views')
  }
  return { ...defaults, ...configured, tools }
}
