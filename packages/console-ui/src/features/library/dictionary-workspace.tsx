import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import type { DictionaryCommand, DictionaryItemCommand, DictionaryView, LibraryFeatureView, ModelCommand } from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { ConfirmDialog } from '@/components/composed/confirm-dialog/confirm-dialog'
import { DataTable } from '@/components/composed/data-table/data-table'
import { QueryState } from '@/components/composed/query-state/query-state'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Checkbox } from '@platform/ui/components/generated/shadcn/checkbox'
import { Field, FieldError, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

import { fetchDictionaries, fetchDictionary, fetchModels, persistDictionary, removeDictionary } from './commands'

type LibraryFeature = NonNullable<LibraryFeatureView>
type Dictionary = NonNullable<DictionaryView>

export function DictionaryWorkspace({ editable, feature }: Readonly<{ editable: boolean; feature: LibraryFeature }>) {
  const queryClient = useQueryClient()
  const models = useQuery({ queryKey: ['models', feature.id], queryFn: () => fetchModels(feature.id) })
  const dictionaries = useQuery({ queryKey: ['dictionaries'], queryFn: () => fetchDictionaries() })
  const featureModelIds = useMemo(() => new Set((models.data ?? []).map((model) => model.id)), [models.data])
  const visible = (dictionaries.data ?? []).filter((dictionary) => featureModelIds.has(dictionary.ownerModelId))
  const [selectedId, setSelectedId] = useState<number>()
  const [creating, setCreating] = useState(false)
  const selectedSummary = creating ? undefined : visible.find((dictionary) => dictionary.id === selectedId) ?? visible[0]
  const detail = useQuery({
    queryKey: ['dictionary', selectedSummary?.id],
    queryFn: () => fetchDictionary(selectedSummary!.id),
    enabled: selectedSummary != null,
  })
  const selected = creating ? undefined : detail.data
  const save = useMutation({
    mutationFn: persistDictionary,
    onSuccess: async (saved) => {
      setCreating(false)
      setSelectedId(saved.id)
      queryClient.setQueryData(['dictionary', saved.id], saved)
      await queryClient.invalidateQueries({ queryKey: ['dictionaries'] })
    },
  })
  const remove = useMutation({
    mutationFn: removeDictionary,
    onSuccess: async (_, id) => {
      setSelectedId(undefined)
      queryClient.removeQueries({ queryKey: ['dictionary', id] })
      await queryClient.invalidateQueries({ queryKey: ['dictionaries'] })
    },
  })

  return (
    <section aria-label={`${feature.name}字典`} className="constant-workspace">
      <div className="constant-toolbar">
        <div><strong>字典</strong><span>{visible.length} 个</span></div>
        <CatalogAction disabled={!editable || !models.data?.length} elementKey="studio.library.dictionary.create" onClick={() => setCreating(true)} />
      </div>
      <QueryState
        error={models.error ?? dictionaries.error ?? detail.error}
        pending={models.isPending || dictionaries.isPending || (selectedSummary != null && detail.isPending)}
      >
        <div className="constant-layout">
          <div className="constant-index">
            <DataTable
              ariaLabel={`${feature.name}字典`}
              columns={[
                { key: 'name', header: '名称' },
                { key: 'dictionaryCode', header: '代码' },
                { key: 'generateEnum', header: '枚举', cell: (value) => value ? '生成' : '不生成' },
              ]}
              data={visible}
              emptyText="当前功能暂无字典"
              getRowId={(dictionary) => String(dictionary.id)}
              onRowClick={(dictionary) => {
                setCreating(false)
                setSelectedId(dictionary.id)
              }}
              selectedRowId={selectedSummary ? String(selectedSummary.id) : undefined}
            />
          </div>
          {(selected || creating) ? (
            <DictionaryEditor editable={editable} error={save.error ?? remove.error} models={models.data ?? []} initial={selected} key={selected?.id ?? (creating ? 'new' : 'empty')} onCancel={() => setCreating(false)} onDelete={selected ? () => remove.mutate(selected.id) : undefined} onSave={(command) => save.mutate(command)} pending={save.isPending || remove.isPending} />
          ) : <div className="empty-state">新建字典后维护字典项</div>}
        </div>
      </QueryState>
    </section>
  )
}

function DictionaryEditor({ editable, error, initial, models, onCancel, onDelete, onSave, pending }: Readonly<{
  editable: boolean
  error: Error | null
  initial?: Dictionary
  models: ModelCommand[]
  onCancel: () => void
  onDelete?: () => void
  onSave: (command: DictionaryCommand) => void
  pending: boolean
}>) {
  const firstModel = models.find((model) => model.id != null)
  const [draft, setDraft] = useState<DictionaryCommand>(() => initial ? {
    id: initial.id,
    ownerModelId: initial.ownerModelId,
    dictionaryCode: initial.dictionaryCode,
    name: initial.name,
    generateEnum: initial.generateEnum,
    enumClassName: initial.enumClassName,
    enumStorage: initial.enumStorage,
    status: 1,
    items: initial.items ?? [],
  } : createDictionaryDraft(firstModel))

  const updateItem = (index: number, update: Partial<DictionaryItemCommand>) => setDraft({
    ...draft,
    items: (draft.items ?? []).map((item, itemIndex) => itemIndex === index ? { ...item, ...update } : item),
  })

  return (
    <form className="constant-editor" onSubmit={(event) => {
      event.preventDefault()
      onSave({ ...draft, dictionaryCode: draft.dictionaryCode.trim(), name: draft.name.trim(), enumClassName: draft.enumClassName?.trim() || null, items: (draft.items ?? []).map((item, index) => ({ ...item, orderNo: index + 1, value: item.value.trim(), label: item.label.trim(), enumName: item.enumName?.trim() || null })) })
    }}>
      <FieldGroup>
        <div className="metadata-form-grid">
          <Field data-disabled={!editable}><FieldLabel>归属模型</FieldLabel><SelectField ariaLabel="字典归属模型" disabled={!editable} onChange={(value) => setDraft({ ...draft, ownerModelId: Number(value) })} options={models.filter((model) => model.id != null).map((model) => ({ value: String(model.id), label: `${model.name} (${model.modelCode})` }))} value={String(draft.ownerModelId)} /></Field>
          <Field data-disabled={!editable}><FieldLabel>字典代码</FieldLabel><Input disabled={!editable} onChange={(event) => setDraft({ ...draft, dictionaryCode: event.target.value })} pattern="[a-z][A-Za-z0-9_.-]*" required value={draft.dictionaryCode} /></Field>
          <Field data-disabled={!editable}><FieldLabel>名称</FieldLabel><Input disabled={!editable} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required value={draft.name} /></Field>
          <Field data-disabled={!editable}><FieldLabel>枚举类名</FieldLabel><Input disabled={!editable || !draft.generateEnum} onChange={(event) => setDraft({ ...draft, enumClassName: event.target.value || null })} value={draft.enumClassName ?? ''} /></Field>
        </div>
        <label className="checkbox-field"><Checkbox checked={draft.generateEnum} disabled={!editable} onCheckedChange={(checked) => setDraft({ ...draft, generateEnum: checked === true })} /><span>生成 Kotlin 枚举</span></label>
        {draft.generateEnum && <SelectField ariaLabel="枚举存储" disabled={!editable} onChange={(value) => setDraft({ ...draft, enumStorage: value as DictionaryCommand['enumStorage'] })} options={[{ value: 'NAME', label: '按名称存储' }, { value: 'ORDINAL', label: '按序号存储' }]} value={draft.enumStorage ?? 'NAME'} />}
      </FieldGroup>
      <div className="constant-items-heading"><strong>字典项</strong>{editable && <CatalogAction elementKey="studio.library.dictionary.item.create" onClick={() => setDraft({ ...draft, items: [...(draft.items ?? []), createDictionaryItem((draft.items ?? []).length)] })} />}</div>
      <DataTable ariaLabel="字典项" columns={[{ key: 'value', header: '值', cell: (_, item) => <Input aria-label="字典值" disabled={!editable} onChange={(event) => updateItem(item.__index, { value: event.target.value })} required value={item.value} /> }, { key: 'label', header: '标签', cell: (_, item) => <Input aria-label="字典标签" disabled={!editable} onChange={(event) => updateItem(item.__index, { label: event.target.value })} required value={item.label} /> }, { key: 'enumName', header: '枚举常量', cell: (_, item) => <Input aria-label="枚举常量名" disabled={!editable || !draft.generateEnum} onChange={(event) => updateItem(item.__index, { enumName: event.target.value || null })} value={item.enumName ?? ''} /> }, { key: 'id', header: '操作', cell: (_, item) => editable ? <CatalogIconAction elementKey="studio.library.dictionary.item.delete" onClick={() => setDraft({ ...draft, items: (draft.items ?? []).filter((_, index) => index !== item.__index) })} variant="destructive" /> : null }]} data={(draft.items ?? []).map((item, __index) => ({ ...item, __index }))} emptyText="没有字典项" getRowId={(item) => String(item.id ?? item.__index)} />
      <FieldError>{error?.message}</FieldError>
      {editable && <footer className="metadata-form-actions">{!initial && <CatalogAction elementKey="studio.library.dictionary.cancel" onClick={onCancel} variant="ghost" />}{onDelete && <ConfirmDialog description={`此操作会删除字典「${draft.name}」及其字典项。`} onConfirm={onDelete} title="删除字典"><CatalogAction disabled={pending} elementKey="studio.library.dictionary.delete" variant="destructive" /></ConfirmDialog>}<CatalogAction disabled={pending || !draft.dictionaryCode.trim() || !draft.name.trim()} elementKey="studio.library.dictionary.save" type="submit" variant="primary" /></footer>}
    </form>
  )
}

function createDictionaryDraft(model?: ModelCommand): DictionaryCommand {
  const code = model?.modelCode ?? 'model'
  return { ownerModelId: model?.id ?? 0, dictionaryCode: `${code}.status`, name: `${model?.name ?? '模型'}状态`, generateEnum: false, enumClassName: null, enumStorage: 'NAME', status: 1, items: [createDictionaryItem(0)] }
}

function createDictionaryItem(index: number): DictionaryItemCommand {
  return { orderNo: index + 1, value: String(index), label: `选项 ${index + 1}`, enumName: null, status: 1 }
}
