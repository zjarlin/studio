import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type {
  DtoCommand,
  DtoCommandKind,
  DtoCommandSelectionMode,
  DtoCommandVisibility,
  DtoFieldCommand,
  DtoFieldCommandNullability,
  LsiValidationRuleMetadata,
  ModelCommand,
} from '@generated/openapi/models'
import { downloadDto, previewDto } from '@generated/openapi/client'
import {
  DtoCommandKind as DtoKinds,
  DtoCommandSelectionMode as SelectionModes,
  DtoCommandVisibility as VisibilityModes,
  DtoFieldCommandNullability as NullabilityModes,
} from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { DataTable } from '@/components/composed/data-table/data-table'
import { Disclosure } from '@/components/composed/disclosure/disclosure'
import { QueryState } from '@/components/composed/query-state/query-state'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Button } from '@platform/ui/components/generated/shadcn/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Textarea } from '@platform/ui/components/generated/shadcn/textarea'

import { fetchAllDtos, fetchAllModels, fetchDtoValidationRules, fetchDtos, persistDto, removeDto } from './commands'
import { requireApiData } from '@/lib/http'

import { DtoAssistancePanel } from './dto-assistance-panel'
import { MetadataAssistantPanel } from './metadata-assistant-panel'
import { ApiSchemaEditor } from './api-schema-editor'
import { apiSchemaForKind, buildApiSchemaTypeOptions, type ApiSchemaTypeOption } from './api-schema'
import { ValidationRuleEditor } from './validation-rule-editor'

export function DtoWorkspace({ editable, feature }: Readonly<{
  editable: boolean
  feature: { id: number; name: string; featureCode: string }
}>) {
  const queryClient = useQueryClient()
  const queryKey = ['dtos', feature.id] as const
  const dtos = useQuery({ queryKey, queryFn: () => fetchDtos(feature.id) })
  const allDtos = useQuery({ queryKey: ['all-dtos'], queryFn: fetchAllDtos })
  const models = useQuery({ queryKey: ['all-models'], queryFn: fetchAllModels })
  const validationRules = useQuery({ queryKey: ['dto-validation-rules'], queryFn: fetchDtoValidationRules })
  const [selectedId, setSelectedId] = useState<number>()
  const [creating, setCreating] = useState(false)
  const selected = creating ? undefined : dtos.data?.find((dto) => dto.id === selectedId) ?? dtos.data?.[0]
  const preview = useQuery({
    queryKey: ['dto-preview', selected?.id],
    enabled: selected?.id != null,
    queryFn: async () => requireApiData(await previewDto({ id: selected!.id as number }), 'DTO 预览响应缺少 data'),
  })
  const save = useMutation({
    mutationFn: persistDto,
    onSuccess: async () => {
      setCreating(false)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries({ queryKey: ['all-dtos'] }),
      ])
    },
  })
  const remove = useMutation({
    mutationFn: removeDto,
    onSuccess: async () => {
      setSelectedId(undefined)
      await queryClient.invalidateQueries({ queryKey })
    },
  })

  return (
    <section aria-label={`${feature.name} DTO`} className="metadata-resource-workspace">
      <header className="constant-toolbar">
        <div><strong>DTO</strong><span>{dtos.data?.length ?? 0} 个</span></div>
        <CatalogAction disabled={!editable} elementKey="studio.library.dto.create" onClick={() => setCreating(true)} />
      </header>
      <QueryState error={dtos.error} pending={dtos.isPending}>
        <div className="resource-layout">
          <div className="resource-index">
            <DataTable
              ariaLabel={`${feature.name} DTO`}
              columns={[
                { key: 'name', header: '名称' },
                { key: 'dtoCode', header: '代码' },
                { key: 'kind', header: '用途' },
              ]}
              data={dtos.data ?? []}
              emptyText="尚未创建 DTO"
              getRowId={(dto) => String(dto.id ?? dto.dtoCode)}
              onRowClick={(dto) => {
                setCreating(false)
                if (dto.id != null) setSelectedId(dto.id)
              }}
              selectedRowId={selected?.id == null ? undefined : String(selected.id)}
            />
          </div>
          {(selected || creating) ? (
            <DtoEditor
              editable={editable}
              error={save.error ?? remove.error}
              featureId={feature.id}
              initial={selected}
              models={models.data ?? []}
              schemaTypes={buildApiSchemaTypeOptions(models.data ?? [], allDtos.data ?? dtos.data ?? [])}
              validationRules={validationRules.data ?? []}
              validationRulesError={validationRules.error}
              key={selected?.id ?? (creating ? 'new' : 'empty')}
              onCancel={() => setCreating(false)}
              onDelete={selected?.id != null ? () => remove.mutate(selected.id as number) : undefined}
              onSave={(command) => save.mutate(command)}
              pending={save.isPending || remove.isPending}
            />
          ) : <div className="empty-state">新建 DTO 后配置输出字段</div>}
        </div>
        {selected?.id != null && <div className="preview-panel">
        <div className="resource-section-heading"><strong>生成结果</strong><Button className="text-action" disabled={preview.isPending} onClick={() => downloadGeneratedDto(selected.id as number)} size="sm" type="button" variant="link">下载 ZIP</Button></div>
          {preview.error && <p className="form-error">{preview.error.message}</p>}
          {preview.data?.files.map((file) => <Disclosure key={file.filePath} label={file.filePath}><pre>{file.content}</pre></Disclosure>)}
        </div>}
      </QueryState>
    </section>
  )
}

