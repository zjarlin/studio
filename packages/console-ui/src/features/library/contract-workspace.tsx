import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type {
  ContractCommand,
  ContractView,
  CustomOperationCommand,
  FunctionDefinitionView,
  LibraryFeatureView,
} from '@generated/openapi/models'
import { downloadContract } from '@generated/openapi/client'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { CheckboxField } from '@/components/composed/checkbox-field/checkbox-field'
import { ConfirmDialog } from '@/components/composed/confirm-dialog/confirm-dialog'
import { DataTable } from '@/components/composed/data-table/data-table'
import { Disclosure } from '@/components/composed/disclosure/disclosure'
import { QueryState } from '@/components/composed/query-state/query-state'
import { Button } from '@platform/ui/components/generated/shadcn/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Textarea } from '@platform/ui/components/generated/shadcn/textarea'

import { CustomOperationEditor } from './custom-operation-editor'
import { fetchAllDtos, fetchAllModels, fetchContractPreview, fetchContracts, fetchFunctions, persistContract, removeContract } from './commands'
import { buildApiSchemaTypeOptions, type ApiSchemaTypeOption } from './api-schema'

type LibraryFeature = NonNullable<LibraryFeatureView>
type Contract = NonNullable<ContractView>

export function ContractWorkspace({ editable, feature }: Readonly<{
  editable: boolean
  feature: LibraryFeature
}>) {
  const queryClient = useQueryClient()
  const queryKey = ['contracts', feature.id] as const
  const contracts = useQuery({ queryKey, queryFn: () => fetchContracts(feature.id) })
  const functions = useQuery({ queryKey: ['functions', feature.id], queryFn: () => fetchFunctions(feature.id) })
  const models = useQuery({ queryKey: ['all-models'], queryFn: fetchAllModels })
  const dtos = useQuery({ queryKey: ['all-dtos'], queryFn: fetchAllDtos })
  const [selectedId, setSelectedId] = useState<number>()
  const [creating, setCreating] = useState(false)
  const selected = creating ? undefined : contracts.data?.find((item) => item.id === selectedId) ?? contracts.data?.[0]
  const preview = useQuery({
    queryKey: ['contract-preview', selected?.id],
    enabled: selected?.id != null,
    queryFn: () => fetchContractPreview(selected!.id),
  })
  const save = useMutation({
    mutationFn: persistContract,
    onSuccess: async (saved) => {
      setCreating(false)
      setSelectedId(saved.id)
      await queryClient.invalidateQueries({ queryKey })
    },
  })
  const remove = useMutation({
    mutationFn: removeContract,
    onSuccess: async () => {
      setSelectedId(undefined)
      await queryClient.invalidateQueries({ queryKey })
    },
  })

  return (
    <section aria-label={`${feature.name}契约`} className="metadata-resource-workspace">
      <header className="constant-toolbar">
        <div><strong>领域 Service</strong><span>{contracts.data?.length ?? 0} 个</span></div>
        <CatalogAction disabled={!editable} elementKey="studio.library.contract.create" onClick={() => setCreating(true)} />
      </header>
      <QueryState error={contracts.error} pending={contracts.isPending}>
        <DataTable
          ariaLabel="领域 Service"
          columns={[
            { key: 'name', header: '名称' },
            { key: 'contractCode', header: '代码' },
            { key: 'className', header: '接口' },
            { key: 'path', header: '基础路径' },
            { key: 'operations', header: '操作', cell: (value) => `${(value as CustomOperationCommand[] | undefined)?.length ?? 0} 个` },
          ]}
          data={contracts.data ?? []}
          emptyText="当前功能暂无领域 Service"
          getRowId={(item) => String(item.id)}
          onRowClick={(item) => { setCreating(false); setSelectedId(item.id) }}
          selectedRowId={selected ? String(selected.id) : undefined}
        />
        {(selected || creating) ? (
          <ContractEditor
            editable={editable}
            error={save.error ?? remove.error}
            featureId={feature.id}
            functions={functions.data ?? []}
            initial={selected}
            key={selected?.id ?? 'new'}
            onCancel={() => setCreating(false)}
            onDelete={selected ? () => remove.mutate(selected.id) : undefined}
            onSave={(command) => save.mutate(command)}
            pending={save.isPending || remove.isPending}
            schemaTypes={buildApiSchemaTypeOptions(models.data ?? [], dtos.data ?? [])}
          />
        ) : <div className="empty-state">新建领域 Service 后配置 HTTP 操作</div>}
        {selected && (
          <div className="preview-panel">
            <div className="resource-section-heading">
              <strong>生成结果</strong>
              <Button disabled={preview.isPending} onClick={() => downloadGeneratedContract(selected.id)} size="sm" type="button" variant="link">下载 ZIP</Button>
            </div>
            {preview.error && <p className="form-error">{preview.error.message}</p>}
            {preview.data?.files.map((file) => <Disclosure key={file.filePath} label={file.filePath}><pre>{file.content}</pre></Disclosure>)}
          </div>
        )}
      </QueryState>
    </section>
  )
}

