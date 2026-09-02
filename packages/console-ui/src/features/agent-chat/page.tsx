import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  createAgentContextSnapshot,
  createAgentConversation,
  getCreateAgentResponseUrl,
  listAgentConversations,
  listAgentModels,
} from '@generated/openapi/client'
import type { AgentConversationView, AgentMessageView, AgentProviderModel } from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { ConfirmDialog } from '@/components/composed/confirm-dialog/confirm-dialog'
import { PageHeader } from '@/components/composed/page-header/page-header'
import { QueryState } from '@/components/composed/query-state/query-state'
import type { ConsolePageProps } from '@/spi'
import { applicationRequestOptions } from '@/lib/application-client'
import { requireApiData } from '@/lib/http'
import { openServerSentEvents } from '@/lib/streaming'
import { Button } from '@platform/ui/components/generated/shadcn/button'
import { Alert, AlertDescription, AlertTitle } from '@platform/ui/components/generated/shadcn/alert'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@platform/ui/components/generated/shadcn/dialog'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Field, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { SelectField } from '@/components/composed/select-field/select-field'

import { AgentComposer, type AgentChatMode, type QueuedPrompt } from './composer'
import { changeAgentConversationModel, fetchAgentMessages, removeAgentConversation } from './commands'
import { displayTextSnapshotCommand, type DisplayTextContext } from './display-text'
import { useDisplayTextMode } from './display-text-mode'
import { MessageParts } from './message-parts'
import { messageText, projectAgentEvent, type AgentStreamEvent, type ContextUsage } from './stream-state'

