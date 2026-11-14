/** 沙箱文档的 CSP：除内联脚本外全部关掉。 */
export const LOGIC_CSP: string
/** 沙箱文档（含 CSP meta 与握手脚本）；导出供测试直接断言，不必开浏览器。 */
export function logicDocument(channel?: string): string

export interface ApiLogicRunner {
  /** 跑一次逻辑，产出变量表与日志。 */
  run(
    source: string,
    input: { data?: unknown; body?: string; vars?: Record<string, unknown> } | null,
    options?: { signal?: AbortSignal; timeout?: number }
  ): Promise<{ variables: Record<string, unknown>; logs: string[] }>
  /** 只编译不执行：保存前拦语法错误用。 */
  prepare(source: string): Promise<void>
  /** 拆掉隐藏 iframe 与消息监听。 */
  dispose(): void
}

export interface ApiLogicRunnerOptions {
  compile: (source: string) => string | Promise<string>
  /** `api(code, variables)` 的落点；由宿主决定请求怎么发。 */
  invoke?: (code: string, variables: Record<string, unknown>) => Promise<unknown>
  document?: Document
  timeout?: number
  channel?: string
}

export function createLogicRunner(options: ApiLogicRunnerOptions): ApiLogicRunner
