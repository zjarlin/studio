import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import type { ShellPiConfig } from './pi-runtime.ts'

export interface CodexAgentConfigOptions {
  readonly home?: string
  readonly model?: string
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly readText?: (file: string) => Promise<string>
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function bearerToken(provider: Record<string, unknown>, env: Readonly<Record<string, string | undefined>>): string {
  const direct = textOf(provider.experimental_bearer_token)
  if (direct !== '') return direct
  const envKey = textOf(provider.env_key)
  if (envKey !== '') return textOf(env[envKey])
  const headers = provider.http_headers
  if (headers && typeof headers === 'object' && !Array.isArray(headers)) {
    const authorization = textOf((headers as Record<string, unknown>).Authorization)
    const match = /^Bearer\s+(.+)$/i.exec(authorization)
    if (match) return match[1].trim()
  }
  return ''
}

/** 解析 Codex 当前模型供应商；只接受静态令牌或环境变量引用，不读取桌面登录凭据。 */
export function parseCodexAgentConfig(
  source: string,
  options: Omit<CodexAgentConfigOptions, 'home' | 'readText'> = {},
): ShellPiConfig | undefined {
  const parsed = Bun.TOML.parse(source) as Record<string, unknown>
  const providerId = textOf(parsed.model_provider)
  if (providerId === '') return undefined
  const providers = parsed.model_providers
  if (!providers || typeof providers !== 'object' || Array.isArray(providers)) return undefined
  const provider = (providers as Record<string, unknown>)[providerId]
  if (!provider || typeof provider !== 'object' || Array.isArray(provider)) return undefined

  const env = options.env ?? process.env
  const baseUrl = textOf((provider as Record<string, unknown>).base_url)
  const apiKey = bearerToken(provider as Record<string, unknown>, env)
  const model = textOf(options.model) || textOf(parsed.model)
  if (baseUrl === '' && apiKey === '' && model === '') return undefined
  return {
    ...(baseUrl === '' ? {} : { baseUrl }),
    ...(apiKey === '' ? {} : { apiKey }),
    ...(model === '' ? {} : { model }),
  }
}

/** 创建按请求读取 Codex 配置的加载器；文件缺失代表未配置，其余读取异常保留原因。 */
export function createCodexAgentConfigLoader(
  options: CodexAgentConfigOptions = {},
): () => Promise<ShellPiConfig | undefined> {
  const home = options.home?.trim() || process.env.CODEX_HOME?.trim() || path.join(homedir(), '.codex')
  const file = path.join(home, 'config.toml')
  const readText = options.readText ?? (target => readFile(target, 'utf8'))
  return async () => {
    let source: string
    try {
      source = await readText(file)
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : ''
      if (code === 'ENOENT') return undefined
      throw error
    }
    return parseCodexAgentConfig(source, options)
  }
}
