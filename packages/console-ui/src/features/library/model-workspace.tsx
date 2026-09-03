import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import type {
  FieldCommand,
  FunctionDefinitionView,
  ModelCommand,
  ModelCommandModelType,
  QueryCommand,
  RelationCommand,
} from '@generated/openapi/models'
import { downloadModel, previewModel } from '@generated/openapi/client'
import { ModelCommandModelType as ModelTypes } from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { CheckboxField } from '@/components/composed/checkbox-field/checkbox-field'
import { Disclosure } from '@/components/composed/disclosure/disclosure'
import { QueryState } from '@/components/composed/query-state/query-state'
import { SelectField } from '@/components/composed/select-field/select-field'
import { DataTable } from '@/components/composed/data-table/data-table'
import { Button } from '@platform/ui/components/generated/shadcn/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Textarea } from '@platform/ui/components/generated/shadcn/textarea'

import { fetchAllDtos, fetchAllModels, fetchFunctions, fetchModelPage, persistModel, removeModel } from './commands'
import { requireApiData } from '@/lib/http'

import { QueryEditor } from './query-editor'
import { RelationEditor } from './relation-editor'
import { RouteEditor } from './route-editor'
import { EntityEditor } from './entity-editor'
import { MetadataAssistantPanel } from './metadata-assistant-panel'
import { applyModelTableName } from './model-identity'
import { buildApiSchemaTypeOptions, type ApiSchemaTypeOption } from './api-schema'
import { ModelFieldAdvancedEditor } from './model-field-advanced-editor'
import { queryValueType } from './query-rules'

export function ModelWorkspace({ editable, feature }: Readonly<{
  editable: boolean
  feature: { id: number; name: string; featureCode: string }
}>) {
  const queryClient = useQueryClient()
  const queryKey = ['models', feature.id] as const
  const modelPageSize = 10
  const [pageNumber, setPageNumber] = useState(1)
  const models = useQuery({ queryKey: [...queryKey, pageNumber], queryFn: () => fetchModelPage(feature.id, pageNumber, modelPageSize) })
  const allModels = useQuery({ queryKey: ['all-models'], queryFn: fetchAllModels })
  const allDtos = useQuery({ queryKey: ['all-dtos'], queryFn: fetchAllDtos })
  const functions = useQuery({ queryKey: ['functions'], queryFn: () => fetchFunctions() })
  const [selectedId, setSelectedId] = useState<number>()
  const [creating, setCreating] = useState(false)
  const rows = models.data?.rows ?? []
  const totalPageCount = models.data?.totalPageCount ?? (models.data?.totalRowCount ? 1 : 0)
  const totalPages = Math.max(1, totalPageCount)
  const selected = creating ? undefined : rows.find((model) => model.id === selectedId) ?? rows[0]
  useEffect(() => {
    if (!models.isPending && pageNumber > totalPages) setPageNumber(totalPages)
  }, [models.isPending, pageNumber, totalPages])
  const preview = useQuery({
    queryKey: ['model-preview', selected?.id],
    enabled: selected?.id != null,
    queryFn: async () => requireApiData(await previewModel({ id: selected!.id as number }), '模型预览响应缺少 data'),
  })
  const save = useMutation({
    mutationFn: persistModel,
    onSuccess: async () => {
      setCreating(false)
      await queryClient.invalidateQueries({ queryKey })
    },
  })
  const remove = useMutation({
    mutationFn: removeModel,
    onSuccess: async () => {
      setSelectedId(undefined)
      await queryClient.invalidateQueries({ queryKey })
    },
  })

  return (
    <section aria-label={`${feature.name}模型`} className="metadata-resource-workspace">
      <header className="constant-toolbar">
        <div><strong>模型</strong><span>{models.data?.totalRowCount ?? rows.length} 个</span></div>
        <CatalogAction disabled={!editable} elementKey="studio.library.model.create" onClick={() => setCreating(true)} />
      </header>
      <QueryState error={models.error} pending={models.isPending}>
        <div className="resource-layout">
          <div className="resource-index">
            <DataTable
              ariaLabel={`${feature.name}模型`}
              columns={[
                { key: 'name', header: '名称' },
                { key: 'modelCode', header: '代码' },
                { key: 'tableName', header: '数据表' },
              ]}
              data={rows}
              emptyText="尚未创建模型"
              getRowId={(model) => String(model.id ?? model.modelCode)}
              onRowClick={(model) => {
                setCreating(false)
                if (model.id != null) setSelectedId(model.id)
              }}
              selectedRowId={selected?.id == null ? undefined : String(selected.id)}
            />
          </div>
          {(selected || creating) ? (
              <ModelEditor
                editable={editable}
                error={save.error ?? remove.error}
                featureId={feature.id}
                functions={functions.data ?? []}
                initial={selected}
                models={allModels.data ?? rows}
                schemaTypes={buildApiSchemaTypeOptions(allModels.data ?? rows, allDtos.data ?? [])}
              key={selected?.id ?? (creating ? 'new' : 'empty')}
              onCancel={() => setCreating(false)}
              onDelete={selected?.id != null ? () => remove.mutate(selected.id as number) : undefined}
              onSave={(command) => save.mutate(command)}
              pending={save.isPending || remove.isPending}
            />
        ) : <div className="empty-state">新建模型后配置字段与查询</div>}
        </div>
        <nav aria-label="模型列表分页" className="model-pagination">
          <span>{pageRangeLabel(pageNumber, modelPageSize, models.data?.totalRowCount ?? rows.length, rows.length)}</span>
          <div className="model-page-controls">
            <Button
              aria-label="上一页"
              disabled={models.isPending || pageNumber <= 1}
              onClick={() => setPageNumber((current) => Math.max(1, current - 1))}
              size="icon-sm"
              title="上一页"
              type="button"
              variant="ghost"
            ><ChevronLeft /></Button>
            <span aria-live="polite">{totalPageCount === 0 ? '0 / 0' : `${pageNumber} / ${totalPageCount}`}</span>
            <Button
              aria-label="下一页"
              disabled={models.isPending || pageNumber >= totalPages}
              onClick={() => setPageNumber((current) => current + 1)}
              size="icon-sm"
              title="下一页"
              type="button"
              variant="ghost"
            ><ChevronRight /></Button>
          </div>
        </nav>
        {selected?.id != null && <div className="preview-panel">
        <div className="resource-section-heading"><strong>生成结果</strong><Button className="text-action" disabled={preview.isPending} onClick={() => downloadGeneratedModel(selected.id as number)} size="sm" type="button" variant="link">下载 ZIP</Button></div>
          {preview.error && <p className="form-error">{preview.error.message}</p>}
          {preview.data?.files.map((file) => <Disclosure key={file.filePath} label={file.filePath}><pre>{file.content}</pre></Disclosure>)}
        </div>}
      </QueryState>
    </section>
  )
}

