import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { ModelCommand, QueryCommand } from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { DataTable } from '@/components/composed/data-table/data-table'
import { QueryState } from '@/components/composed/query-state/query-state'

import { fetchModels, persistModel } from './commands'
import { QueryEditor } from './query-editor'

export function QueryWorkspace({ editable, feature }: Readonly<{ editable: boolean; feature: { id: number; name: string } }>) {
  const queryClient = useQueryClient()
  const models = useQuery({ queryKey: ['models', feature.id], queryFn: () => fetchModels(feature.id) })
  const [selectedId, setSelectedId] = useState<number>()
  const [draft, setDraft] = useState<ModelCommand>()
  const selected = models.data?.find((model) => model.id === selectedId) ?? models.data?.[0]
  const save = useMutation({ mutationFn: persistModel, onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['models', feature.id] }); setDraft(undefined) } })

  function selectModel(model: ModelCommand) {
    if (model.id == null) return
    setSelectedId(model.id)
    setDraft(structuredClone(model))
  }

  const current = draft ?? selected
  return <section aria-label={`${feature.name}查询`} className="metadata-resource-workspace query-workspace"><header className="constant-toolbar"><div><strong>查询</strong><span>{models.data?.reduce((count, model) => count + (model.queries?.length ?? 0), 0) ?? 0} 个</span></div><CatalogAction disabled={!editable || !current} elementKey="studio.library.query.save" onClick={() => { if (current) save.mutate({ ...current, queries: current.queries ?? [] }) }} variant="primary" /></header><QueryState error={models.error} pending={models.isPending}><div className="query-workspace-layout"><div className="resource-index"><DataTable ariaLabel="查询所属模型" columns={[{ key: 'name', header: '模型' }, { key: 'modelCode', header: '代码' }, { key: 'queries', header: '查询', cell: (value) => `${(value as QueryCommand[] | undefined)?.length ?? 0} 个` }]} data={models.data ?? []} emptyText="尚未创建模型" getRowId={(model) => String(model.id ?? model.modelCode)} onRowClick={selectModel} selectedRowId={current?.id == null ? undefined : String(current.id)} /></div>{current ? <div className="query-workspace-editor"><QueryEditor editable={editable} model={current} models={models.data ?? []} onChange={(queries: QueryCommand[]) => setDraft({ ...current, queries })} queries={current.queries ?? []} />{save.error && <p className="form-error" role="alert">{save.error.message}</p>}</div> : <div className="empty-state">选择模型查看查询</div>}</div></QueryState></section>
}
