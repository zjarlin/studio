export interface ScadaResource {
  id: string
  code: string
  name: string
  kind: 'SCREEN' | 'VARIABLE' | 'FUNCTION' | 'DASHBOARD' | 'FLOW' | 'SCRIPT' | 'SYMBOL' | 'CONTROL_LOGIC' | 'API'
  revision: string
  content: Record<string, unknown>
}
/** 宿主预取的接口读数：键是变量代码，值与设备采样同形。 */
export interface ApiVariableSample {
  value?: unknown
  quality?: string
  sampledAt?: number
  message?: string
}
export interface VariableReading {
  id: string
  code: string
  name: string
  value: number | string | boolean | null
  quality: string
  sampledAt: number
  message?: string
  // 工程属性（量程）不在运行期读数里，由宿主用 mergeEngineering 从资产内容补上。
  rangeMin?: number
  rangeMax?: number
  // 告警状态由宿主按位号告警限判定：NORMAL 或 HI/HIHI/LO/LOLO；解释器本身不判定告警。
  alarm?: string
  alarmLimit?: number | null
  alarmLevel?: string | null
}
export function validateApiContent(content: Record<string, unknown>): boolean
export function validateResource(resource: ScadaResource, assets?: ScadaResource[]): boolean
export function evaluateAssets(assets: ScadaResource[], observations?: Record<string, unknown[]>, now?: number, targets?: string[], apiValues?: Record<string, ApiVariableSample>): VariableReading[]
export function functionDefinitions(assets: ScadaResource[]): Record<string, {
  params: { name: string; type: string }[]
  body: string
  returns: string
}>

export interface ResourcePreview {
  value: number | string | boolean | null
  quality: string
  sampledAt: number
  message?: string
  inputs: VariableReading[]
}
export function previewResource(resource: ScadaResource, args: (number | string | boolean)[], assets: ScadaResource[], observations?: Record<string, unknown[]>, now?: number, apiValues?: Record<string, ApiVariableSample>): ResourcePreview

export interface AssetReferenceAnalysis {
  references: { sourceId: string; targetId: string }[]
  issues: { assetId: string; message: string }[]
}
export function analyzeAssetReferences(assets: ScadaResource[]): AssetReferenceAnalysis
export function traceAssetReferences(analysis: AssetReferenceAnalysis, assetId: string): {
  dependencies: string[]
  dependents: string[]
  indirectDependents: string[]
}

export interface AssetGraphAnalysis {
  cycles: string[][]
  missing: { code: string; name: string; message: string }[]
}
export function analyzeAssetGraph(assets: ScadaResource[]): AssetGraphAnalysis

/** 脚本引用分析：返回非局部的位号与函数引用；语法错误原样抛出。 */
export function scriptReferences(asset: ScadaResource): { variables: string[]; functions: string[] }

/** 只返回当前控制图的传递变量依赖，宿主按设备归属读取采样。 */
export function controlInputs(resource: ScadaResource, assets: ScadaResource[], mode: 'fbd' | 'sfc'): ScadaResource[]
export function previewControl(resource: ScadaResource, assets: ScadaResource[], observations: Record<string, unknown[]>, now: number, mode: 'fbd' | 'sfc', state?: Record<string, unknown> | null, singleStep?: boolean, apiValues?: Record<string, ApiVariableSample>): {
  value: Record<string, unknown> | null
  quality: string
  sampledAt: number | null
  message?: string
  inputs: VariableReading[]
}
