import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { getCreateAgentResponseUrl, createAgentContextSnapshot, listAgentModels } from '@generated/openapi/client'
import type { AgentProviderModel, JsonElement } from '@generated/openapi/models'

import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Button } from '@platform/ui/components/generated/shadcn/button'
import { applicationRequestOptions } from '@/lib/application-client'
import { requireApiData } from '@/lib/http'
import { openServerSentEvents } from '@/lib/streaming'
import { Textarea } from '@platform/ui/components/generated/shadcn/textarea'

import { applyMetadataDisplayTextPatches, createMetadataDisplayTextContext, type MetadataDisplayTextPatchResult } from './metadata-display-text'

type AssistantEvent = { type?: string; delta?: string; data_type?: string; data?: unknown }
type AssistantResult = Record<string, unknown> | MetadataDisplayTextPatchResult
const DISPLAY_TEXT_PROMPT = '检查当前全部允许翻译的展示文本，将仍为英文或未完成中文化的名称、注释和说明翻译为简洁准确的中文，并仅在语义明确时补全空说明。保留通用技术缩写，已经准确的中文不要改写，不能可靠处理时写入 questions。只允许返回展示文本的局部 Patch，不得修改 ID、编码、字段、类型、顺序或任何结构。'

export function MetadataAssistantPanel({ scope, draft, relatedModels, onApply }: Readonly<{
  scope: 'model' | 'dto'
  draft: JsonElement
  relatedModels?: Array<{ modelCode: string; name: string; modelType?: string | null }>
  onApply: (value: Record<string, unknown>) => void
}>) {
  const models = useQuery({
    queryKey: ['agent-models', 'metadata-assistant'],
    queryFn: async () => requireApiData(await listAgentModels(await applicationRequestOptions()), 'Agent 模型响应缺少 data'),
  })
  const [model, setModel] = useState('')
  const [prompt, setPrompt] = useState('')
  const [result, setResult] = useState<AssistantResult>()
  const [error, setError] = useState<string>()
  const [streaming, setStreaming] = useState(false)
  const [displayTextMode, setDisplayTextMode] = useState(false)
  const controller = useRef<AbortController | undefined>(undefined)
  const availableModels = models.data ?? []
  const selectedModel = model || availableModels[0]?.id || ''

  async function send(): Promise<void> {
    const text = prompt.trim()
    if (!text || !selectedModel || streaming) return
    const active = new AbortController()
    controller.current = active
    setStreaming(true)
    setError(undefined)
    setResult(undefined)
    let output = ''
    let structured: AssistantResult | undefined
    try {
      const options = await applicationRequestOptions()
      const snapshotState = displayTextMode
        ? { ...createMetadataDisplayTextContext(scope, draft), scope }
        : { scope, availableModels: relatedModels ?? [] }
      const snapshot = await createAgentContextSnapshot({ scene: displayTextMode ? `metadata.${scope}.display-text` : `metadata.${scope}`, ...(displayTextMode ? { state: { scope: 'table', operation: { type: 'translate', targetLanguage: '中文' }, table: snapshotState } } : { draft, state: snapshotState }) }, options)
      const snapshotId = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) && typeof snapshot.id === 'string' ? snapshot.id : undefined
      await openServerSentEvents<AssistantEvent>(getCreateAgentResponseUrl(), {
        ...options,
        body: JSON.stringify({ model: selectedModel, input: text, stream: true, store: true, metadata: snapshotId ? { agent_context_snapshot_id: snapshotId } : undefined }),
        method: 'POST',
        signal: active.signal,
      }, {
        onEvent: (event) => {
          if (event.data.type === 'error') throw new Error(typeof event.data.data === 'string' ? event.data.data : '智能体执行失败')
          if (event.data.type === 'response.output_text.delta') output += event.data.delta ?? ''
          if ((event.data.data_type === 'data-metadata' || event.data.data_type === 'data-metadata-patch') && isRecord(event.data.data)) structured = event.data.data as AssistantResult
        },
      })
      if (!structured && output.trim()) {
        const parsed: unknown = JSON.parse(output)
        if (isRecord(parsed)) structured = parsed as AssistantResult
      }
      if (!structured) throw new Error('智能体未返回结构化元数据')
      setResult(structured)
      setPrompt('')
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) setError(cause instanceof Error ? cause.message : '智能体执行失败')
    } finally {
      controller.current = undefined
      setStreaming(false)
    }
  }

  const label = scope === 'model' ? '模型' : 'DTO'
  function applyResult(): void {
    if (!result) return
    if (isPatchResult(result)) {
      const application = applyMetadataDisplayTextPatches(scope, draft, result)
      if (application.conflicts.length) {
        setError(`当前${label}已变化，${application.conflicts.length} 项 Patch 未应用`)
        return
      }
      onApply(application.draft)
      setError(application.applied ? `已中文化 ${application.applied} 项展示文本` : '当前没有需要中文化的展示文本')
      return
    }
    onApply(result)
  }
  return (
    <section className="metadata-assistant-panel" aria-label={`${label}助手`}>
      <header className="resource-section-heading"><div><strong>{label}助手</strong><span>{displayTextMode ? '仅调整展示文本' : '生成结构化草稿'}</span></div><div className="inline-actions">{displayTextMode && <Button className="text-action" disabled={streaming} onClick={() => { setDisplayTextMode(false); setPrompt(''); setResult(undefined); setError(undefined) }} size="sm" type="button" variant="link">普通助手</Button>}<Button className="text-action" disabled={streaming} onClick={() => { setDisplayTextMode(true); setPrompt(DISPLAY_TEXT_PROMPT); setResult(undefined); setError(undefined) }} size="sm" type="button" variant="link">中文化未翻译项</Button>{streaming ? <CatalogIconAction elementKey="studio.library.assistant.stop" onClick={() => controller.current?.abort()} variant="destructive" /> : <CatalogIconAction disabled={!selectedModel || !prompt.trim()} elementKey="studio.library.assistant.send" onClick={() => void send()} />}</div></header>
      <div className="metadata-assistant-controls"><SelectField ariaLabel="助手模型" disabled={streaming || models.isPending} onChange={setModel} options={availableModels.map((item: AgentProviderModel) => ({ value: item.id, label: item.id }))} value={selectedModel} /></div>
      <Textarea aria-label={`${label}助手提示`} disabled={streaming} onChange={(event) => setPrompt(event.target.value)} placeholder={`描述需要调整的${label}字段、类型或查询`} value={prompt} />
      {models.error && <p className="form-error">{models.error.message}</p>}
      {error && <p className="form-error">{error}</p>}
      {result && <div className="assistance-result"><div className="resource-section-heading"><strong>{isPatchResult(result) ? '展示文本 Patch' : '生成结果'}</strong><Button className="text-action" onClick={applyResult} size="sm" type="button" variant="link">{isPatchResult(result) ? '应用翻译' : '应用结果'}</Button></div><pre>{JSON.stringify(result, null, 2)}</pre></div>}
    </section>
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isPatchResult(value: AssistantResult): value is MetadataDisplayTextPatchResult {
  return typeof value.tableId === 'string' && typeof value.revision === 'string' && Array.isArray(value.patches)
}
