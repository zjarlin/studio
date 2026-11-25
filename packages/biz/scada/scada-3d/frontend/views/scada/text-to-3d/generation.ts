import { canvasRequest } from '@scada-host/api/http';
import { validateScene, type SceneDocument } from './protocol.mjs';

export interface GenerationSettings { modelCode: string; instructions: string; structuredOutput: Record<string, unknown> }

// 兼容宿主启用响应包裹和直接返回对象两种已有 Agent 传输方式。
function body<T>(value: any): T {
    return value && typeof value.code === 'number' && 'data' in value ? value.data : value
}

// 工业工艺 DSL 与基础几何共用同一套智能体传输，只切换 agentCode 与校验函数。
export interface GenerationOptions<T> {
    agentCode?: string
    validate?: (value: unknown) => T
}

const BASE_AGENT = 'scadaText3d'
const BASE_OPTIONS: GenerationOptions<SceneDocument> = { agentCode: BASE_AGENT, validate: validateScene }

export async function getGenerationSettings(agentCode = BASE_AGENT): Promise<GenerationSettings> {
    return body<GenerationSettings>(
        await canvasRequest().get({ url: `/agent/definitions/${agentCode}` })
    )
}

export async function generateScene(prompt: string, currentScene: unknown, signal: AbortSignal, options: GenerationOptions<unknown> = {}): Promise<unknown> {
    const agentCode = options.agentCode ?? BASE_AGENT
    const validate = options.validate ?? BASE_OPTIONS.validate!
    const response = await canvasRequest().post({
        url: '/agent/structured-output', timeout: 180000, signal,
        data: { agentCode, input: { request: prompt, currentScene } }
    })
    return validate(body(response))
}

export async function saveGenerationModel(settings: GenerationSettings, modelCode: string, agentCode = BASE_AGENT) {
    const { instructions, structuredOutput } = settings
    await canvasRequest().put({ url: `/agent/definitions/${agentCode}`, data: { instructions, structuredOutput, modelCode } })
}

export interface ProviderSettings { baseUrl: string; apiKeyConfigured: boolean; apiKeyMasked: string | null }
export interface ProviderModel { id: string }

export async function getProviderSettings(): Promise<ProviderSettings> {
    return body(await canvasRequest().get({ url: '/agent/settings' }))
}

export async function saveProviderSettings(baseUrl: string, apiKey: string): Promise<ProviderSettings> {
    return body(await canvasRequest().put({ url: '/agent/settings', data: { baseUrl, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) } }))
}

export async function getProviderModels(): Promise<ProviderModel[]> {
    return body(await canvasRequest().get({ url: '/agent/models' }))
}
