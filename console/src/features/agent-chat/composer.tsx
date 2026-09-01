import { ArrowDown, ArrowUp, RefreshCw, Send, Square, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { AgentProviderModel } from '@generated/openapi/models'

export interface QueuedPrompt {
  id: string
  text: string
  modelId: string
  reasoningEffort: string
  mode: 'auto' | 'configuration'
}

export function AgentComposer({ draft, models, modelId, reasoningEffort, mode, queued, streaming, busy, contextUsage, onDraftChange, onModelChange, onReasoningChange, onModeChange, onSubmit, onStop, onRefreshModels, onRemoveQueued, onMoveQueued, onUpdateQueued }: Readonly<{
  draft: string
  models: AgentProviderModel[]
  modelId: string
  reasoningEffort: string
  mode: 'auto' | 'configuration'
  queued: QueuedPrompt[]
  streaming: boolean
  busy: boolean
  contextUsage?: { inputTokens: number; contextWindow: number; contextWindowEstimated: boolean; compactedMessages: number }
  onDraftChange: (value: string) => void
  onModelChange: (value: string) => void
  onReasoningChange: (value: string) => void
  onModeChange: (value: 'auto' | 'configuration') => void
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
    {queued.length > 0 && <div className="agent-prompt-queue" aria-label="待发送消息">{queued.map((item, index) => <div className="agent-queued-prompt" key={item.id}><span>{index + 1}</span><input aria-label={`编辑待发送消息 ${index + 1}`} disabled={busy} onChange={(event) => onUpdateQueued(item.id, event.target.value)} value={item.text} /><small>{item.modelId}</small><button aria-label="上移" disabled={index === 0} onClick={() => onMoveQueued(item.id, -1)} title="上移" type="button"><ArrowUp /></button><button aria-label="下移" disabled={index === queued.length - 1} onClick={() => onMoveQueued(item.id, 1)} title="下移" type="button"><ArrowDown /></button><button aria-label="删除待发送消息" onClick={() => onRemoveQueued(item.id)} title="删除" type="button"><Trash2 /></button></div>)}</div>}
    <textarea aria-label="消息" disabled={busy} onChange={(event) => onDraftChange(event.target.value)} onKeyDown={onKeyDown} placeholder="输入消息，Enter 发送，Shift+Enter 换行" rows={3} value={draft} />
    <div className="agent-composer-toolbar"><select aria-label="发送方式" disabled={busy} onChange={(event) => setBehavior(event.target.value as 'queue' | 'steer')} value={behavior}><option value="queue">排队</option><option value="steer">引导当前任务</option></select><select aria-label="对话模式" disabled={busy} onChange={(event) => onModeChange(event.target.value as 'auto' | 'configuration')} value={mode}><option value="auto">智能识别</option><option value="configuration">配置模式</option></select><select aria-label="选择模型" disabled={busy || !models.length} onChange={(event) => onModelChange(event.target.value)} value={modelId}>{models.map((model) => <option key={model.id} value={model.id}>{model.id}</option>)}</select><button aria-label="刷新模型" disabled={busy} onClick={onRefreshModels} title="刷新模型" type="button"><RefreshCw /></button><select aria-label="推理强度" disabled={busy} onChange={(event) => onReasoningChange(event.target.value)} value={reasoningEffort}><option value="provider">默认推理</option><option value="minimal">最小</option><option value="low">低</option><option value="medium">中</option><option value="high">高</option><option value="xhigh">最高</option></select><details className="agent-context-usage"><summary aria-label={`上下文窗口已用 ${percent}%`}>{percent}%</summary><div><strong>上下文窗口</strong><span>{compactNumber(contextUsage?.inputTokens ?? 0)} / {compactNumber(contextUsage?.contextWindow ?? 128_000)}</span>{contextUsage?.contextWindowEstimated && <small>窗口大小为估算值</small>}{contextUsage?.compactedMessages ? <small>已压缩 {contextUsage.compactedMessages} 条</small> : null}</div></details>{streaming && <button aria-label="停止生成" className="icon-button" onClick={onStop} title="停止生成" type="button"><Square /></button>}<button aria-label={streaming ? (behavior === 'queue' ? '排队发送' : '引导当前任务') : '发送消息'} className="icon-button primary" disabled={!canSend} onClick={() => onSubmit(behavior)} title={streaming ? (behavior === 'queue' ? '排队发送' : '引导当前任务') : '发送消息'} type="button"><Send /></button></div>
  </div>
}

function compactNumber(value: number): string { return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1, notation: 'compact' }).format(value) }