async function downloadGeneratedDto(id: number): Promise<void> {
  const blob = await downloadDto({ id })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `dto-${id}.zip`
  anchor.click()
  URL.revokeObjectURL(url)
}

function DtoEditor({ editable, error, featureId, initial, models, onCancel, onDelete, onSave, pending, schemaTypes, validationRules, validationRulesError }: Readonly<{
  editable: boolean
  error: Error | null
  featureId: number
  initial?: DtoCommand
  models: ModelCommand[]
  onCancel: () => void
  onDelete?: () => void
  onSave: (command: DtoCommand) => void
  pending: boolean
  schemaTypes: ApiSchemaTypeOption[]
  validationRules: LsiValidationRuleMetadata[]
  validationRulesError?: Error | null
}>) {
  const [draft, setDraft] = useState<DtoCommand>(() => initial ? structuredClone(initial) : createDto(featureId))
  const [advancedError, setAdvancedError] = useState<string>()
  const [selectedFieldIndex, setSelectedFieldIndex] = useState(0)
  const selectedField = draft.fields?.[selectedFieldIndex]

  function updateField(index: number, patch: Partial<DtoFieldCommand>) {
    setDraft({ ...draft, fields: (draft.fields ?? []).map((field, fieldIndex) => fieldIndex === index ? { ...field, ...patch } : field) })
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try {
      const excludedPaths = parseJsonArray<string>(draft.excludedPaths)
      setAdvancedError(undefined)
      onSave({
        ...draft,
        dtoCode: draft.dtoCode.trim(),
        name: draft.name.trim(),
        className: draft.className.trim(),
        packageName: draft.packageName?.trim(),
        sourceModelCode: draft.sourceModelCode?.trim() || null,
        description: draft.description?.trim() || null,
        excludedPaths,
      })
    } catch (cause) {
      setAdvancedError(cause instanceof Error ? cause.message : '排除路径 JSON 无效')
    }
  }

  return (
    <form className="metadata-form" onSubmit={submit}>
      <FieldGroup>
        <div className="metadata-form-grid">
          <Field data-disabled={!editable}><FieldLabel htmlFor="dto-name">名称</FieldLabel><Input disabled={!editable} id="dto-name" onChange={(event) => setDraft({ ...draft, name: event.target.value })} required value={draft.name} /></Field>
          <Field data-disabled={!editable}><FieldLabel htmlFor="dto-code">代码</FieldLabel><Input disabled={!editable} id="dto-code" onChange={(event) => setDraft({ ...draft, dtoCode: event.target.value })} pattern="[a-z][A-Za-z0-9_.-]*" required value={draft.dtoCode} /></Field>
          <Field data-disabled={!editable}><FieldLabel htmlFor="dto-class">类名</FieldLabel><Input disabled={!editable} id="dto-class" onChange={(event) => setDraft({ ...draft, className: event.target.value })} required value={draft.className} /></Field>
          <Field data-disabled={!editable}><FieldLabel htmlFor="dto-package">包名</FieldLabel><Input disabled={!editable} id="dto-package" onChange={(event) => setDraft({ ...draft, packageName: event.target.value })} required value={draft.packageName ?? ''} /></Field>
        </div>
        <div className="metadata-form-grid">
          <Field data-disabled={!editable}><FieldLabel htmlFor="dto-kind">用途</FieldLabel><SelectField ariaLabel="DTO 用途" disabled={!editable} onChange={(value) => setDraft({ ...draft, kind: value as DtoCommandKind })} options={Object.values(DtoKinds).map((kind) => ({ value: kind, label: kind }))} value={draft.kind} /></Field>
          <Field data-disabled={!editable}><FieldLabel htmlFor="dto-visibility">可见性</FieldLabel><SelectField ariaLabel="DTO 可见性" disabled={!editable} onChange={(value) => setDraft({ ...draft, visibility: value as DtoCommandVisibility })} options={Object.values(VisibilityModes).map((mode) => ({ value: mode, label: mode }))} value={draft.visibility ?? VisibilityModes.PUBLIC} /></Field>
          <Field data-disabled={!editable}><FieldLabel htmlFor="dto-selection">字段策略</FieldLabel><SelectField ariaLabel="DTO 字段策略" disabled={!editable} onChange={(value) => setDraft({ ...draft, selectionMode: value as DtoCommandSelectionMode })} options={Object.values(SelectionModes).map((mode) => ({ value: mode, label: mode }))} value={draft.selectionMode ?? SelectionModes.EXPLICIT} /></Field>
          <Field data-disabled={!editable}><FieldLabel htmlFor="dto-source">来源模型</FieldLabel><SelectField ariaLabel="DTO 来源模型" disabled={!editable} onChange={(sourceModelCode) => setDraft({ ...draft, sourceModelCode: sourceModelCode || null })} options={[{ value: '', label: '独立 DTO' }, ...models.map((model) => ({ value: model.modelCode, label: model.name || model.className }))]} value={draft.sourceModelCode ?? ''} /></Field>
        </div>
        <Field data-disabled={!editable}><FieldLabel htmlFor="dto-description">说明</FieldLabel><Textarea disabled={!editable} id="dto-description" onChange={(event) => setDraft({ ...draft, description: event.target.value })} value={draft.description ?? ''} /></Field>
      </FieldGroup>
      <div className="resource-section-heading"><strong>字段</strong>{editable && <CatalogAction elementKey="studio.library.dto.field.create" onClick={() => {
        const fields = draft.fields ?? []
        setDraft({ ...draft, fields: [...fields, createField(fields.length, !draft.sourceModelCode && draft.kind !== DtoKinds.STRUCTURE)] })
        setSelectedFieldIndex(fields.length)
      }} />}</div>
      <div className="dto-field-table"><DataTable
        ariaLabel="DTO 字段"
        columns={[
          { key: 'name', header: '名称', cell: (_, field) => <Input aria-label="DTO 字段名" disabled={!editable} onChange={(event) => updateField(field.__index, { name: event.target.value })} required value={field.name} /> },
          { key: 'sourcePath', header: '来源路径', cell: (_, field) => <Input aria-label="DTO 来源路径" disabled={!editable} onChange={(event) => updateField(field.__index, { sourcePath: event.target.value })} value={field.sourcePath ?? ''} /> },
          { key: 'typeSummary', header: '类型' },
          { key: 'nullability', header: '可空', cell: (_, field) => <SelectField ariaLabel="DTO 字段可空策略" disabled={!editable} onChange={(value) => updateField(field.__index, { nullability: value as DtoFieldCommandNullability })} options={Object.values(NullabilityModes).map((mode) => ({ value: mode, label: mode }))} value={field.nullability ?? NullabilityModes.INHERIT} /> },
          { key: 'description', header: '说明', cell: (_, field) => <Input aria-label="DTO 字段说明" disabled={!editable} onChange={(event) => updateField(field.__index, { description: event.target.value })} value={field.description ?? ''} /> },
          { key: 'validationSummary', header: '校验' },
          { key: '__index', header: '操作', cell: (_, field) => editable ? <CatalogIconAction elementKey="studio.library.dto.field.delete" onClick={(event) => {
            event.stopPropagation()
            setDraft({ ...draft, fields: (draft.fields ?? []).filter((_, index) => index !== field.__index) })
            setSelectedFieldIndex((current) => Math.max(0, current > field.__index ? current - 1 : Math.min(current, (draft.fields?.length ?? 1) - 2)))
          }} variant="destructive" /> : null },
        ]}
        data={(draft.fields ?? []).map((field, __index) => ({ ...field, __index, typeSummary: dtoFieldTypeSummary(field), validationSummary: `${field.validations?.length ?? 0} 项` }))}
        emptyText="尚未配置字段"
        getRowId={(field) => String(field.__index)}
        onRowClick={(field) => setSelectedFieldIndex(field.__index)}
        selectedRowId={selectedField ? String(selectedFieldIndex) : undefined}
      /></div>
      {selectedField && <section className="dto-field-detail">
        <header className="resource-section-heading"><div><strong>{selectedField.name || `字段 ${selectedFieldIndex + 1}`}</strong><span>类型与校验</span></div></header>
        <DtoTypeEditor disabled={!editable} field={selectedField} onChange={(patch) => updateField(selectedFieldIndex, patch)} typeOptions={schemaTypes} />
        <header className="resource-section-heading"><strong>校验规则</strong><span>{selectedField.validations?.length ?? 0} 项</span></header>
        <ValidationRuleEditor disabled={!editable} dto={draft} field={selectedField} models={models} onChange={(validations) => updateField(selectedFieldIndex, { validations })} rules={validationRules} />
      </section>}
      <DtoAssistancePanel draft={draft} rules={validationRules} rulesError={validationRulesError} />
      {editable && <MetadataAssistantPanel draft={draft as unknown as Record<string, unknown>} onApply={(value) => setDraft({ ...draft, ...value } as DtoCommand)} relatedModels={models} scope="dto" />}
      <Field data-disabled={!editable}><FieldLabel htmlFor="dto-excluded">排除路径 JSON</FieldLabel><Textarea disabled={!editable} id="dto-excluded" onChange={(event) => setDraft({ ...draft, excludedPaths: parseJsonValue(event.target.value) as string[] })} value={formatJson(draft.excludedPaths)} /></Field>
      {(advancedError || error) && <FieldError>{advancedError ?? error?.message}</FieldError>}
      {editable && <footer className="metadata-form-actions">
        {!initial && <CatalogAction elementKey="studio.library.dto.cancel" onClick={onCancel} variant="ghost" />}
        {onDelete && <CatalogAction disabled={pending} elementKey="studio.library.dto.delete" onClick={onDelete} variant="destructive" />}
        <CatalogAction disabled={pending} elementKey="studio.library.dto.save" type="submit" variant="primary" />
      </footer>}
    </form>
  )
}

