import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { ApplicationInfrastructureProviderView, LibraryView, StudioApplicationCommand, StudioApplicationConfigEntryCommand, StudioApplicationView } from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { ConfirmDialog } from '@/components/composed/confirm-dialog/confirm-dialog'
import { DataTable } from '@/components/composed/data-table/data-table'
import { QueryState } from '@/components/composed/query-state/query-state'
import { SelectField } from '@/components/composed/select-field/select-field'
import type { CatalogPageProps } from '@/features/page-registry'
import { Field, FieldError, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Checkbox } from '@platform/ui/components/generated/shadcn/checkbox'
import { Input } from '@platform/ui/components/generated/shadcn/input'

import { fetchApplicationInfrastructureCatalog, fetchApplications, persistApplication, removeApplication } from './commands'
import { ApplicationPreviewWorkspace } from './application-preview-workspace'
import { applicationViewToCommand, createApplicationDraft } from './application-draft'
import { fetchLibraries } from '@/features/library/commands'

type Application = NonNullable<StudioApplicationView>
type Library = NonNullable<LibraryView>

export default function ApplicationsPage({ route }: CatalogPageProps) {
  const queryClient = useQueryClient()
  const applications = useQuery({ queryKey: ['applications'], queryFn: fetchApplications })
  const libraries = useQuery({ queryKey: ['libraries'], queryFn: fetchLibraries })
  const infrastructureCatalog = useQuery({ queryKey: ['application-infrastructure-catalog'], queryFn: fetchApplicationInfrastructureCatalog })
  const [selectedId, setSelectedId] = useState<number>()
  const [creating, setCreating] = useState(false)
  const selected = creating ? undefined : applications.data?.find((item) => item.id === selectedId) ?? applications.data?.[0]
  const save = useMutation({ mutationFn: persistApplication, onSuccess: async (item) => { setCreating(false); setSelectedId(item.id); await queryClient.invalidateQueries({ queryKey: ['applications'] }) } })
  const remove = useMutation({ mutationFn: removeApplication, onSuccess: async () => { setSelectedId(undefined); await queryClient.invalidateQueries({ queryKey: ['applications'] }) } })

  return (
    <div className="page-frame">
      <div className="page-heading"><div><span className="eyebrow">Studio</span><h1>{route.name}</h1><p>{route.description}</p></div><CatalogAction elementKey="studio.application.create" onClick={() => setCreating(true)} variant="primary" /></div>
      <QueryState error={applications.error ?? libraries.error ?? infrastructureCatalog.error} pending={applications.isPending || libraries.isPending || infrastructureCatalog.isPending}>
        <div className="workspace-grid">
          <section className="workspace-main" aria-label="应用目录">
            <DataTable columns={[{ key: 'name', header: '名称' }, { key: 'applicationCode', header: '代码' }, { key: 'identityMode', header: '身份模式' }]} data={applications.data ?? []} emptyText="尚未创建应用" getRowId={(item) => String(item.id)} onRowClick={(item) => { setCreating(false); setSelectedId(item.id) }} selectedRowId={selected ? String(selected.id) : undefined} />
          </section>
          <aside className="inspector" aria-label="应用编辑">{selected || creating ? <ApplicationEditor key={selected?.id ?? 'new'} error={save.error ?? remove.error} initial={selected} libraries={libraries.data ?? []} providers={infrastructureCatalog.data ?? []} onCancel={() => setCreating(false)} onDelete={selected ? () => remove.mutate(selected.id) : undefined} onSave={(item) => save.mutate(item)} pending={save.isPending || remove.isPending} /> : <div className="empty-state">选择应用开始配置</div>}</aside>
        </div>
      </QueryState>
    </div>
  )
}

