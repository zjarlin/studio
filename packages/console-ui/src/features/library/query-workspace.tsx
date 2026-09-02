import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { ModelCommand, QueryCommand } from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { QueryState } from '@/components/composed/query-state/query-state'
import { Button } from '@platform/ui/components/generated/shadcn/button'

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
  return <section aria-label={`${feature.name}查询`} className="metadata-resource-workspace query-workspace"><header className="constant-toolbar"><div><strong>查询</strong><span>{models.data?.reduce((count, model) => count + (model.queries?.length ?? 0), 0) ?? 0} 个</span></div><CatalogAction disabled={!editable || !current} elementKey="studio.library.query.save" onClick={() => { if (current) save.mutate({ ...current, queries: current.queries ?? [] }) }} variant="primary" /></header><QueryState error={models.error} pending={models.isPending}><div className="query-workspace-layout"><nav className="resource-index" aria-label="查询所属模型">{(models.data ?? []).map((model) => <Button aria-current={model.id === current?.id ? 'page' : undefined} className="resource-index-item" key={model.id} onClick={() => selectModel(model)} type="button" variant="ghost"><strong>{model.name}</strong><span>{model.modelCode} · {model.queries?.length ?? 0} 个查询</span></Button>)}{!models.data?.length && <p className="feature-index-empty">尚未创建模型</p>}</nav>{current ? <div className="query-workspace-editor"><QueryEditor editable={editable} fields={current.fields ?? []} onChange={(queries: QueryCommand[]) => setDraft({ ...current, queries })} queries={current.queries ?? []} />{save.error && <p className="form-error" role="alert">{save.error.message}</p>}</div> : <div className="empty-state">选择模型查看查询</div>}</div></QueryState></section>
}
