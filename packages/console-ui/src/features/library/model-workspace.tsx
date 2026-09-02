import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type {
  FieldCommand,
  FunctionDefinitionView,
  FieldCommandEnumStorage,
  ModelCommand,
  ModelCommandModelType,
  QueryCommand,
  RelationCommand,
} from '@generated/openapi/models'
import { downloadModel, previewModel } from '@generated/openapi/client'
import { FieldCommandEnumStorage as EnumStorages, ModelCommandModelType as ModelTypes } from '@generated/openapi/models'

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

import { fetchAllDtos, fetchAllModels, fetchFunctions, fetchModels, persistModel, removeModel } from './commands'
import { requireApiData } from '@/lib/http'

import { QueryEditor } from './query-editor'
import { RelationEditor } from './relation-editor'
import { RouteEditor } from './route-editor'
import { EntityEditor } from './entity-editor'
import { MetadataAssistantPanel } from './metadata-assistant-panel'
import { applyModelTableName } from './model-identity'
import { buildApiSchemaTypeOptions, type ApiSchemaTypeOption } from './api-schema'

export function ModelWorkspace({ editable, feature }: Readonly<{
  editable: boolean
  feature: { id: number; name: string; featureCode: string }
}>) {
  const queryClient = useQueryClient()
  const queryKey = ['models', feature.id] as const
  const models = useQuery({ queryKey, queryFn: () => fetchModels(feature.id) })
  const allModels = useQuery({ queryKey: ['all-models'], queryFn: fetchAllModels })
  const allDtos = useQuery({ queryKey: ['all-dtos'], queryFn: fetchAllDtos })
  const functions = useQuery({ queryKey: ['functions'], queryFn: () => fetchFunctions() })
  const [selectedId, setSelectedId] = useState<number>()
  const [creating, setCreating] = useState(false)
  const selected = creating ? undefined : models.data?.find((model) => model.id === selectedId) ?? models.data?.[0]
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
        <div><strong>模型</strong><span>{models.data?.length ?? 0} 个</span></div>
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
              data={models.data ?? []}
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
                models={allModels.data ?? models.data ?? []}
                schemaTypes={buildApiSchemaTypeOptions(allModels.data ?? models.data ?? [], allDtos.data ?? [])}
              key={selected?.id ?? (creating ? 'new' : 'empty')}
              onCancel={() => setCreating(false)}
              onDelete={selected?.id != null ? () => remove.mutate(selected.id as number) : undefined}
              onSave={(command) => save.mutate(command)}
              pending={save.isPending || remove.isPending}
            />
          ) : <div className="empty-state">新建模型后配置字段与查询</div>}
        </div>
        {selected?.id != null && <div className="preview-panel">
        <div className="resource-section-heading"><strong>生成结果</strong><Button className="text-action" disabled={preview.isPending} onClick={() => downloadGeneratedModel(selected.id as number)} size="sm" type="button" variant="link">下载 ZIP</Button></div>
          {preview.error && <p className="form-error">{preview.error.message}</p>}
          {preview.data?.files.map((file) => <Disclosure key={file.filePath} label={file.filePath}><pre>{file.content}</pre></Disclosure>)}
        </div>}
      </QueryState>
    </section>
  )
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
    setDraft({
      ...draft,
      fields: (draft.fields ?? []).map((field, fieldIndex) => fieldIndex === index ? { ...field, ...patch } : field),
    })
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
          { key: 'remark', header: '高级设置 / 操作', cell: (_, field) => <div className="table-cell-stack"><Disclosure defaultOpen label="字段高级设置"><div className="field-advanced-grid"><label>字典编码<Input aria-label="字段字典编码" disabled={!editable} onChange={(event) => updateField(field.__index, { dictCode: event.target.value || null })} value={field.dictCode ?? ''} /></label><label>默认值<Input aria-label="字段默认值" disabled={!editable} onChange={(event) => updateField(field.__index, { defaultValue: event.target.value || null })} value={field.defaultValue ?? ''} /></label><label>最大长度<Input aria-label="字段最大长度" disabled={!editable} onChange={(event) => updateField(field.__index, { maxLength: event.target.value ? Number(event.target.value) : null })} type="number" value={field.maxLength ?? ''} /></label><label>表单控件<Input aria-label="字段表单控件" disabled={!editable} onChange={(event) => updateField(field.__index, { formControl: event.target.value || undefined })} value={field.formControl ?? ''} /></label><label>枚举存储<SelectField ariaLabel="字段枚举存储" disabled={!editable} onChange={(value) => updateField(field.__index, { enumStorage: value ? value as FieldCommandEnumStorage : undefined })} options={[{ value: '', label: '默认' }, ...Object.values(EnumStorages).map((storage) => ({ value: storage, label: storage }))]} value={field.enumStorage ?? ''} /></label><CheckboxField checked={field.createWritable ?? false} disabled={!editable} label="新增可写" onChange={(checked) => updateField(field.__index, { createWritable: checked })} /><CheckboxField checked={field.updateWritable ?? false} disabled={!editable} label="修改可写" onChange={(checked) => updateField(field.__index, { updateWritable: checked })} /><CheckboxField checked={field.listVisible ?? false} disabled={!editable} label="列表显示" onChange={(checked) => updateField(field.__index, { listVisible: checked })} /><CheckboxField checked={field.formVisible ?? false} disabled={!editable} label="表单显示" onChange={(checked) => updateField(field.__index, { formVisible: checked })} /><CheckboxField checked={field.key ?? false} disabled={!editable} label="自然键" onChange={(checked) => updateField(field.__index, { key: checked })} /><CheckboxField checked={field.serialized ?? false} disabled={!editable} label="JSON 序列化" onChange={(checked) => updateField(field.__index, { serialized: checked })} /><label className="field-advanced-wide">备注<Input aria-label="字段备注" disabled={!editable} onChange={(event) => updateField(field.__index, { remark: event.target.value || null })} value={field.remark ?? ''} /></label></div></Disclosure>{editable && <CatalogIconAction elementKey="studio.library.model.field.delete" onClick={() => setDraft({ ...draft, fields: (draft.fields ?? []).filter((_, index) => index !== field.__index) })} variant="destructive" />}</div> },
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
