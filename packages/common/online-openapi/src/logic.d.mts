/** 调用逻辑的源码语言：只支持 TypeScript（去类型后执行，不做类型检查）。 */
export const LOGIC_LANGUAGE: 'ts'
/** 源码长度上限（字符）。 */
export const LOGIC_SOURCE_MAX: number
/** 单次执行时限（毫秒）。 */
export const LOGIC_TIMEOUT: number
/** 一次取值里逻辑最多发起几次接口调用。 */
export const LOGIC_MAX_CALLS: number
/** 沙箱回传结果的字节上限。 */
export const LOGIC_RESULT_MAX_BYTES: number
/** 返回值最多几层 / 几个字段。 */
export const LOGIC_RESULT_MAX_DEPTH: number
export const LOGIC_RESULT_MAX_ENTRIES: number
/** 逻辑里 log() 保留的行数。 */
export const LOGIC_LOG_MAX: number
/** postMessage 通道名。 */
export const LOGIC_CHANNEL: string

export interface ApiLogic {
  language: 'ts'
  source: string
}

export function isLogicId(value: unknown): boolean
export function isApiCode(value: unknown): boolean
/** 接口资产里的 `logic` 声明 → 归一化逻辑；没有声明返回 null，形状不对直接抛错。 */
export function parseApiLogic(value: unknown): ApiLogic | null
/** 逻辑作用域：`data` 解析后的响应体，`body` 原始文本，`vars` 本次占位符变量。 */
export function logicScope(
  data: unknown,
  text?: string,
  variables?: Record<string, unknown>
): { data: unknown; body: string; vars: Record<string, unknown> }
/** 逻辑返回值 → 变量表（对象当变量表，标量/数组当成主值 value）。 */
export function logicVariables(raw: unknown): Record<string, unknown>
/** 沙箱回传的 JSON 文本 → 变量表（含字节数、层级、字段名上限校验）。 */
export function logicResultVariables(text: unknown): Record<string, unknown>
/** 沙箱里 `api(code, variables)` 的参数归一。 */
export function logicCallArguments(
  code: unknown,
  variables?: unknown
): Record<string, unknown>