export default function AgentChatPage({ route }: ConsolePageProps) {
  const queryClient = useQueryClient()
  const conversations = useQuery({
    queryKey: ['agent-conversations'],
    queryFn: async () => requireApiData(await listAgentConversations(await applicationRequestOptions()), 'Agent 会话响应缺少 data'),
  })
  const models = useQuery({
    queryKey: ['agent-models'],
    queryFn: async () => requireApiData(await listAgentModels(await applicationRequestOptions()), 'Agent 模型响应缺少 data'),
  })
  const [selectedId, setSelectedId] = useState<string>()
  const [creating, setCreating] = useState(false)
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState('')
  const [streamError, setStreamError] = useState<string>()
  const [streaming, setStreaming] = useState(false)
  const displayText = useDisplayTextMode(setDraft)
  const { context: displayTextContext, mode } = displayText
  const [reasoningEffort, setReasoningEffort] = useState('provider')
  const [activeModelId, setActiveModelId] = useState('')
  const [localMessages, setLocalMessages] = useState<AgentMessageView[]>([])
  const [queued, setQueued] = useState<QueuedPrompt[]>([])
  const controller = useRef<AbortController | undefined>(undefined)
  const activeRun = useRef<Promise<void> | undefined>(undefined)
  const queueRef = useRef<QueuedPrompt[]>([])

  const create = useMutation({
    mutationFn: async ({ modelId, title }: { modelId: string; title: string }) => requireApiData(
      await createAgentConversation({ title: title.trim() || null, modelId }, await applicationRequestOptions()),
      'Agent 会话创建响应缺少 data',
    ),
    onSuccess: async (id) => { setCreating(false); setSelectedId(String(id)); await queryClient.invalidateQueries({ queryKey: ['agent-conversations'] }) },
  })
  const selected = conversations.data?.find((item) => String(item.id) === selectedId) ?? conversations.data?.[0]
  const messages = useQuery({
    queryKey: ['agent-messages', selected?.id],
    enabled: selected?.id != null,
    queryFn: () => fetchAgentMessages(selected!.id as number),
  })
  useEffect(() => { setLocalMessages(messages.data ?? []); setStreamError(undefined) }, [messages.data, selected?.id])
  useEffect(() => {
    if (selected?.modelId) setActiveModelId(selected.modelId)
    else if (!activeModelId && models.data?.[0]) setActiveModelId(models.data[0].id)
  }, [activeModelId, models.data, selected?.modelId])
  const visibleConversations = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase()
    return (conversations.data ?? []).filter((item) => !keyword || `${item.title} ${item.modelId ?? ''}`.toLocaleLowerCase().includes(keyword))
  }, [conversations.data, search])
  const deleteConversation = useMutation({
    mutationFn: removeAgentConversation,
    onSuccess: async () => { setSelectedId(undefined); setLocalMessages([]); await queryClient.invalidateQueries({ queryKey: ['agent-conversations'] }) },
  })
  const updateModel = useMutation({
    mutationFn: ({ conversationId, modelId }: { conversationId: number; modelId: string }) => changeAgentConversationModel(conversationId, modelId),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['agent-conversations'] }) },
  })
  const contextUsage = useMemo<ContextUsage | undefined>(() => {
    for (const message of [...localMessages].reverse()) {
      for (const part of [...(message.parts ?? [])].reverse()) {
        const value = part as Record<string, unknown>
        if (value.type !== 'data-context' || !value.data || typeof value.data !== 'object') continue
        const data = value.data as Record<string, unknown>
        return {
          inputTokens: number(data.inputTokens),
          outputTokens: number(data.outputTokens),
          totalTokens: number(data.totalTokens),
          contextWindow: number(data.contextWindow) || selectedModel(models.data, activeModelId)?.contextWindow || 128_000,
          contextWindowEstimated: data.contextWindowEstimated !== false,
          compactedMessages: number(data.compactedMessages),
        }
      }
    }
    return undefined
  }, [activeModelId, localMessages, models.data])

  async function submit(behavior: 'queue' | 'steer'): Promise<void> {
    const text = draft.trim()
    if (!text) return
    const context = mode === 'display-text' ? displayTextContext : undefined
    if (mode === 'display-text' && !context) {
      setStreamError('请重新加载待中文化元数据')
      return
    }
    if (streaming) {
      if (behavior === 'queue') {
        addQueued({ text, modelId: activeModelId, reasoningEffort, mode, displayTextContext: context })
        setDraft('')
        return
      }
      controller.current?.abort()
      await activeRun.current
    }
    await sendText(text, activeModelId, reasoningEffort, mode, context)
  }

  async function sendText(
    text: string,
    modelId: string,
    effort: string,
    selectedMode: AgentChatMode,
    selectedDisplayTextContext?: DisplayTextContext,
  ): Promise<void> {
    if (!modelId) return
    const conversation = await ensureConversation(text, modelId)
    if (!conversation) return
    if (conversation.modelId !== modelId) await changeAgentConversationModel(conversation.id, modelId)
    const assistantId = `local-${Date.now()}`
    setDraft('')
    setStreamError(undefined)
    setLocalMessages((current) => [...current, { id: `local-user-${Date.now()}`, role: 'user', parts: [{ type: 'text', text }] }, { id: assistantId, role: 'assistant', parts: [{ type: 'text', text: '' }] }])
    const active = new AbortController()
    controller.current = active
    setStreaming(true)
    const run = streamInput(text, conversation, modelId, effort, selectedMode, active, selectedDisplayTextContext)
    activeRun.current = run
    try { await run } finally {
      if (activeRun.current === run) activeRun.current = undefined
    }
  }

  async function streamInput(
    input: unknown,
    conversation: AgentConversationView,
    modelId: string,
    effort: string,
    selectedMode: AgentChatMode,
    active: AbortController,
    selectedDisplayTextContext?: DisplayTextContext,
  ): Promise<void> {
    try {
      const options = await applicationRequestOptions()
      let snapshot: unknown
      if (selectedMode === 'configuration') {
        snapshot = await createAgentContextSnapshot({ scene: 'agent.workspace', state: { scope: 'workspace' } }, options)
      } else if (selectedMode === 'display-text') {
        if (!selectedDisplayTextContext) throw new Error('待中文化元数据上下文已失效')
        snapshot = await createAgentContextSnapshot(displayTextSnapshotCommand(selectedDisplayTextContext), options)
      }
      const snapshotRecord = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)
        ? snapshot as Record<string, unknown>
        : undefined
      const contextId = typeof snapshotRecord?.id === 'string' ? snapshotRecord.id : undefined
      await openServerSentEvents<AgentStreamEvent>(getCreateAgentResponseUrl(), {
        ...options,
        body: JSON.stringify({ model: modelId, input, conversation: conversation.externalId, stream: true, store: true, reasoning: effort === 'provider' ? undefined : { effort }, metadata: { agent_trace: 'true', ...(contextId ? { agent_context_snapshot_id: contextId } : {}) } }),
        method: 'POST',
        signal: active.signal,
      }, {
        onEvent: (event) => {
          if (event.data.type === 'error') throw new Error(event.data.message || 'Agent 执行失败')
          setLocalMessages((current) => projectAgentEvent(current, event.data, selectedModel(models.data, modelId)?.contextWindow))
        },
      })
      await queryClient.invalidateQueries({ queryKey: ['agent-messages', conversation.id] })
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) setStreamError(cause instanceof Error ? cause.message : 'Agent 执行失败')
    } finally {
      controller.current = undefined
      setStreaming(false)
      // 等调用方释放 activeRun 后再启动下一条队列消息。
      window.setTimeout(drainQueue, 0)
    }
  }

  async function ensureConversation(title: string, modelId: string): Promise<AgentConversationView | undefined> {
    if (selected) return selected
    try {
      const id = await create.mutateAsync({ title, modelId })
      const list = requireApiData(await listAgentConversations(await applicationRequestOptions()), 'Agent 会话响应缺少 data')
      const conversation = list.find((item) => item.id === id)
      if (conversation) setSelectedId(String(conversation.id))
      return conversation
    } catch (cause) {
      setStreamError(cause instanceof Error ? cause.message : 'Agent 会话创建失败')
      return undefined
    }
  }

  async function functionOutput(callId: string, output: unknown): Promise<void> {
    const conversation = selected
    if (!conversation || streaming || !activeModelId) return
    setLocalMessages((current) => current.map((message) => ({ ...message, parts: (message.parts ?? []).map((part) => {
      const value = part as Record<string, unknown>
      const data = value.data as Record<string, unknown> | undefined
      return value.type === 'data-function-call' && data?.callId === callId ? { ...value, data: { ...data, status: 'submitted' } } : part
    }) })))
    const active = new AbortController()
    controller.current = active
    setStreaming(true)
    const run = streamInput(
      [{ type: 'function_call_output', call_id: callId, output: typeof output === 'string' ? output : JSON.stringify(output) }],
      conversation,
      activeModelId,
      reasoningEffort,
      mode,
      active,
      mode === 'display-text' ? displayTextContext : undefined,
    )
    activeRun.current = run
    try { await run } finally {
      if (activeRun.current === run) activeRun.current = undefined
    }
  }

  function addQueued(item: Omit<QueuedPrompt, 'id'>): void {
    const next = [...queueRef.current, { ...item, id: crypto.randomUUID() }]
    queueRef.current = next
    setQueued(next)
  }
  function updateQueue(next: QueuedPrompt[]): void { queueRef.current = next; setQueued(next) }
  function drainQueue(): void {
    const next = queueRef.current[0]
    if (!next || streaming || activeRun.current) return
    updateQueue(queueRef.current.slice(1))
    setActiveModelId(next.modelId)
    setReasoningEffort(next.reasoningEffort)
    displayText.activate(next.mode, next.displayTextContext)
    window.setTimeout(() => void sendText(next.text, next.modelId, next.reasoningEffort, next.mode, next.displayTextContext), 0)
  }
  function stop(): void { controller.current?.abort() }

  return <div className="page-frame agent-chat-page">
    <PageHeader actions={<CatalogAction disabled={!models.data?.length || create.isPending} elementKey="agent.chat.create" onClick={() => setCreating(true)} variant="primary" />} route={route} />
    <div className="agent-chat-layout">
      <aside className="agent-conversation-sidebar" aria-label="对话列表"><div className="agent-sidebar-heading"><strong>对话</strong><span>{visibleConversations.length}</span></div><Input aria-label="搜索对话" onChange={(event) => setSearch(event.target.value)} placeholder="搜索对话" type="search" value={search} /><QueryState error={conversations.error} pending={conversations.isPending}><nav className="agent-conversation-list">{visibleConversations.map((conversation) => <Button aria-current={conversation.id === selected?.id ? 'page' : undefined} className="agent-conversation-item" key={conversation.id} onClick={() => setSelectedId(String(conversation.id))} type="button" variant="ghost"><strong>{conversation.title}</strong><span>{conversation.modelId || '未选择模型'}</span></Button>)}{!visibleConversations.length && <p className="feature-index-empty">尚未创建对话</p>}</nav></QueryState></aside>
      <main className="agent-chat-panel" aria-label="Agent 对话">
        {selected && <header className="agent-chat-header"><div><span className="eyebrow">智能体对话</span><h2>{selected.title}</h2></div><div className="agent-chat-header-actions"><SelectField ariaLabel="选择模型" disabled={!models.data?.length || updateModel.isPending} onChange={(modelId) => { setActiveModelId(modelId); updateModel.mutate({ conversationId: selected.id, modelId }) }} options={(models.data ?? []).map((model) => ({ value: model.id, label: model.id }))} value={activeModelId} /><ConfirmDialog description={`此操作会删除会话「${selected.title}」及其消息。`} onConfirm={() => deleteConversation.mutate(selected.id)} title="删除会话"><Button aria-label="删除对话" size="icon" title="删除对话" type="button" variant="ghost"><Trash2 /></Button></ConfirmDialog></div></header>}
        <QueryState error={selected ? messages.error : undefined} pending={Boolean(selected && messages.isPending)}><div className="agent-message-list">{localMessages.map((message) => <article className={`agent-message agent-message-${message.role}`} key={message.id}><span className="agent-message-role">{message.role === 'user' ? '你' : 'Agent'}</span><MessageParts message={message} onFunctionOutput={(callId, output) => void functionOutput(callId, output)} onMetadataPatch={displayText.apply} />{!messageText(message) && message.role === 'assistant' && streaming && <p>思考中…</p>}</article>)}{!localMessages.length && <div className="empty-state">{selected ? '发送第一条消息开始对话' : '新建对话后开始聊天'}</div>}</div></QueryState>
        {streamError || displayText.error ? <Alert variant="destructive"><AlertTitle>Agent 执行失败</AlertTitle><AlertDescription>{streamError ?? displayText.error}</AlertDescription></Alert> : null}
        {displayText.notice ? <Alert><AlertTitle>元数据</AlertTitle><AlertDescription>{displayText.notice}</AlertDescription></Alert> : null}
        <AgentComposer busy={create.isPending || displayText.loading} contextUsage={contextUsage} draft={draft} mode={mode} modelId={activeModelId} models={models.data ?? []} onDraftChange={setDraft} onModeChange={(value) => void displayText.changeMode(value)} onModelChange={(modelId) => { setActiveModelId(modelId); if (selected) updateModel.mutate({ conversationId: selected.id, modelId }) }} onMoveQueued={(id, direction) => { const index = queueRef.current.findIndex((item) => item.id === id); const target = index + direction; if (index < 0 || target < 0 || target >= queueRef.current.length) return; const next = [...queueRef.current]; [next[index], next[target]] = [next[target]!, next[index]!]; updateQueue(next) }} onReasoningChange={setReasoningEffort} onRefreshModels={() => void models.refetch()} onRemoveQueued={(id) => updateQueue(queueRef.current.filter((item) => item.id !== id))} onStop={stop} onSubmit={submit} onUpdateQueued={(id, value) => updateQueue(queueRef.current.map((item) => item.id === id ? { ...item, text: value } : item))} queued={queued} reasoningEffort={reasoningEffort} streaming={streaming} />
      </main>
    </div>
    {creating && <CreateConversationDialog error={create.error} models={models.data ?? []} onClose={() => setCreating(false)} onSubmit={(title, modelId) => create.mutate({ title, modelId })} pending={create.isPending} />}
  </div>
}

