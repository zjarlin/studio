import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type {
  ConstantCommand,
  ConstantItemCommand,
  ConstantView,
  LibraryFeatureView,
} from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { ConfirmDialog } from '@/components/composed/confirm-dialog/confirm-dialog'
import { DataTable } from '@/components/composed/data-table/data-table'
import { QueryState } from '@/components/composed/query-state/query-state'
import { SelectField } from '@/components/composed/select-field/select-field'
import { StructuredOutputAction } from '@/components/composed/structured-output-action/structured-output-action'
import { StructuredOutputSettings } from '@/components/composed/structured-output-action/structured-output-settings'
import { Field, FieldError, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

import { fetchConstants, persistConstant, removeConstant } from './commands'
import {
  applyConstantCompletion,
  canCompleteConstant,
  constantCompletionInput,
} from './constant-completion'

type LibraryFeature = NonNullable<LibraryFeatureView>
type ConstantGroup = NonNullable<ConstantView>

const CONSTANT_TYPES = ['BOOLEAN', 'INT', 'LONG', 'STRING'] as const

export function ConstantWorkspace({ editable, feature }: Readonly<{
  editable: boolean
  feature: LibraryFeature
}>) {
  const queryClient = useQueryClient()
  const queryKey = ['constants', feature.id] as const
  const constants = useQuery({
    queryKey,
    queryFn: () => fetchConstants(feature.id),
  })
  const [selectedId, setSelectedId] = useState<number>()
  const [creating, setCreating] = useState(false)
  const selected: ConstantGroup | undefined = creating
    ? undefined
    : constants.data?.find((group) => group.id === selectedId) ?? constants.data?.[0]
  const save = useMutation({
    mutationFn: persistConstant,
    onSuccess: async (saved) => {
      setCreating(false)
      setSelectedId(saved.id)
      await queryClient.invalidateQueries({ queryKey })
    },
  })
  const remove = useMutation({
    mutationFn: removeConstant,
    onSuccess: async () => {
      setSelectedId(undefined)
      await queryClient.invalidateQueries({ queryKey })
    },
  })

  return (
    <section aria-label={`${feature.name}常量`} className="constant-workspace">
      <div className="constant-toolbar">
        <div>
          <strong>常量</strong>
          <span>{constants.data?.length ?? 0} 组</span>
        </div>
        <div className="constant-toolbar-actions">
          {editable ? <StructuredOutputSettings agentCode="constantItemCompletion" /> : null}
          <CatalogAction
            disabled={!editable}
            elementKey="studio.library.constant.create"
            onClick={() => setCreating(true)}
          />
        </div>
      </div>
      <QueryState error={constants.error} pending={constants.isPending}>
        <div className="constant-layout">
          <div className="constant-index">
            <DataTable
              ariaLabel={`${feature.name}常量组`}
              columns={[
                { key: 'objectName', header: '对象' },
                { key: 'groupCode', header: '代码' },
                { key: 'constants', header: '常量', cell: (value) => `${(value as ConstantItemCommand[] | undefined)?.length ?? 0} 项` },
              ]}
              data={constants.data ?? []}
              emptyText="尚未创建常量组"
              getRowId={(group) => String(group.id)}
              onRowClick={(group) => {
                setCreating(false)
                setSelectedId(group.id)
              }}
              selectedRowId={selected ? String(selected.id) : undefined}
            />
          </div>
          {(selected || creating) ? (
            <ConstantEditor
              editable={editable}
              error={save.error ?? remove.error}
                    feature={feature}
              groupCount={constants.data?.length ?? 0}
              initial={selected}
              key={selected?.id ?? (creating ? 'new' : 'empty')}
              onCancel={() => setCreating(false)}
              onDelete={selected ? () => remove.mutate(selected.id) : undefined}
              onSave={(command) => save.mutate(command)}
              pending={save.isPending || remove.isPending}
            />
          ) : <div className="empty-state">新建常量组后维护常量项</div>}
        </div>
      </QueryState>
    </section>
  )
}

function ConstantEditor({ editable, error, feature, groupCount, initial, onCancel, onDelete, onSave, pending }: Readonly<{
  editable: boolean
  error: Error | null
  feature: LibraryFeature
  groupCount: number
  initial?: ConstantGroup
  onCancel: () => void
  onDelete?: () => void
  onSave: (command: ConstantCommand) => void
  pending: boolean
}>) {
  const [draft, setDraft] = useState<ConstantCommand>(() => initial ? {
    id: initial.id,
    featureId: initial.featureId,
    groupCode: initial.groupCode,
    objectName: initial.objectName,
    description: initial.description,
    status: 1,
    constants: initial.constants ?? [],
  } : createConstantDraft(feature, groupCount))
  const [completionError, setCompletionError] = useState<string>()

  function updateItem(index: number, update: Partial<ConstantItemCommand>) {
    setDraft({
      ...draft,
      constants: draft.constants.map((item, itemIndex) => itemIndex === index ? { ...item, ...update } : item),
    })
  }

  function completeItem(index: number, output: Parameters<typeof applyConstantCompletion>[1]) {
    const current = draft.constants[index]
    if (!current) return
    updateItem(index, applyConstantCompletion(current, output))
    setCompletionError(undefined)
  }

  return (
    <form className="constant-editor" onSubmit={(event) => {
      event.preventDefault()
      onSave({
        ...draft,
        groupCode: draft.groupCode.trim(),
        objectName: draft.objectName.trim(),
        description: draft.description.trim(),
        constants: draft.constants.map((item) => ({
          ...item,
          name: item.name.trim(),
          value: item.value.trim(),
          description: item.description.trim(),
        })),
      })
    }}>
      <FieldGroup>
        <div className="metadata-form-grid">
          <Field data-disabled={!editable}>
            <FieldLabel htmlFor="constant-object-name">对象名</FieldLabel>
            <Input
              disabled={!editable}
              id="constant-object-name"
              onChange={(event) => setDraft({ ...draft, objectName: event.target.value })}
              pattern="[A-Z][A-Za-z0-9_]*"
              required
              value={draft.objectName}
            />
          </Field>
          <Field data-disabled={!editable}>
            <FieldLabel htmlFor="constant-group-code">组代码</FieldLabel>
            <Input
              disabled={!editable}
              id="constant-group-code"
              onChange={(event) => setDraft({ ...draft, groupCode: event.target.value })}
              pattern="[a-z][A-Za-z0-9]*"
              required
              value={draft.groupCode}
            />
          </Field>
        </div>
        <Field data-disabled={!editable}>
          <FieldLabel htmlFor="constant-description">说明</FieldLabel>
          <Input
            disabled={!editable}
            id="constant-description"
            onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            required
            value={draft.description}
          />
        </Field>
      </FieldGroup>
      <div className="constant-items-heading">
        <strong>常量项</strong>
        {editable && (
          <CatalogAction
            elementKey="studio.library.constant.item.create"
            onClick={() => setDraft({
              ...draft,
              constants: [...draft.constants, createConstantItem(draft.constants.length)],
            })}
          />
        )}
      </div>
      <DataTable
        ariaLabel="常量项"
        columns={[
          { key: 'name', header: '名称', width: '140px', cell: (_, item) => <Input aria-label="常量名" disabled={!editable} onChange={(event) => updateItem(item.__index, { name: event.target.value })} required value={item.name} /> },
          { key: 'type', header: '类型', width: '120px', cell: (_, item) => <SelectField ariaLabel="常量类型" disabled={!editable} onChange={(value) => updateItem(item.__index, { type: value })} options={CONSTANT_TYPES.map((type) => ({ value: type, label: type }))} value={item.type} /> },
          { key: 'value', header: '值', width: '140px', cell: (_, item) => item.type === 'BOOLEAN' ? <SelectField ariaLabel="常量值" disabled={!editable} onChange={(value) => updateItem(item.__index, { value })} options={[{ value: 'true', label: 'true' }, { value: 'false', label: 'false' }]} value={item.value} /> : <Input aria-label="常量值" disabled={!editable} onChange={(event) => updateItem(item.__index, { value: event.target.value })} required value={item.value} /> },
          { key: 'description', header: '注释', width: '180px', cell: (_, item) => <Input aria-label="常量注释" disabled={!editable} onChange={(event) => updateItem(item.__index, { description: event.target.value })} required value={item.description} /> },
          { key: 'id', header: '操作', width: '76px', cell: (_, item) => editable ? <div className="constant-item-actions"><StructuredOutputAction agentCode="constantItemCompletion" disabled={!canCompleteConstant(item)} input={constantCompletionInput(feature, draft, item)} label={canCompleteConstant(item) ? 'AI 补全常量' : '先填写名称、值或注释'} onError={setCompletionError} onGenerated={(output) => completeItem(item.__index, output)} /><CatalogIconAction elementKey="studio.library.constant.item.delete" onClick={() => setDraft({ ...draft, constants: draft.constants.filter((_, index) => index !== item.__index) })} variant="destructive" /></div> : null },
        ]}
        data={draft.constants.map((item, __index) => ({ ...item, __index }))}
        emptyText="没有常量项"
        getRowId={(item) => String(item.id ?? item.__index)}
      />
      <FieldError>{completionError ?? error?.message}</FieldError>
      {editable && (
        <footer className="metadata-form-actions">
          {!initial && <CatalogAction elementKey="studio.library.constant.cancel" onClick={onCancel} variant="ghost" />}
          {onDelete && <ConfirmDialog description={`此操作会删除常量组「${draft.objectName}」及其常量项。`} onConfirm={onDelete} title="删除常量组"><CatalogAction disabled={pending} elementKey="studio.library.constant.delete" variant="destructive" /></ConfirmDialog>}
          <CatalogAction
            disabled={pending || !draft.groupCode.trim() || !draft.objectName.trim() || !draft.description.trim()}
            elementKey="studio.library.constant.save"
            type="submit"
            variant="primary"
          />
        </footer>
      )}
    </form>
  )
}

function createConstantDraft(feature: LibraryFeature, groupCount: number): ConstantCommand {
  const baseName = feature.featureCode
    .split(/[._-]/)
    .filter(Boolean)
    .map((segment) => `${segment.charAt(0).toUpperCase()}${segment.slice(1)}`)
    .join('') || 'Feature'
  const suffix = groupCount ? String(groupCount + 1) : ''
  return {
    featureId: feature.id,
    groupCode: `${baseName.charAt(0).toLowerCase()}${baseName.slice(1)}Constants${suffix}`,
    objectName: `${baseName}Constants${suffix}`,
    description: `${feature.name}常量`,
    status: 1,
    constants: [createConstantItem(0)],
  }
}

function createConstantItem(index: number): ConstantItemCommand {
  return {
    name: `ITEM_${index + 1}`,
    type: 'STRING',
    value: '',
    description: '',
  }
}
