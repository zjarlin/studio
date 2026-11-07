// 业务项目上下文由宿主注入：模块只读，不维护第二份项目选择状态。
export interface CanvasProjectContext {
  id: string
  projects?: ReadonlyArray<{ id: string; name: string }>
  ready?: boolean
  loading?: boolean
  error?: string
}

const fallback: CanvasProjectContext = { id: '' }
let injected: CanvasProjectContext | undefined

export function configureCanvasProjectContext(context: CanvasProjectContext | undefined) {
  injected = context
}

/** 每次读取都取当前注入对象，避免模块先于宿主初始化时捕获到空壳。 */
export function canvasProjectContext(): CanvasProjectContext {
  return injected ?? fallback
}
