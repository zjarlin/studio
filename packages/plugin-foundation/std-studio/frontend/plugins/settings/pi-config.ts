export type PiConfigSource = 'saved' | 'none'

export interface PiConfigView {
  readonly baseUrl: string
  readonly model: string
  readonly apiKeyConfigured: boolean
  readonly source: PiConfigSource
}

export interface PiConfigPatch {
  readonly baseUrl?: unknown
  readonly model?: unknown
  readonly apiKey?: unknown
  readonly clearApiKey?: unknown
}

export interface PiConfigForm {
  baseUrl: string
  model: string
  apiKey: string
  clearApiKey: boolean
}

export const EMPTY_PI_CONFIG_VIEW: PiConfigView = Object.freeze({
  baseUrl: '',
  model: '',
  apiKeyConfigured: false,
  source: 'none',
})

const sources: readonly PiConfigSource[] = ['saved', 'none']

/** 只有管理员和未登录的匿名超管可以修改页面助手配置。 */
export const canEditPiConfig = (
  principal: { readonly role?: string; readonly anonymous?: boolean } | null | undefined,
): boolean => principal?.role === 'admin' || principal?.anonymous === true

/**
 * 只挑选展示所需字段：服务端若误返回 apiKey 或未知字段，也会在这里被丢弃，
 * 保证密钥与扩展字段不会进入表单或浏览器状态。
 */
export const normalizePiConfigView = (raw: unknown): PiConfigView => {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...EMPTY_PI_CONFIG_VIEW }
  }
  const record = raw as Record<string, unknown>
  const source = typeof record.source === 'string' && (sources as readonly string[]).includes(record.source)
    ? record.source as PiConfigSource
    : 'none'
  return {
    baseUrl: typeof record.baseUrl === 'string' ? record.baseUrl.trim() : '',
    model: typeof record.model === 'string' ? record.model.trim() : '',
    apiKeyConfigured: record.apiKeyConfigured === true,
    source,
  }
}

export const buildPiConfigPatch = (form: PiConfigForm, view: PiConfigView): PiConfigPatch => {
  const baseUrl = form.baseUrl.trim()
  const model = form.model.trim()
  const apiKey = form.apiKey.trim()
  const clearApiKey = form.clearApiKey === true
  if (apiKey !== '' && clearApiKey) {
    throw new Error('不能同时填写新密钥和清除密钥')
  }

  const patch: { baseUrl?: string; model?: string; apiKey?: string; clearApiKey?: boolean } = {}
  const currentBaseUrl = view.baseUrl.trim()
  if (baseUrl !== currentBaseUrl || (baseUrl !== '' && view.source === 'none')) {
    if (!(baseUrl === '' && view.source === 'none')) patch.baseUrl = baseUrl
  }
  const currentModel = view.model.trim()
  if (model !== currentModel || (model !== '' && view.source === 'none')) {
    if (!(model === '' && view.source === 'none')) patch.model = model
  }
  if (apiKey !== '') patch.apiKey = apiKey
  if (clearApiKey) patch.clearApiKey = true
  return patch
}
