import { BarChart3, Ban, Check, CircleX, Gauge, LoaderCircle, X } from 'lucide-react'
import type { AgentMessageView } from '@generated/openapi/models'
import type { MetadataPatchCommand } from '@generated/openapi/models'
import { Button } from '@platform/ui/components/generated/shadcn/button'
import { DataTable as ResourceDataTable, type DataColumn } from '@/components/composed/data-table/data-table'
import { Disclosure } from '@/components/composed/disclosure/disclosure'

import { partValue } from './stream-state'
import { MetadataPatchPart } from './metadata-patch'

export function MessageParts({ message, onFunctionOutput, onMetadataPatch }: Readonly<{
  message: AgentMessageView
  onFunctionOutput?: (callId: string, output: unknown) => void
  onMetadataPatch?: (command: MetadataPatchCommand) => Promise<number>
}>) {
  return <div className="agent-message-parts">{(message.parts ?? []).map((part, index) => <MessagePart key={`${message.id}-${index}`} onFunctionOutput={onFunctionOutput} onMetadataPatch={onMetadataPatch} part={part} />)}</div>
}

function MessagePart({ part, onFunctionOutput, onMetadataPatch }: Readonly<{
  part: NonNullable<AgentMessageView['parts']>[number]
  onFunctionOutput?: (callId: string, output: unknown) => void
  onMetadataPatch?: (command: MetadataPatchCommand) => Promise<number>
}>) {
  const value = partValue(part)
  const type = String(value.type ?? '')
  const data = record(value.data)
  if (type === 'text') return value.text ? <p className="agent-message-text">{String(value.text)}</p> : null
  if (type === 'data-observation') return <div className={`agent-observation agent-observation-${String(data.state ?? 'running')}`}><StatusIcon state={String(data.state ?? 'running')} /><span>{String(data.label ?? '')}</span></div>
  if (type === 'data-context') return <div className="agent-context-part"><Gauge /><span>{compactNumber(number(data.inputTokens))} / {compactNumber(number(data.contextWindow))}</span>{data.contextWindowEstimated && <small>估算窗口</small>}{number(data.compactedMessages) > 0 && <small>已压缩 {number(data.compactedMessages)} 条</small>}</div>
  if (type === 'data-function-call') return <FunctionCall data={data} onOutput={onFunctionOutput} />
  if (type === 'data-table') return <AgentResultTable data={data} />
  if (type === 'data-chart') return <DataChart data={data} />
  if (type === 'data-report') return <DataReport data={data} />
  if (type === 'data-metadata-patch') return <MetadataPatchPart data={data} onApply={onMetadataPatch} />
  if (type === 'data-metadata' || type === 'data-configuration') return <Disclosure defaultOpen label="元数据结果"><pre>{JSON.stringify(data, null, 2)}</pre></Disclosure>
  if (type === 'step-start') return null
  return <Disclosure label={type || '未知消息'}><pre>{JSON.stringify(value, null, 2)}</pre></Disclosure>
}

function FunctionCall({ data, onOutput }: Readonly<{ data: Record<string, any>; onOutput?: (callId: string, output: unknown) => void }>) {
  let args = String(data.arguments ?? '')
  try { args = JSON.stringify(JSON.parse(args), null, 2) } catch { /* retain streamed arguments */ }
  const pending = data.status === 'pending'
  return <section className="agent-function-call" data-status={String(data.status ?? 'streaming')}><header><strong>{String(data.name ?? '工具调用')}</strong><span>{pending ? '等待确认' : String(data.status ?? '')}</span></header><pre>{args}</pre>{pending && onOutput && <footer><Button aria-label="拒绝工具调用" onClick={() => onOutput(String(data.callId ?? ''), { approved: false })} size="icon" title="拒绝" type="button" variant="outline"><X /></Button><Button aria-label="批准工具调用" onClick={() => onOutput(String(data.callId ?? ''), { approved: true })} size="icon" title="批准" type="button"><Check /></Button></footer>}</section>
}

function AgentResultTable({ data }: Readonly<{ data: Record<string, any> }>) {
  const columns = Array.isArray(data.columns) ? data.columns as Array<Record<string, any>> : []
  const rows = Array.isArray(data.rows) ? data.rows as Array<Record<string, any>> : []
  type ResultRow = Record<string, unknown> & { id: string }
  const tableColumns: DataColumn<ResultRow>[] = columns.map((column) => ({ key: String(column.key), header: String(column.label ?? column.key) }))
  const tableRows: ResultRow[] = rows.map((row, index) => ({ ...row, id: String(index) }))
  return <div className="agent-result-table-wrap"><ResourceDataTable columns={tableColumns} data={tableRows} emptyText="暂无结果" getRowId={(row) => row.id} /></div>
}

function DataChart({ data }: Readonly<{ data: Record<string, any> }>) {
  const series = Array.isArray(data.series) ? data.series as Array<Record<string, any>> : []
  const maximum = Math.max(...series.map((item) => number(item.value)), 1)
  return <figure className="agent-chart"><figcaption><BarChart3 />{String(data.title ?? '图表')}</figcaption>{series.map((item) => <div className="agent-chart-row" key={String(item.label)}><span>{String(item.label)}</span><div><i style={{ width: `${Math.max(number(item.value) / maximum * 100, 2)}%` }} /></div><strong>{String(item.value ?? '')}</strong></div>)}</figure>
}

function DataReport({ data }: Readonly<{ data: Record<string, any> }>) {
  return <section className="agent-report"><header><BarChart3 /><strong>{String(data.title ?? '报告')}</strong><span>{String(data.period ?? '')}</span></header>{data.summary && <p>{String(data.summary)}</p>}{Array.isArray(data.metrics) && <div className="agent-metrics-grid">{data.metrics.map((metric: Record<string, any>) => <div className="agent-metric" key={String(metric.label)}><span>{String(metric.label)}</span><strong>{String(metric.value)} {String(metric.unit ?? '')}</strong></div>)}</div>}</section>
}

function StatusIcon({ state }: Readonly<{ state: string }>) {
  if (state === 'running') return <LoaderCircle className="agent-observation-spinner" />
  if (state === 'completed') return <Check />
  if (state === 'cancelled') return <Ban />
  return <CircleX />
}

function number(value: unknown): number { return typeof value === 'number' && Number.isFinite(value) ? value : 0 }
function compactNumber(value: number): string { return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1, notation: 'compact' }).format(value) }
function record(value: unknown): Record<string, any> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {} }
