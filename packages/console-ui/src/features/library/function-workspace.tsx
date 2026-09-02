import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { FunctionDefinitionCommand, FunctionDefinitionView, LibraryFeatureView } from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { ConfirmDialog } from '@/components/composed/confirm-dialog/confirm-dialog'
import { DataTable } from '@/components/composed/data-table/data-table'
import { QueryState } from '@/components/composed/query-state/query-state'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Field, FieldError, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Textarea } from '@platform/ui/components/generated/shadcn/textarea'

import { fetchFunctions, persistFunction, removeFunction } from './commands'

type LibraryFeature = NonNullable<LibraryFeatureView>
type FunctionDefinition = NonNullable<FunctionDefinitionView>

export function FunctionWorkspace({ editable, feature }: Readonly<{ editable: boolean; feature: LibraryFeature }>) {
  const queryClient = useQueryClient()
  const functions = useQuery({ queryKey: ['functions', feature.id], queryFn: () => fetchFunctions(feature.id) })
  const [selectedId, setSelectedId] = useState<number>()
  const [creating, setCreating] = useState(false)
  const selected = creating ? undefined : functions.data?.find((item) => item.id === selectedId) ?? functions.data?.[0]
  const save = useMutation({
    mutationFn: persistFunction,
    onSuccess: async (item) => {
      setCreating(false)
      setSelectedId(item.id)
      await queryClient.invalidateQueries({ queryKey: ['functions', feature.id] })
    },
  })
  const remove = useMutation({
    mutationFn: removeFunction,
    onSuccess: async () => {
      setSelectedId(undefined)
      await queryClient.invalidateQueries({ queryKey: ['functions', feature.id] })
    },
  })

  return (
    <section aria-label={`${feature.name}函数`} className="constant-workspace">
      <div className="constant-toolbar">
        <div><strong>函数</strong><span>{functions.data?.length ?? 0} 个</span></div>
        <CatalogAction disabled={!editable} elementKey="studio.library.function.create" onClick={() => setCreating(true)} />
      </div>
      <QueryState error={functions.error} pending={functions.isPending}>
        <div className="constant-layout">
          <div className="constant-index">
            <DataTable
              ariaLabel={`${feature.name}函数`}
              columns={[
                { key: 'name', header: '名称' },
                { key: 'functionCode', header: '代码' },
                { key: 'language', header: '语言' },
              ]}
              data={functions.data ?? []}
              emptyText="当前功能暂无函数"
              getRowId={(item) => String(item.id)}
              onRowClick={(item) => {
                setCreating(false)
                setSelectedId(item.id)
              }}
              selectedRowId={selected ? String(selected.id) : undefined}
            />
          </div>
          {(selected || creating) ? <FunctionEditor editable={editable} error={save.error ?? remove.error} featureId={feature.id} initial={selected} key={selected?.id ?? (creating ? 'new' : 'empty')} onCancel={() => setCreating(false)} onDelete={selected ? () => remove.mutate(selected.id) : undefined} onSave={(command) => save.mutate(command)} pending={save.isPending || remove.isPending} /> : <div className="empty-state">新建函数后定义参数、依赖和脚本</div>}
        </div>
      </QueryState>
    </section>
  )
}

function FunctionEditor({ editable, error, featureId, initial, onCancel, onDelete, onSave, pending }: Readonly<{ editable: boolean; error: Error | null; featureId: number; initial?: FunctionDefinition; onCancel: () => void; onDelete?: () => void; onSave: (command: FunctionDefinitionCommand) => void; pending: boolean }>) {
  const [draft, setDraft] = useState<FunctionDefinitionCommand>(() => initial ? {
    id: initial.id,
    featureId: initial.featureId,
    functionCode: initial.functionCode,
    name: initial.name,
    parameterNames: initial.parameterNames ?? [],
    dependencies: initial.dependencies ?? [],
    body: initial.body,
    language: initial.language,
    status: initial.status,
  } : { featureId, functionCode: 'feature.operation', name: '功能函数', parameterNames: [], dependencies: [], body: 'return input', language: 'JEXL', status: 1 })
  return (
    <form className="constant-editor" onSubmit={(event) => {
      event.preventDefault()
      onSave({ ...draft, functionCode: draft.functionCode.trim(), name: draft.name.trim(), parameterNames: draft.parameterNames?.map((value) => value.trim()).filter(Boolean), dependencies: draft.dependencies?.map((value) => value.trim()).filter(Boolean), body: draft.body.trim() })
    }}>
      <FieldGroup>
        <div className="metadata-form-grid">
          <Field data-disabled={!editable}><FieldLabel>函数代码</FieldLabel><Input disabled={!editable} onChange={(event) => setDraft({ ...draft, functionCode: event.target.value })} pattern="[a-z][A-Za-z0-9.]*" required value={draft.functionCode} /></Field>
          <Field data-disabled={!editable}><FieldLabel>名称</FieldLabel><Input disabled={!editable} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required value={draft.name} /></Field>
          <Field data-disabled={!editable}><FieldLabel>执行语言</FieldLabel><SelectField ariaLabel="函数执行语言" disabled={!editable} onChange={(language) => setDraft({ ...draft, language: language as NonNullable<FunctionDefinitionCommand['language']> })} options={[{ value: 'JEXL', label: 'JEXL' }, ...(initial?.language === 'GROOVY' ? [{ value: 'GROOVY', label: 'Groovy（兼容）' }] : [])]} value={draft.language ?? 'JEXL'} /></Field>
          <Field data-disabled={!editable}><FieldLabel>参数</FieldLabel><Input disabled={!editable} onChange={(event) => setDraft({ ...draft, parameterNames: splitCodes(event.target.value) })} placeholder="amount, rate" value={(draft.parameterNames ?? []).join(', ')} /></Field>
          <Field data-disabled={!editable}><FieldLabel>依赖函数</FieldLabel><Input disabled={!editable} onChange={(event) => setDraft({ ...draft, dependencies: splitCodes(event.target.value) })} placeholder="invoice.discount" value={(draft.dependencies ?? []).join(', ')} /></Field>
        </div>
        <Field data-disabled={!editable}><FieldLabel>{draft.language ?? 'JEXL'} 脚本</FieldLabel><Textarea className="function-editor" disabled={!editable} onChange={(event) => setDraft({ ...draft, body: event.target.value })} required value={draft.body} /></Field>
        <p className="form-hint">通过 input 读取参数；通过 functions.call('依赖函数', {'{'}'参数': 值{'}'}) 组合已声明依赖。</p>
        <FieldError>{error?.message}</FieldError>
      </FieldGroup>
      {editable && <footer className="metadata-form-actions">{!initial && <CatalogAction elementKey="studio.library.function.cancel" onClick={onCancel} variant="ghost" />}{onDelete && <ConfirmDialog description={`此操作会删除函数「${draft.name}」及其元数据。`} onConfirm={onDelete} title="删除函数"><CatalogAction disabled={pending} elementKey="studio.library.function.delete" variant="destructive" /></ConfirmDialog>}<CatalogAction disabled={pending || !draft.functionCode.trim() || !draft.name.trim() || !draft.body.trim()} elementKey="studio.library.function.save" type="submit" variant="primary" /></footer>}
    </form>
  )
}

function splitCodes(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean)
}