function ApplicationEditor({ error, initial, libraries, providers, onCancel, onDelete, onSave, pending }: Readonly<{ error: Error | null; initial?: Application; libraries: Library[]; providers: ApplicationInfrastructureProviderView[]; onCancel: () => void; onDelete?: () => void; onSave: (command: StudioApplicationCommand) => void; pending: boolean }>) {
  const [draft, setDraft] = useState<StudioApplicationCommand>(() => initial ? applicationViewToCommand(initial) : createApplicationDraft())
  const updateConfig = (index: number, update: Partial<StudioApplicationConfigEntryCommand>) => setDraft({ ...draft, configuration: (draft.configuration ?? []).map((item, itemIndex) => itemIndex === index ? { ...item, ...update } : item) })
  const addProvider = (providerId: string) => {
    const provider = providers.find((item) => `${item.capability}:${item.providerId}` === providerId)
    if (!provider) return
    const knownKeys = new Set(providers.filter((item) => item.capability === provider.capability).flatMap((item) => item.configuration ?? []).map(configurationKey))
    setDraft({
      ...draft,
      infrastructure: [...(draft.infrastructure ?? []).filter((item) => item.capability !== provider.capability), { capability: provider.capability, providerId: provider.providerId, dependency: provider.dependency }],
      configuration: [...(draft.configuration ?? []).filter((item) => !knownKeys.has(configurationKey(item))), ...(provider.configuration ?? [])],
    })
  }
  const addConfiguration = (key: string) => {
    if (!key) return
    if (key === 'custom') {
      setDraft({ ...draft, configuration: [...(draft.configuration ?? []), { path: '', source: 'ENVIRONMENT', value: '', profile: 'COMMON', sensitive: false }] })
      return
    }
    const descriptor = providers.flatMap((provider) => provider.configuration ?? []).find((item) => configurationKey(item) === key)
    if (descriptor && !(draft.configuration ?? []).some((item) => configurationKey(item) === key)) {
      setDraft({ ...draft, configuration: [...(draft.configuration ?? []), descriptor] })
    }
  }
  const selectedConfigurationKeys = new Set((draft.configuration ?? []).map(configurationKey))
  const configurationOptions = providers
    .flatMap((provider) => provider.configuration ?? [])
    .filter((item, index, entries) => entries.findIndex((candidate) => configurationKey(candidate) === configurationKey(item)) === index)
    .filter((item) => !selectedConfigurationKeys.has(configurationKey(item)))
    .map((item) => ({ value: configurationKey(item), label: `${item.path} (${item.profile ?? 'COMMON'})` }))
  return (
    <form className="metadata-form" onSubmit={(event) => { event.preventDefault(); onSave({ ...draft, applicationCode: draft.applicationCode.trim(), name: draft.name.trim(), configuration: (draft.configuration ?? []).map((item) => ({ ...item, path: item.path.trim(), value: item.value?.trim() ?? '', defaultValue: item.defaultValue?.trim() || null })) }) }}>
      <FieldGroup>
        <div className="metadata-form-grid"><Field><FieldLabel>应用代码</FieldLabel><Input pattern="[a-z][a-z0-9-]*" required value={draft.applicationCode} onChange={(event) => setDraft({ ...draft, applicationCode: event.target.value })} /></Field><Field><FieldLabel>名称</FieldLabel><Input required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></Field></div>
        <Field><FieldLabel>身份模式</FieldLabel><SelectField ariaLabel="应用身份模式" onChange={(value) => setDraft({ ...draft, identityMode: value as StudioApplicationCommand['identityMode'] })} options={[{ value: 'EXTERNAL_JWT', label: '外部 JWT' }, { value: 'LOCAL', label: '本地身份' }]} value={draft.identityMode ?? 'EXTERNAL_JWT'} /></Field>
      </FieldGroup>
      <section className="resource-subsection"><header className="resource-section-heading"><strong>应用库</strong></header><DataTable columns={[{ key: 'id', header: '使用', cell: (_, item) => <Checkbox aria-label={`使用 ${item.displayName}`} checked={(draft.libraryIds ?? []).includes(item.id)} onCheckedChange={(checked) => setDraft({ ...draft, libraryIds: checked === true ? [...new Set([...(draft.libraryIds ?? []), item.id])] : (draft.libraryIds ?? []).filter((id) => id !== item.id) })} /> }, { key: 'displayName', header: '名称' }, { key: 'code', header: '代码' }]} data={libraries.filter((library) => library.spec?.applicationSelectable !== false)} emptyText="没有可选 Library" getRowId={(item) => String(item.id)} /></section>
      <section className="resource-subsection"><header className="resource-section-heading"><strong>基础设施</strong><SelectField ariaLabel="添加基础设施" onChange={addProvider} options={[{ value: '', label: '添加基础设施' }, ...providers.map((provider) => ({ value: `${provider.capability}:${provider.providerId}`, label: `${provider.name} (${provider.capability})` }))]} value="" /></header><DataTable columns={[{ key: 'capability', header: '能力' }, { key: 'providerId', header: '实现' }, { key: 'dependency', header: '依赖' }, { key: 'id', header: '操作', cell: (_, item) => <CatalogIconAction elementKey="studio.application.infrastructure.delete" onClick={() => setDraft({ ...draft, infrastructure: (draft.infrastructure ?? []).filter((_, index) => index !== item.__index) })} variant="destructive" /> }]} data={(draft.infrastructure ?? []).map((item, __index) => ({ ...item, id: `${item.capability}:${__index}`, __index }))} emptyText="尚未选择数据库或对象存储实现" getRowId={(item) => item.id} /></section>
      <section className="resource-subsection"><header className="resource-section-heading"><strong>配置条目</strong><SelectField ariaLabel="添加配置条目" onChange={addConfiguration} options={[{ value: '', label: '添加配置条目' }, ...configurationOptions, { value: 'custom', label: '自定义配置条目' }]} value="" /></header><DataTable columns={[{ key: 'path', header: '配置路径', cell: (_, item) => <Input aria-label="配置路径" disabled={isBuiltInConfiguration(item, providers)} value={item.path} onChange={(event) => updateConfig(item.__index, { path: event.target.value })} /> }, { key: 'profile', header: '环境', cell: (_, item) => <SelectField ariaLabel="配置环境" disabled={isBuiltInConfiguration(item, providers)} onChange={(value) => updateConfig(item.__index, { profile: value as StudioApplicationConfigEntryCommand['profile'] })} options={[{ value: 'COMMON', label: '公共' }, { value: 'DEVELOPMENT', label: '开发' }, { value: 'PRODUCTION', label: '生产' }]} value={item.profile ?? 'COMMON'} /> }, { key: 'source', header: '来源', cell: (_, item) => <SelectField ariaLabel="配置来源" disabled={item.sensitive || isBuiltInLiteralConfiguration(item, providers)} onChange={(value) => updateConfig(item.__index, { source: value as StudioApplicationConfigEntryCommand['source'], defaultValue: value === 'LITERAL' ? null : item.defaultValue })} options={[{ value: 'ENVIRONMENT', label: '环境变量' }, { value: 'LITERAL', label: '字面量' }]} value={item.source ?? 'ENVIRONMENT'} /> }, { key: 'value', header: '值/变量名', cell: (_, item) => <Input aria-label="配置值" disabled={isBuiltInLiteralConfiguration(item, providers)} placeholder={item.source === 'ENVIRONMENT' ? (item.defaultValue ?? 'ENV_NAME') : '填写配置值'} type={item.sensitive ? 'password' : 'text'} value={item.value ?? ''} onChange={(event) => updateConfig(item.__index, { value: event.target.value })} /> }, { key: 'defaultValue', header: '默认值', cell: (_, item) => <Input aria-label="配置默认值" disabled={item.source !== 'ENVIRONMENT' || item.sensitive || isBuiltInLiteralConfiguration(item, providers)} placeholder={item.sensitive ? '敏感配置不保存默认值' : '可选'} value={item.defaultValue ?? ''} onChange={(event) => updateConfig(item.__index, { defaultValue: event.target.value || null })} /> }, { key: 'description', header: '说明', cell: (_, item) => item.description ?? '' }, { key: 'id', header: '操作', cell: (_, item) => <CatalogIconAction elementKey="studio.application.configuration.delete" onClick={() => setDraft({ ...draft, configuration: (draft.configuration ?? []).filter((_, index) => index !== item.__index) })} variant="destructive" /> }]} data={(draft.configuration ?? []).map((item, __index) => ({ ...item, id: `${item.path}:${__index}`, __index }))} emptyText="尚未配置应用参数" getRowId={(item) => item.id} /></section>
      <p className="form-hint">数据库和 MinIO 配置会写入生成应用的配置文件。保存后请重新生成并重启应用；敏感配置只能使用环境变量。</p><FieldError>{error?.message}</FieldError>
      <footer className="metadata-form-actions">{!initial && <CatalogAction elementKey="studio.application.cancel" onClick={onCancel} variant="ghost" />}{onDelete && <ConfirmDialog description={`此操作会删除应用「${draft.name}」及其生成配置。`} onConfirm={onDelete} title="删除应用"><CatalogAction disabled={pending} elementKey="studio.application.delete" variant="destructive" /></ConfirmDialog>}<CatalogAction disabled={pending || !draft.applicationCode.trim() || !draft.name.trim()} elementKey="studio.application.save" type="submit" variant="primary" /></footer>
      {initial && <ApplicationPreviewWorkspace applicationId={initial.id} />}
    </form>
  )
}

function configurationKey(item: StudioApplicationConfigEntryCommand): string {
  return `${item.profile ?? 'COMMON'}:${item.path}`
}

function isBuiltInConfiguration(
  item: StudioApplicationConfigEntryCommand & { __index?: number },
  providers: ApplicationInfrastructureProviderView[],
): boolean {
  const key = configurationKey(item)
  return providers.some((provider) => (provider.configuration ?? []).some((descriptor) => configurationKey(descriptor) === key))
}

function isBuiltInLiteralConfiguration(
  item: StudioApplicationConfigEntryCommand & { __index?: number },
  providers: ApplicationInfrastructureProviderView[],
): boolean {
  const key = configurationKey(item)
  return providers.some((provider) => (provider.configuration ?? []).some((descriptor) => configurationKey(descriptor) === key && descriptor.source === 'LITERAL'))
}
