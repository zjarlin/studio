import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import type {
  DtoCommand,
  DtoCommandKind,
  DtoCommandSelectionMode,
  DtoCommandVisibility,
  DtoFieldCommand,
  DtoFieldCommandNullability,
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

import { fetchAllModels, fetchDtos, persistDto, removeDto } from './commands'
import { requireApiData } from '@/lib/http'

import { DtoAssistancePanel } from './dto-assistance-panel'
import { MetadataAssistantPanel } from './metadata-assistant-panel'

export function DtoWorkspace({ editable, feature }: Readonly<{
  editable: boolean
  feature: { id: number; name: string; featureCode: string }
}>) {
  const queryClient = useQueryClient()
  const queryKey = ['dtos', feature.id] as const
  const dtos = useQuery({ queryKey, queryFn: () => fetchDtos(feature.id) })
  const models = useQuery({ queryKey: ['all-models'], queryFn: fetchAllModels })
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
      await queryClient.invalidateQueries({ queryKey })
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

function DtoEditor({ editable, error, featureId, initial, models, onCancel, onDelete, onSave, pending }: Readonly<{
  editable: boolean
  error: Error | null
  featureId: number
  initial?: DtoCommand
  models: Array<{ modelCode: string; name: string; modelType?: string | null }>
  onCancel: () => void
  onDelete?: () => void
  onSave: (command: DtoCommand) => void
  pending: boolean
}>) {
  const [draft, setDraft] = useState<DtoCommand>(() => initial ? structuredClone(initial) : createDto(featureId))
  const [advancedError, setAdvancedError] = useState<string>()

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
          <Field data-disabled={!editable}><FieldLabel htmlFor="dto-source">来源模型代码</FieldLabel><Input disabled={!editable} id="dto-source" onChange={(event) => setDraft({ ...draft, sourceModelCode: event.target.value || null })} value={draft.sourceModelCode ?? ''} /></Field>
        </div>
        <Field data-disabled={!editable}><FieldLabel htmlFor="dto-description">说明</FieldLabel><Textarea disabled={!editable} id="dto-description" onChange={(event) => setDraft({ ...draft, description: event.target.value })} value={draft.description ?? ''} /></Field>
      </FieldGroup>
      <div className="resource-section-heading"><strong>字段</strong>{editable && <CatalogAction elementKey="studio.library.dto.field.create" onClick={() => setDraft({ ...draft, fields: [...(draft.fields ?? []), createField((draft.fields ?? []).length)] })} />}</div>
      <DataTable
        ariaLabel="DTO 字段"
        columns={[
          { key: 'name', header: '名称', cell: (_, field) => <Input aria-label="DTO 字段名" disabled={!editable} onChange={(event) => updateField(field.__index, { name: event.target.value })} required value={field.name} /> },
          { key: 'sourcePath', header: '来源路径', cell: (_, field) => <Input aria-label="DTO 来源路径" disabled={!editable} onChange={(event) => updateField(field.__index, { sourcePath: event.target.value })} value={field.sourcePath ?? ''} /> },
          { key: 'kotlinType', header: 'Kotlin 类型 / Schema', cell: (_, field) => <DtoTypeInput disabled={!editable} field={field} onChange={(patch) => updateField(field.__index, patch)} /> },
          { key: 'nullability', header: '可空', cell: (_, field) => <SelectField ariaLabel="DTO 字段可空策略" disabled={!editable} onChange={(value) => updateField(field.__index, { nullability: value as DtoFieldCommandNullability })} options={Object.values(NullabilityModes).map((mode) => ({ value: mode, label: mode }))} value={field.nullability ?? NullabilityModes.INHERIT} /> },
          { key: 'description', header: '说明', cell: (_, field) => <Input aria-label="DTO 字段说明" disabled={!editable} onChange={(event) => updateField(field.__index, { description: event.target.value })} value={field.description ?? ''} /> },
          { key: 'validations', header: '校验 JSON', cell: (_, field) => <Input aria-label="DTO 字段校验" disabled={!editable} onChange={(event) => updateField(field.__index, { validations: parseJsonValue(event.target.value) as DtoFieldCommand['validations'] })} value={formatJson(field.validations)} /> },
          { key: '__index', header: '操作', cell: (_, field) => editable ? <CatalogIconAction elementKey="studio.library.dto.field.delete" onClick={() => setDraft({ ...draft, fields: (draft.fields ?? []).filter((_, index) => index !== field.__index) })} variant="destructive" /> : null },
        ]}
        data={(draft.fields ?? []).map((field, __index) => ({ ...field, __index }))}
        emptyText="尚未配置字段"
        getRowId={(field) => String(field.__index)}
      />
      <DtoAssistancePanel draft={draft} />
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

function DtoTypeInput({ disabled, field, onChange }: Readonly<{ disabled: boolean; field: DtoFieldCommand; onChange: (patch: Partial<DtoFieldCommand>) => void }>) {
  const source = field.schema ? JSON.stringify(field.schema, null, 2) : field.kotlinType?.qualifiedName ?? 'kotlin.String'
  const [text, setText] = useState(source)
  const [error, setError] = useState('')
  useEffect(() => setText(source), [source])
  function commit(): void {
    const value = text.trim()
    if (!value) return
    if (!value.startsWith('{')) {
      setError('')
      onChange({ kotlinType: { ...(field.kotlinType ?? {}), qualifiedName: value }, schema: undefined })
      return
    }
    try {
      const schema: unknown = JSON.parse(value)
      if (!schema || typeof schema !== 'object' || Array.isArray(schema)) throw new Error('Schema 必须是 JSON 对象')
      setError('')
      onChange({ kotlinType: undefined, schema: schema as DtoFieldCommand['schema'] })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Schema JSON 无效')
    }
  }
  return <label className="dto-type-input"><Textarea aria-label="DTO Kotlin 类型或 API Schema JSON" disabled={disabled} onBlur={commit} onChange={(event) => setText(event.target.value)} rows={field.schema ? 5 : 1} value={text} />{error && <small className="form-error">{error}</small>}</label>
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
    fields: [createField(0)],
    annotations: [],
    superTypes: [],
    status: 1,
    version: 1,
    description: '',
  }
}

function createField(index: number): DtoFieldCommand {
  return { name: `field${index + 1}`, sourcePath: `field${index + 1}`, description: '', nullability: NullabilityModes.INHERIT, kotlinType: { qualifiedName: 'kotlin.String' }, validations: [], annotations: [] }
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