function DtoTypeEditor({ disabled, field, onChange, typeOptions }: Readonly<{
  disabled: boolean
  field: DtoFieldCommand
  onChange: (patch: Partial<DtoFieldCommand>) => void
  typeOptions: ApiSchemaTypeOption[]
}>) {
  const mode = field.schema ? 'schema' : 'kotlin'
  return <div className="dto-type-editor">
    <Field data-disabled={disabled}>
      <FieldLabel>类型来源</FieldLabel>
      <SelectField ariaLabel="DTO 字段类型来源" disabled={disabled} onChange={(next) => onChange(next === 'schema'
        ? { schema: apiSchemaForKind('string'), kotlinType: undefined }
        : { kotlinType: { qualifiedName: 'kotlin.String' }, schema: undefined })} options={[{ value: 'schema', label: 'API Schema' }, { value: 'kotlin', label: 'Kotlin 类型' }]} value={mode} />
    </Field>
    {field.schema
      ? <ApiSchemaEditor disabled={disabled} onChange={(schema) => onChange({ schema })} typeOptions={typeOptions} value={field.schema} />
      : <Field data-disabled={disabled}><FieldLabel>Kotlin 类型</FieldLabel><Input aria-label="DTO Kotlin 类型" disabled={disabled} onChange={(event) => onChange({ kotlinType: { ...(field.kotlinType ?? {}), qualifiedName: event.target.value } })} value={field.kotlinType?.qualifiedName ?? 'kotlin.String'} /></Field>}
  </div>
}