function pageRangeLabel(pageNumber: number, pageSize: number, total: number, rowCount: number): string {
  if (total === 0) return '0 项'
  const first = (pageNumber - 1) * pageSize + 1
  return `${first}-${Math.min(first + rowCount - 1, total)} / ${total}`
}

function reorderFields(items: FieldCommand[], from: number, to: number): FieldCommand[] {
  const next = [...items]
  const [item] = next.splice(from, 1)
  if (item === undefined) return items
  next.splice(to, 0, item)
  return next.map((value, index) => ({ ...value, orderNo: index + 1 }))
}

async function downloadGeneratedModel(id: number): Promise<void> {
  const blob = await downloadModel({ id })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `model-${id}.zip`
  anchor.click()
  URL.revokeObjectURL(url)
}

function ModelEditor({ editable, error, featureId, functions, initial, models, onCancel, onDelete, onSave, pending, schemaTypes }: Readonly<{
  editable: boolean
  error: Error | null
  featureId: number
  functions: Array<NonNullable<FunctionDefinitionView>>
  initial?: ModelCommand
  models: ModelCommand[]
  onCancel: () => void
  onDelete?: () => void
  onSave: (command: ModelCommand) => void
  pending: boolean
  schemaTypes: ApiSchemaTypeOption[]
}>) {
  const [draft, setDraft] = useState<ModelCommand>(() => initial ? cloneModel(initial) : createModel(featureId))
  const [advancedError, setAdvancedError] = useState<string>()

  function updateField(index: number, patch: Partial<FieldCommand>) {
    const current = draft.fields?.[index]
    const fields = (draft.fields ?? []).map((field, fieldIndex) => fieldIndex === index ? { ...field, ...patch } : field)
    let queries = parseJsonArray<QueryCommand>(draft.queries)
    if (current && patch.fieldCode !== undefined && patch.fieldCode !== current.fieldCode) {
      queries = queries.map((query) => ({
        ...query,
        items: (query.items ?? []).map((condition) => condition.fieldCode === current.fieldCode
          ? { ...condition, fieldCode: patch.fieldCode }
          : condition),
      }))
    }
    if (current && patch.kotlinType !== undefined && patch.kotlinType !== current.kotlinType) {
      queries = queries.map((query) => ({
        ...query,
        items: (query.items ?? []).map((condition) => ({
          ...condition,
          valueType: queryValueType(condition.operator, patch.kotlinType ?? ''),
        })),
      }))
    }
    setDraft({
      ...draft,
      fields,
      queries,
    })
  }

  function moveField(index: number, offset: -1 | 1) {
    const nextIndex = index + offset
    if (nextIndex < 0 || nextIndex >= (draft.fields ?? []).length) return
    setDraft({ ...draft, fields: reorderFields(draft.fields ?? [], index, nextIndex) })
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try {
      const queries = parseJsonArray<QueryCommand>(draft.queries)
      const relations = parseJsonArray<RelationCommand>(draft.relations)
      const normalized = applyModelTableName(draft, draft.tableName.trim())
      setAdvancedError(undefined)
      onSave({
        ...normalized,
        modelCode: normalized.modelCode.trim(),
        name: draft.name.trim(),
        remark: draft.remark?.trim() || null,
        queries,
        relations,
      })
    } catch (cause) {
      setAdvancedError(cause instanceof Error ? cause.message : '高级配置 JSON 无效')
    }
  }

  return (
    <form className="metadata-form" onSubmit={submit}>
      <FieldGroup>
        <div className="metadata-form-grid">
          <Field data-disabled={!editable}><FieldLabel htmlFor="model-name">模型注释</FieldLabel><Input disabled={!editable} id="model-name" onChange={(event) => setDraft({ ...draft, name: event.target.value })} required value={draft.name} /></Field>
          <Field><FieldLabel htmlFor="model-class">Kotlin 文件名</FieldLabel><Input aria-readonly id="model-class" readOnly value={draft.className ? `${draft.className}.kt` : ''} /></Field>
          <Field data-disabled={!editable}><FieldLabel htmlFor="model-table">数据库表名</FieldLabel><Input disabled={!editable} id="model-table" onChange={(event) => setDraft(applyModelTableName(draft, event.target.value))} required value={draft.tableName} /></Field>
        </div>
        <Field data-disabled={!editable}><FieldLabel htmlFor="model-type">模型类型</FieldLabel><SelectField ariaLabel="模型类型" disabled={!editable} onChange={(value) => setDraft({ ...draft, modelType: value as ModelCommandModelType })} options={Object.values(ModelTypes).map((type) => ({ value: type, label: type }))} value={draft.modelType ?? ModelTypes.ENTITY} /></Field>
        <Field data-disabled={!editable}><FieldLabel htmlFor="model-remark">说明</FieldLabel><Textarea disabled={!editable} id="model-remark" onChange={(event) => setDraft({ ...draft, remark: event.target.value })} value={draft.remark ?? ''} /></Field>
      </FieldGroup>
      <EntityEditor editable={editable} fields={draft.fields ?? []} models={models} onChange={(entityConfig) => setDraft({ ...draft, entityConfig })} value={draft.entityConfig} />
      {editable && <MetadataAssistantPanel draft={draft as unknown as Record<string, unknown>} onApply={(value) => setDraft({ ...draft, ...value } as ModelCommand)} relatedModels={models.map((model) => ({ modelCode: model.modelCode, name: model.name, modelType: model.modelType }))} scope="model" />}
      <div className="resource-section-heading"><strong>字段</strong>{editable && <CatalogAction elementKey="studio.library.model.field.create" onClick={() => setDraft({ ...draft, fields: [...(draft.fields ?? []), createField((draft.fields ?? []).length)] })} />}</div>
      <DataTable
        ariaLabel="模型字段"
        columns={[
          { key: 'fieldCode', header: '代码', cell: (_, field) => <Input aria-label="字段代码" disabled={!editable} onChange={(event) => updateField(field.__index, { fieldCode: event.target.value })} required value={field.fieldCode} /> },
          { key: 'label', header: '名称', cell: (_, field) => <Input aria-label="字段名称" disabled={!editable} onChange={(event) => updateField(field.__index, { label: event.target.value })} required value={field.label} /> },
          { key: 'kotlinType', header: 'Kotlin 类型', cell: (_, field) => <Input aria-label="字段类型" disabled={!editable} onChange={(event) => updateField(field.__index, { kotlinType: event.target.value })} required value={field.kotlinType} /> },
          { key: 'dbColumn', header: '数据库列', cell: (_, field) => <Input aria-label="数据库列" disabled={!editable} onChange={(event) => updateField(field.__index, { dbColumn: event.target.value })} required value={field.dbColumn} /> },
          { key: 'required', header: '必填', cell: (_, field) => <CheckboxField ariaLabel={`${field.label} 必填`} checked={field.required ?? false} disabled={!editable} label="" onChange={(checked) => updateField(field.__index, { required: checked })} /> },
          { key: 'remark', header: '高级设置 / 操作', cell: (_, field) => <div className="table-cell-stack"><ModelFieldAdvancedEditor editable={editable} field={field} onChange={(patch) => updateField(field.__index, patch)} />{editable && <div className="table-cell-actions"><Button aria-label="上移字段" disabled={field.__index === 0} onClick={() => moveField(field.__index, -1)} size="icon-sm" title="上移字段" type="button" variant="ghost"><ArrowUp /></Button><Button aria-label="下移字段" disabled={field.__index === (draft.fields ?? []).length - 1} onClick={() => moveField(field.__index, 1)} size="icon-sm" title="下移字段" type="button" variant="ghost"><ArrowDown /></Button><CatalogIconAction elementKey="studio.library.model.field.delete" onClick={() => setDraft({ ...draft, fields: (draft.fields ?? []).filter((_, index) => index !== field.__index) })} variant="destructive" /></div>}</div> },
        ]}
        data={(draft.fields ?? []).map((field, __index) => ({ ...field, __index }))}
        emptyText="尚未配置字段"
        getRowId={(field) => String(field.id ?? field.__index)}
      />
      <QueryEditor editable={editable} fields={draft.fields ?? []} onChange={(queries) => setDraft({ ...draft, queries })} queries={parseJsonArray<QueryCommand>(draft.queries)} />
      <RelationEditor editable={editable} models={models} onChange={(relations) => setDraft({ ...draft, relations })} relations={parseJsonArray<RelationCommand>(draft.relations)} />
      <RouteEditor editable={editable} functions={functions} model={draft} onChange={(routeConfig) => setDraft({ ...draft, routeConfig })} route={draft.routeConfig ?? undefined} schemaTypes={schemaTypes} />
      {(advancedError || error) && <FieldError>{advancedError ?? error?.message}</FieldError>}
      {editable && <footer className="metadata-form-actions">
        {!initial && <CatalogAction elementKey="studio.library.model.cancel" onClick={onCancel} variant="ghost" />}
        {onDelete && <CatalogAction disabled={pending} elementKey="studio.library.model.delete" onClick={onDelete} variant="destructive" />}
        <CatalogAction disabled={pending} elementKey="studio.library.model.save" type="submit" variant="primary" />
      </footer>}
    </form>
  )
}

