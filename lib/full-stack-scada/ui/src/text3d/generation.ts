import { service } from '@/config/axios/service'
import { validateScene, type SceneDocument } from './protocol.mjs'

export interface GenerationSettings { modelCode: string; instructions: string; structuredOutput: Record<string, unknown> }

// 兼容宿主启用响应包裹和直接返回对象两种已有 Agent 传输方式。
function body<T>(value: any): T {
  return value && typeof value.code === 'number' && 'data' in value ? value.data : value
}

export async function getGenerationSettings(): Promise<GenerationSettings> {
  const response = await service({ method: 'GET', url: '/agent/definitions/scadaText3d' })
  return body<GenerationSettings>(response)
}

export async function generateScene(prompt: string, currentScene: SceneDocument, signal: AbortSignal): Promise<SceneDocument> {
  const response = await service({
    method: 'POST', url: '/agent/structured-output', timeout: 180000, signal,
    data: { agentCode: 'scadaText3d', input: { request: prompt, currentScene } }
  })
  return validateScene(body(response))
}

export async function saveGenerationModel(settings: GenerationSettings, modelCode: string) {
  const { instructions, structuredOutput } = settings
  await service({ method: 'PUT', url: '/agent/definitions/scadaText3d', data: { instructions, structuredOutput, modelCode } })
}

export interface ProviderSettings { baseUrl: string; apiKeyConfigured: boolean; apiKeyMasked: string | null }
export interface ProviderModel { id: string }

export async function getProviderSettings(): Promise<ProviderSettings> {
  return body(await service({ method: 'GET', url: '/agent/settings' }))
}

export async function saveProviderSettings(baseUrl: string, apiKey: string): Promise<ProviderSettings> {
  return body(await service({ method: 'PUT', url: '/agent/settings', data: { baseUrl, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) } }))
}

export async function getProviderModels(): Promise<ProviderModel[]> {
  return body(await service({ method: 'GET', url: '/agent/models' }))
}
