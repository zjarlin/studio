import { ArrowDown, ArrowUp, RefreshCw, Send, Square, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { AgentProviderModel, MetadataTableContextView } from '@generated/openapi/models'
import { Button } from '@platform/ui/components/generated/shadcn/button'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Textarea } from '@platform/ui/components/generated/shadcn/textarea'
import { Disclosure } from '@/components/composed/disclosure/disclosure'
import { SelectField } from '@/components/composed/select-field/select-field'

export type AgentChatMode = 'auto' | 'configuration' | 'display-text'

export interface QueuedPrompt {
  id: string
  text: string
  modelId: string
  reasoningEffort: string
  mode: AgentChatMode
  displayTextContext?: NonNullable<MetadataTableContextView>
}

export function AgentComposer({ draft, models, modelId, reasoningEffort, mode, queued, streaming, busy, contextUsage, onDraftChange, onModelChange, onReasoningChange, onModeChange, onSubmit, onStop, onRefreshModels, onRemoveQueued, onMoveQueued, onUpdateQueued }: Readonly<{
  draft: string
  models: AgentProviderModel[]
  modelId: string
  reasoningEffort: string
  mode: AgentChatMode
  queued: QueuedPrompt[]
  streaming: boolean
  busy: boolean
  contextUsage?: { inputTokens: number; contextWindow: number; contextWindowEstimated: boolean; compactedMessages: number }
  onDraftChange: (value: string) => void
  onModelChange: (value: string) => void
  onReasoningChange: (value: string) => void
  onModeChange: (value: AgentChatMode) => void
  onSubmit: (behavior: 'queue' | 'steer') => void
  onStop: () => void
  onRefreshModels: () => void
  onRemoveQueued: (id: string) => void
  onMoveQueued: (id: string, direction: -1 | 1) => void
  onUpdateQueued: (id: string, value: string) => void
}>) {
  const [behavior, setBehavior] = useState<'queue' | 'steer'>('queue')
  const percent = Math.min(100, Math.round((contextUsage?.inputTokens ?? 0) / Math.max(contextUsage?.contextWindow ?? 128_000, 1) * 100))
  const canSend = Boolean(draft.trim() && modelId && !busy)
  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey) return
    event.preventDefault()
    onSubmit(event.metaKey || event.ctrlKey ? (behavior === 'queue' ? 'steer' : 'queue') : behavior)
  }
  return <div className="agent-composer-shell">
    {queued.length > 0 && <div className="agent-prompt-queue" aria-label="待发送消息">{queued.map((item, index) => <div className="agent-queued-prompt" key={item.id}><span>{index + 1}</span><Input aria-label={`编辑待发送消息 ${index + 1}`} disabled={busy} onChange={(event) => onUpdateQueued(item.id, event.target.value)} value={item.text} /><small>{item.modelId}</small><Button aria-label="上移" disabled={index === 0} onClick={() => onMoveQueued(item.id, -1)} size="icon" title="上移" type="button" variant="ghost"><ArrowUp /></Button><Button aria-label="下移" disabled={index === queued.length - 1} onClick={() => onMoveQueued(item.id, 1)} size="icon" title="下移" type="button" variant="ghost"><ArrowDown /></Button><Button aria-label="删除待发送消息" onClick={() => onRemoveQueued(item.id)} size="icon" title="删除" type="button" variant="ghost"><Trash2 /></Button></div>)}</div>}
    <Textarea aria-label="消息" disabled={busy} onChange={(event) => onDraftChange(event.target.value)} onKeyDown={onKeyDown} placeholder="输入消息，Enter 发送，Shift+Enter 换行" rows={3} value={draft} />
    <div className="agent-composer-toolbar"><SelectField ariaLabel="发送方式" disabled={busy} onChange={(value) => setBehavior(value as 'queue' | 'steer')} options={[{ value: 'queue', label: '排队' }, { value: 'steer', label: '引导当前任务' }]} value={behavior} /><SelectField ariaLabel="对话模式" disabled={busy} onChange={(value) => onModeChange(value as AgentChatMode)} options={[{ value: 'auto', label: '智能识别' }, { value: 'configuration', label: '配置模式' }, { value: 'display-text', label: '中文化展示文本' }]} value={mode} /><SelectField ariaLabel="选择模型" disabled={busy || !models.length} onChange={onModelChange} options={models.map((model) => ({ value: model.id, label: model.id }))} value={modelId} /><Button aria-label="刷新模型" disabled={busy} onClick={onRefreshModels} size="icon" title="刷新模型" type="button" variant="ghost"><RefreshCw /></Button><SelectField ariaLabel="推理强度" disabled={busy} onChange={onReasoningChange} options={[{ value: 'provider', label: '默认推理' }, { value: 'minimal', label: '最小' }, { value: 'low', label: '低' }, { value: 'medium', label: '中' }, { value: 'high', label: '高' }, { value: 'xhigh', label: '最高' }]} value={reasoningEffort} /><Disclosure label={<span aria-label={`上下文窗口已用 ${percent}%`}>{percent}%</span>}><div className="agent-context-details"><strong>上下文窗口</strong><span>{compactNumber(contextUsage?.inputTokens ?? 0)} / {compactNumber(contextUsage?.contextWindow ?? 128_000)}</span>{contextUsage?.contextWindowEstimated && <small>窗口大小为估算值</small>}{contextUsage?.compactedMessages ? <small>已压缩 {contextUsage.compactedMessages} 条</small> : null}</div></Disclosure>{streaming && <Button aria-label="停止生成" onClick={onStop} size="icon" title="停止生成" type="button" variant="outline"><Square /></Button>}<Button aria-label={streaming ? (behavior === 'queue' ? '排队发送' : '引导当前任务') : '发送消息'} disabled={!canSend} onClick={() => onSubmit(behavior)} size="icon" title={streaming ? (behavior === 'queue' ? '排队发送' : '引导当前任务') : '发送消息'} type="button"><Send /></Button></div>
  </div>
}

function compactNumber(value: number): string { return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1, notation: 'compact' }).format(value) }
