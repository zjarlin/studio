import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import type { ShellPiConfig } from './pi-runtime.ts'

export type PiConfigSource = 'saved' | 'none'

export interface PiConfigView {
  readonly baseUrl: string
  readonly model: string
  readonly apiKeyConfigured: boolean
  readonly apiKeyMasked: string | null
  readonly source: PiConfigSource
}

export interface PiConfigPatch {
  readonly baseUrl?: unknown
  readonly model?: unknown
  readonly apiKey?: unknown
  readonly clearApiKey?: unknown
}

/** 页面助手的租户级配置；只从数据库读取和保存，不依赖部署环境变量。 */
export class PiConfigStore {
  constructor(private readonly db: HostDatabase) {}

  async init(): Promise<void> {
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_agent_pi_config (
      tenant TEXT NOT NULL PRIMARY KEY,
      base_url TEXT NOT NULL DEFAULT '',
      api_key TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`)
  }

  /** 仅返回当前租户数据库中的非空字段。 */
  async load(tenant: string): Promise<ShellPiConfig | undefined> {
    const rows = await this.db.query<{ base_url: string; api_key: string; model: string }>(
      'SELECT base_url,api_key,model FROM studio_agent_pi_config WHERE tenant=?',
      [tenant],
    )
    const row = rows[0]
    if (row === undefined) return undefined
    const baseUrl = row.base_url.trim()
    const apiKey = row.api_key.trim()
    const model = row.model.trim()
    if (baseUrl === '' && apiKey === '' && model === '') return undefined
    return {
      ...(baseUrl === '' ? {} : { baseUrl }),
      ...(apiKey === '' ? {} : { apiKey }),
      ...(model === '' ? {} : { model }),
    }
  }

  /** 安全视图：只读取数据库配置，永不返回明文 API Key。 */
  async view(tenant: string): Promise<PiConfigView> {
    const saved = await this.load(tenant)
    const apiKey = saved?.apiKey ?? ''
    return {
      baseUrl: saved?.baseUrl ?? '',
      model: saved?.model ?? '',
      apiKeyConfigured: apiKey !== '',
      apiKeyMasked: apiKey === '' ? null : `••••${apiKey.slice(-4)}`,
      source: saved === undefined ? 'none' : 'saved',
    }
  }

  async save(tenant: string, patch: PiConfigPatch, updatedBy: string): Promise<PiConfigView> {
    const hasBaseUrl = provided(patch, 'baseUrl')
    const hasModel = provided(patch, 'model')
    const hasApiKey = provided(patch, 'apiKey')
    const hasClearApiKey = provided(patch, 'clearApiKey')

    const nextBaseUrl = hasBaseUrl ? validateBaseUrl(patch.baseUrl) : undefined
    const nextModel = hasModel ? validateModel(patch.model) : undefined
    const nextApiKey = hasApiKey ? validateApiKey(patch.apiKey) : undefined
    const clearApiKey = hasClearApiKey ? validateClearApiKey(patch.clearApiKey) : false
    if (nextApiKey !== undefined && nextApiKey !== '' && clearApiKey) {
      throw new PiConfigError('不能同时填写新密钥和清除密钥')
    }

    const existing = await this.load(tenant)
    const baseUrl = nextBaseUrl !== undefined ? nextBaseUrl : existing?.baseUrl ?? ''
    const model = nextModel !== undefined ? nextModel : existing?.model ?? ''
    const apiKey = clearApiKey
      ? ''
      : nextApiKey !== undefined && nextApiKey !== ''
        ? nextApiKey
        : existing?.apiKey ?? ''
    await this.db.query(
      `INSERT INTO studio_agent_pi_config(tenant,base_url,api_key,model,updated_by,updated_at)
       VALUES(?,?,?,?,?,?)
       ON CONFLICT(tenant) DO UPDATE SET
         base_url=excluded.base_url,
         api_key=excluded.api_key,
         model=excluded.model,
         updated_by=excluded.updated_by,
         updated_at=excluded.updated_at`,
      [tenant, baseUrl, apiKey, model, updatedBy, String(Date.now())],
    )
    return this.view(tenant)
  }
}

export class PiConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PiConfigError'
  }
}

function provided(patch: PiConfigPatch, key: keyof PiConfigPatch): boolean {
  return Object.prototype.hasOwnProperty.call(patch, key)
    && (patch as Record<keyof PiConfigPatch, unknown>)[key] !== undefined
}

function validateBaseUrl(value: unknown): string {
  if (typeof value !== 'string') throw new PiConfigError('Base URL 必须是字符串')
  const baseUrl = value.trim().replace(/\/+$/, '')
  if (baseUrl.length > 2048) throw new PiConfigError('Base URL 不能超过 2048 个字符')
  if (baseUrl === '') return ''
  let parsed: URL
  try {
    parsed = new URL(baseUrl)
  } catch {
    throw new PiConfigError('Base URL 必须是有效的 http 或 https 地址')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new PiConfigError('Base URL 必须是有效的 http 或 https 地址')
  }
  if (parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') {
    throw new PiConfigError('Base URL 不能包含账号、查询参数或片段')
  }
  return baseUrl
}

function validateModel(value: unknown): string {
  if (typeof value !== 'string') throw new PiConfigError('模型必须是字符串')
  const model = value.trim()
  if (model.length > 255) throw new PiConfigError('模型不能超过 255 个字符')
  return model
}

function validateApiKey(value: unknown): string {
  if (typeof value !== 'string') throw new PiConfigError('API Key 必须是字符串')
  const apiKey = value.trim()
  if (apiKey.length > 8192) throw new PiConfigError('API Key 不能超过 8192 个字符')
  return apiKey
}

function validateClearApiKey(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new PiConfigError('clearApiKey 必须是布尔值')
  return value
}