function ContractEditor({ editable, error, featureId, functions, initial, onCancel, onDelete, onSave, pending, schemaTypes }: Readonly<{
  editable: boolean
  error: Error | null
  featureId: number
  functions: Array<NonNullable<FunctionDefinitionView>>
  initial?: Contract
  onCancel: () => void
  onDelete?: () => void
  onSave: (command: ContractCommand) => void
  pending: boolean
  schemaTypes: ApiSchemaTypeOption[]
}>) {
  const [draft, setDraft] = useState<ContractCommand>(() => initial ? {
    id: initial.id,
    featureId: initial.featureId,
    contractCode: initial.contractCode,
    name: initial.name,
    className: initial.className,
    path: initial.path,
    status: initial.status,
    version: initial.version,
    description: initial.description,
    operations: initial.operations ?? [],
    agentExposure: initial.agentExposure ?? { operations: {} },
  } : createContract(featureId))
  const operations = draft.operations ?? []
  const agentExposure = draft.agentExposure?.operations ?? {}

  return (
    <form className="metadata-form" onSubmit={(event) => {
      event.preventDefault()
      onSave({
        ...draft,
        contractCode: draft.contractCode.trim(),
        name: draft.name.trim(),
        className: draft.className.trim(),
        path: draft.path.trim(),
        description: draft.description?.trim() || null,
        operations,
        agentExposure: { operations: agentExposure },
      })
    }}>
      <FieldGroup>
        <div className="metadata-form-grid">
          <Field data-disabled={!editable}><FieldLabel>名称</FieldLabel><Input disabled={!editable} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required value={draft.name} /></Field>
          <Field data-disabled={!editable}><FieldLabel>代码</FieldLabel><Input disabled={!editable} onChange={(event) => setDraft({ ...draft, contractCode: event.target.value })} pattern="[a-z][A-Za-z0-9]*" required value={draft.contractCode} /></Field>
          <Field data-disabled={!editable}><FieldLabel>接口类名</FieldLabel><Input disabled={!editable} onChange={(event) => setDraft({ ...draft, className: event.target.value })} pattern="[A-Z][A-Za-z0-9_]*Service" required value={draft.className} /></Field>
          <Field data-disabled={!editable}><FieldLabel>基础路径</FieldLabel><Input disabled={!editable} onChange={(event) => setDraft({ ...draft, path: event.target.value })} required value={draft.path} /></Field>
          <Field data-disabled={!editable}><FieldLabel>版本</FieldLabel><Input disabled={!editable} min="1" onChange={(event) => setDraft({ ...draft, version: Number(event.target.value) })} required type="number" value={draft.version ?? 1} /></Field>
        </div>
        <Field data-disabled={!editable}><FieldLabel>说明</FieldLabel><Textarea disabled={!editable} onChange={(event) => setDraft({ ...draft, description: event.target.value || null })} value={draft.description ?? ''} /></Field>
        <CheckboxField checked={draft.status === 1} disabled={!editable} label="启用" onChange={(checked) => setDraft({ ...draft, status: checked ? 1 : 0 })} />
        <CustomOperationEditor
          agentExposure={agentExposure}
          basePath={draft.path}
          editable={editable}
          functions={functions}
          onChange={(nextOperations, nextExposure) => setDraft({ ...draft, operations: nextOperations, agentExposure: { operations: nextExposure } })}
          operations={operations}
          schemaTypes={schemaTypes}
        />
        <FieldError>{error?.message}</FieldError>
      </FieldGroup>
      {editable && <footer className="metadata-form-actions">{!initial && <CatalogAction elementKey="studio.library.contract.cancel" onClick={onCancel} variant="ghost" />}{onDelete && <ConfirmDialog description={`此操作会删除领域 Service「${draft.name}」及其元数据。`} onConfirm={onDelete} title="删除领域 Service"><CatalogAction disabled={pending} elementKey="studio.library.contract.delete" variant="destructive" /></ConfirmDialog>}<CatalogAction disabled={pending} elementKey="studio.library.contract.save" type="submit" variant="primary" /></footer>}
    </form>
  )
}

function createContract(featureId: number): ContractCommand {
  const path = '/generated-contract'
  const operation: CustomOperationCommand = {
    operationCode: 'operation1',
    name: '新操作 1',
    description: null,
    path: `${path}/operation1`,
    method: 'POST',
    transport: 'HTTP',
    implementation: 'GENERATED',
    storedFunctionCode: null,
    authenticated: true,
    permission: null,
    callContext: false,
    parameters: [],
    requestBody: null,
    responseBody: { contentType: 'application/json', required: false, description: null, schema: { type: 'object' } },
    responseEnvelope: true,
  }
  return {
    featureId,
    contractCode: 'generatedContract',
    name: '领域 Service',
    className: 'GeneratedContractService',
    path,
    status: 1,
    version: 1,
    description: null,
    operations: [operation],
    agentExposure: { operations: {} },
  }
}

async function downloadGeneratedContract(id: number): Promise<void> {
  const blob = await downloadContract({ id })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `contract-${id}.zip`
  anchor.click()
  URL.revokeObjectURL(url)
}