function createModel(featureId: number): ModelCommand {
  return {
    featureId,
    modelCode: 'newModel',
    name: '新模型',
    className: 'NewModel',
    tableName: 'new_model',
    modelType: ModelTypes.ENTITY,
    status: 1,
    version: 1,
    fields: [createField(0)],
    queries: [],
    relations: [],
  }
}

function createField(index: number): FieldCommand {
  return {
    orderNo: index + 1,
    fieldCode: `field${index + 1}`,
    label: `字段 ${index + 1}`,
    kotlinType: 'kotlin.String',
    dbColumn: `field_${index + 1}`,
    required: false,
    createWritable: true,
    updateWritable: true,
    listVisible: true,
    formVisible: true,
    key: false,
  }
}

function cloneModel(model: ModelCommand): ModelCommand {
  return structuredClone(model)
}

function parseJsonArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[]
  if (typeof value !== 'string' || !value.trim()) return []
  const parsed: unknown = JSON.parse(value)
  if (!Array.isArray(parsed)) throw new Error('查询或关联定义必须是数组 JSON')
  return parsed as T[]
}

function parseJsonValue(value: string): unknown {
  try { return value.trim() ? JSON.parse(value) : [] } catch { return value }
}

function formatJson(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value ?? [], null, 2)
}