function CreateConversationDialog({ error, models, onClose, onSubmit, pending }: Readonly<{ error: Error | null; models: AgentProviderModel[]; onClose: () => void; onSubmit: (title: string, modelId: string) => void; pending: boolean }>) {
  const [title, setTitle] = useState('')
  const [modelId, setModelId] = useState(models[0]?.id ?? '')
  return <Dialog open onOpenChange={(open) => !open && onClose()}><DialogContent><DialogHeader><DialogTitle>新建对话</DialogTitle><DialogDescription>选择模型并为这次对话命名。</DialogDescription></DialogHeader><form onSubmit={(event) => { event.preventDefault(); onSubmit(title, modelId) }}><FieldGroup><Field><FieldLabel htmlFor="agent-conversation-title">名称</FieldLabel><Input autoFocus id="agent-conversation-title" onChange={(event) => setTitle(event.target.value)} placeholder="新对话" value={title} /></Field><Field><FieldLabel>模型</FieldLabel><SelectField ariaLabel="模型" onChange={setModelId} options={models.map((model) => ({ value: model.id, label: model.id }))} value={modelId} /></Field></FieldGroup>{error ? <Alert variant="destructive"><AlertTitle>创建对话失败</AlertTitle><AlertDescription>{error.message}</AlertDescription></Alert> : null}<DialogFooter><CatalogAction elementKey="agent.chat.create.cancel" onClick={onClose} type="button" variant="ghost" /><CatalogAction disabled={!modelId || pending} elementKey="agent.chat.create.submit" type="submit" variant="primary" /></DialogFooter></form></DialogContent></Dialog>
}

function selectedModel(models: AgentProviderModel[] | undefined, id: string): AgentProviderModel | undefined { return models?.find((model) => model.id === id) }
function number(value: unknown): number { return typeof value === 'number' && Number.isFinite(value) ? value : 0 }