function dtoFieldTypeSummary(field: DtoFieldCommand): string {
  if (!field.schema) return field.kotlinType?.qualifiedName ?? 'Kotlin 类型'
  if (field.schema.typeRef) return field.schema.typeRef.modelCode ? '实体引用' : 'DTO 引用'
  if (field.schema.oneOf?.length) return '联合类型'
  if (field.schema.type === 'array') return '列表'
  if (field.schema.type === 'object') return '对象'
  return [field.schema.type ?? 'string', field.schema.format].filter(Boolean).join(' / ')
}

function createDto(featureId: number): DtoCommand {
  return {
    featureId,
    dtoCode: 'newDto',
    name: '新 DTO',
    packageName: '',
    className: 'NewDto',
    kind: DtoKinds.OUTPUT,
    visibility: VisibilityModes.PUBLIC,
    sourceModelCode: null,
    selectionMode: SelectionModes.EXPLICIT,
    excludedPaths: [],
    fields: [createField(0, true)],
    annotations: [],
    superTypes: [],
    status: 1,
    version: 1,
    description: '',
  }
}

function createField(index: number, useApiSchema = false): DtoFieldCommand {
  return {
    name: `field${index + 1}`,
    sourcePath: `field${index + 1}`,
    description: '',
    nullability: NullabilityModes.INHERIT,
    ...(useApiSchema ? { schema: apiSchemaForKind('string') } : { kotlinType: { qualifiedName: 'kotlin.String' } }),
    validations: [],
    annotations: [],
  }
}

function parseJsonArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[]
  if (typeof value !== 'string' || !value.trim()) return []
  const parsed: unknown = JSON.parse(value)
  if (!Array.isArray(parsed)) throw new Error('排除路径必须是数组 JSON')
  return parsed as T[]
}

function parseJsonValue(value: string): unknown {
  try { return value.trim() ? JSON.parse(value) : [] } catch { return value }
}

function formatJson(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value ?? [], null, 2)
}
