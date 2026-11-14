/** 根取值路径：整个响应体就是读数（裸标量或裸数组）。 */
export const API_ROOT_PATH: string
export function parseValuePath(path: unknown): (string | number)[] | null
export function readValuePath(value: unknown, path: string): unknown
export function chartValueFrom(value: unknown): unknown
/** 接口返回体 → 取值脚本作用域（data 为解析后的 JSON，body 为原始文本）。 */
export function apiScriptScope(data: unknown, text?: string): { data: unknown; body: string }
/** 跑一次接口取值脚本，返回扁平变量表；脚本为空时返回空对象。 */
export function runApiScript(
  run: (source: string, sandbox?: unknown, options?: unknown) => { variables?: Record<string, unknown> } | undefined,
  script: unknown,
  data: unknown,
  text?: string,
  options?: { maxSteps?: number }
): Record<string, unknown>
/** 脚本产出的展示值：优先 value，其次 text，再次第一个标量。 */
export function apiScriptValue(variables: Record<string, unknown> | undefined): unknown
/** 单条接口取值配置 → 读数主值；与网络无关，脚本优先、路径兜底。 */
export function evaluateApiBinding(
  binding: { code: string; path?: string; script?: string } | undefined,
  data: unknown,
  text: string,
  run: (source: string, sandbox?: unknown, options?: unknown) => { variables?: Record<string, unknown> } | undefined,
  options?: { maxSteps?: number }
): { value: unknown; variables?: Record<string, unknown> }

/** 调用逻辑产出的变量表 → 节点取值的数据源（`path` / `script` 的 `data`）。 */
export function logicBindingData(variables: Record<string, unknown> | undefined): Record<string, unknown>

/** 响应体摊平成可绑定字段路径；根为标量时 path 是 `$`（整个响应体）。 */
export function flattenPaths(
  value: unknown,
  options?: { maxEntries?: number; maxDepth?: number }
): { path: string; type: string; preview: string }[]
