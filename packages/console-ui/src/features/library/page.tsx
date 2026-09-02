import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import {
  LibrarySpecKind,
  LibrarySpecSupportedIdentityModesItem,
  type LibrarySpec,
  type LibraryView,
} from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { ConfirmDialog } from '@/components/composed/confirm-dialog/confirm-dialog'
import { DataTable, type DataColumn } from '@/components/composed/data-table/data-table'
import { PageHeader } from '@/components/composed/page-header/page-header'
import { QueryState } from '@/components/composed/query-state/query-state'
import { CheckboxField } from '@/components/composed/checkbox-field/checkbox-field'
import { SelectField } from '@/components/composed/select-field/select-field'
import type { ConsolePageProps } from '@/spi'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@platform/ui/components/generated/shadcn/dialog'
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Textarea } from '@platform/ui/components/generated/shadcn/textarea'

import { FeatureWorkspace } from './feature-workspace'
import { LibrarySearchCommand } from './library-search-command'
import type { LibrarySearchEntry, LibraryWorkspaceActivation } from './library-search'
import {
  createLibrary,
  fetchLibraries,
  fetchStudioConfig,
  persistLibrary,
  removeLibrary,
  type CreateLibraryInput,
} from './commands'

type Library = NonNullable<LibraryView>

const columns: DataColumn<Library>[] = [
  { key: 'displayName', header: 'Library' },
  { key: 'code', header: '代码' },
  { key: 'version', header: '版本', width: '72px' },
  {
    key: 'status',
    header: '状态',
    width: '84px',
    cell: (value) => <span className={`status-dot ${value === 1 ? 'is-active' : ''}`}>{value === 1 ? '已启用' : '已停用'}</span>,
  },
]

export default function LibraryPage({ route }: ConsolePageProps) {
  const queryClient = useQueryClient()
  const libraries = useQuery({ queryKey: ['libraries'], queryFn: fetchLibraries })
  const config = useQuery({ queryKey: ['studio-config'], queryFn: fetchStudioConfig })
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string>()
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Library>()
  const [activation, setActivation] = useState<LibraryWorkspaceActivation>()
  const visibleLibraries = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase()
    if (!keyword) return libraries.data ?? []
    return (libraries.data ?? []).filter((library) =>
      `${library.displayName} ${library.code} ${library.spec.description ?? ''}`.toLocaleLowerCase().includes(keyword),
    )
  }, [libraries.data, query])
  const selected = visibleLibraries.find((library) => String(library.id) === selectedId) ?? visibleLibraries[0]
  const editable = selected?.spec.contributorId === config.data?.editableContributorId
  const activateSearchResult = (entry: LibrarySearchEntry) => {
    setQuery('')
    setSelectedId(String(entry.libraryId))
    setActivation({ libraryId: entry.libraryId, featureId: entry.featureId, tab: entry.tab })
  }

  return (
    <div className="page-frame">
      <PageHeader
        actions={(
          <>
            <CatalogAction elementKey="studio.library.refresh" onClick={() => libraries.refetch()} />
            <CatalogAction elementKey="studio.library.create" onClick={() => setCreating(true)} variant="primary" />
          </>
        )}
        route={route}
      />
      <div className="toolbar">
        <LibrarySearchCommand libraries={libraries.data ?? []} onSelect={activateSearchResult} />
        <Input
          aria-label="搜索 Library"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索名称、代码或说明"
          type="search"
          value={query}
        />
        <span>{visibleLibraries.length} 项</span>
      </div>
      <div className="workspace-grid">
        <section className="workspace-main" aria-label="Library 目录">
          <QueryState error={libraries.error} pending={libraries.isPending}>
            <DataTable
              columns={columns}
              data={visibleLibraries}
              emptyText="没有匹配的 Library"
              getRowId={(library) => String(library.id)}
              onRowClick={(library) => setSelectedId(String(library.id))}
              selectedRowId={selected ? String(selected.id) : undefined}
            />
          </QueryState>
        </section>
        <aside className="inspector" aria-label="Library 摘要">
          {selected ? <LibraryInspector editable={editable} library={selected} onDelete={() => {
            void removeLibrary(selected.id).then(() => queryClient.invalidateQueries({ queryKey: ['libraries'] }))
          }} onEdit={() => setEditing(selected)} /> : <div className="empty-state">选择 Library 查看摘要</div>}
        </aside>
      </div>
      {selected && (
        <FeatureWorkspace
          activation={activation?.libraryId === selected.id ? activation : undefined}
          editable={editable}
          key={selected.id}
          library={selected}
        />
      )}
      {creating && (
        <CreateLibraryDialog
          contributorId={config.data?.editableContributorId ?? ''}
          onClose={() => setCreating(false)}
          onCreated={() => queryClient.invalidateQueries({ queryKey: ['libraries'] })}
        />
      )}
      {editing && <EditLibraryDialog
        editable={editing.spec.contributorId === config.data?.editableContributorId}
        initial={editing}
        onClose={() => setEditing(undefined)}
        onSaved={() => queryClient.invalidateQueries({ queryKey: ['libraries'] })}
      />}
    </div>
  )
}

function LibraryInspector({ editable, library, onDelete, onEdit }: Readonly<{ editable: boolean; library: Library; onDelete: () => void; onEdit: () => void }>) {
  return (
    <>
      <div className="inspector-heading">
        <span className="eyebrow">Library</span>
        <div className="inspector-title-row"><h2>{library.displayName}</h2><div className="inspector-actions"><CatalogAction disabled={!editable} elementKey="studio.library.edit" onClick={onEdit} /><ConfirmDialog description={`此操作会删除 Library「${library.displayName}」及其元数据。`} onConfirm={onDelete} title="删除 Library"><CatalogAction disabled={!editable} elementKey="studio.library.delete" variant="destructive" /></ConfirmDialog></div></div>
        <p>{library.spec.description || '未填写说明'}</p>
      </div>
      <dl className="definition-list">
        <div><dt>代码</dt><dd>{library.code}</dd></div>
        <div><dt>类型</dt><dd>{library.spec.kind}</dd></div>
        <div><dt>贡献者</dt><dd>{library.spec.contributorId}</dd></div>
        <div><dt>包前缀</dt><dd>{library.spec.packagePrefix}</dd></div>
        <div><dt>扫描包</dt><dd>{library.spec.scanPackage}</dd></div>
      </dl>
    </>
  )
}

function EditLibraryDialog({ editable, initial, onClose, onSaved }: Readonly<{ editable: boolean; initial: Library; onClose: () => void; onSaved: () => void }>) {
  const [draft, setDraft] = useState(() => ({
    displayName: initial.displayName,
    code: initial.code,
    packagePrefix: initial.spec.packagePrefix,
    scanPackage: initial.spec.scanPackage,
    description: initial.spec.description ?? '',
    version: initial.version,
    spec: initial.spec,
    status: initial.status,
  }))
  const mutation = useMutation({
    mutationFn: () => persistLibrary({
      id: initial.id,
      code: draft.code.trim(),
      displayName: draft.displayName.trim(),
      version: draft.version,
      status: draft.status,
      spec: {
        ...draft.spec,
        packagePrefix: draft.packagePrefix.trim(),
        scanPackage: draft.scanPackage.trim(),
        description: draft.description.trim() || null,
      },
    }),
    onSuccess: () => { onSaved(); onClose() },
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl [&>form]:mt-2 [&>form]:flex [&>form]:flex-col [&>form]:gap-4">
        <DialogHeader><DialogTitle>编辑 Library</DialogTitle><DialogDescription>更新通用 Library 元数据。</DialogDescription></DialogHeader>
        <form onSubmit={(event) => { event.preventDefault(); mutation.mutate() }}>
          <FieldGroup>
            <Field data-disabled={!editable}>
              <FieldLabel htmlFor="library-edit-name">名称</FieldLabel>
              <Input disabled={!editable} id="library-edit-name" required value={draft.displayName} onChange={(event) => setDraft({ ...draft, displayName: event.target.value })} />
            </Field>
            <Field data-disabled={!editable}>
              <FieldLabel htmlFor="library-edit-version">定义版本</FieldLabel>
              <Input disabled={!editable} id="library-edit-version" min="1" required type="number" value={draft.version} onChange={(event) => setDraft({ ...draft, version: Number(event.target.value) })} />
            </Field>
            <Field data-disabled={!editable}>
              <FieldLabel htmlFor="library-edit-package">包前缀</FieldLabel>
              <Input disabled={!editable} id="library-edit-package" required value={draft.packagePrefix} onChange={(event) => setDraft({ ...draft, packagePrefix: event.target.value })} />
            </Field>
            <Field data-disabled={!editable}>
              <FieldLabel htmlFor="library-edit-scan-package">扫描包</FieldLabel>
              <Input disabled={!editable} id="library-edit-scan-package" required value={draft.scanPackage} onChange={(event) => setDraft({ ...draft, scanPackage: event.target.value })} />
            </Field>
            <Field data-disabled={!editable}>
              <FieldLabel htmlFor="library-edit-description">说明</FieldLabel>
              <Textarea disabled={!editable} id="library-edit-description" rows={3} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
            </Field>
            <CheckboxField checked={draft.status === 1} disabled={!editable} label="启用" onChange={(checked) => setDraft({ ...draft, status: checked ? 1 : 0 })} />
          </FieldGroup>
          <LibraryOptions disabled={!editable} onChange={(spec) => setDraft({ ...draft, spec })} value={draft.spec} />
          <FieldError>{mutation.error?.message}</FieldError>
          <DialogFooter><CatalogAction elementKey="studio.library.edit.cancel" onClick={onClose} type="button" variant="ghost" /><CatalogAction disabled={!editable || mutation.isPending} elementKey="studio.library.edit.submit" type="submit" variant="primary" /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function CreateLibraryDialog({ contributorId, onClose, onCreated }: Readonly<{
  contributorId: string
  onClose: () => void
  onCreated: () => void
}>) {
  const [draft, setDraft] = useState<CreateLibraryInput>({
    displayName: '',
    packagePrefix: 'com.example.application',
    contributorId,
    spec: defaultLibrarySpec(),
  })
  const mutation = useMutation({
    mutationFn: createLibrary,
    onSuccess: () => {
      onCreated()
      onClose()
    },
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl [&>form]:mt-2 [&>form]:flex [&>form]:flex-col [&>form]:gap-4">
        <DialogHeader><DialogTitle>新建库</DialogTitle><DialogDescription>建立通用 Library 元数据边界。</DialogDescription></DialogHeader>
        <form onSubmit={(event) => {
          event.preventDefault()
          mutation.mutate({ ...draft, contributorId })
        }}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="library-create-name">名称</FieldLabel>
              <Input id="library-create-name" required value={draft.displayName} onChange={(event) => setDraft({ ...draft, displayName: event.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="library-create-package">包前缀</FieldLabel>
              <Input id="library-create-package" required value={draft.packagePrefix} onChange={(event) => setDraft({ ...draft, packagePrefix: event.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="library-create-scan-package">扫描包</FieldLabel>
              <Input id="library-create-scan-package" required value={draft.spec?.scanPackage ?? ''} onChange={(event) => setDraft({ ...draft, spec: { ...draft.spec, scanPackage: event.target.value } })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="library-create-description">说明</FieldLabel>
              <Textarea id="library-create-description" rows={3} value={draft.spec?.description ?? ''} onChange={(event) => setDraft({ ...draft, spec: { ...draft.spec, description: event.target.value } })} />
            </Field>
          </FieldGroup>
          <LibraryOptions onChange={(spec) => setDraft({ ...draft, spec })} value={completeLibrarySpec(draft.spec)} />
          <FieldError>{mutation.error?.message}</FieldError>
          <DialogFooter>
            <CatalogAction elementKey="studio.library.create.cancel" onClick={onClose} type="button" variant="ghost" />
            <CatalogAction
              disabled={!contributorId || mutation.isPending}
              elementKey="studio.library.create.submit"
              type="submit"
              variant="primary"
            />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function LibraryOptions({ disabled = false, onChange, value }: Readonly<{ disabled?: boolean; onChange: (value: LibrarySpec) => void; value: LibrarySpec }>) {
  const identities = new Set(value.supportedIdentityModes ?? [])
  const scopes = value.dataScope ?? {}
  const update = (patch: Partial<LibrarySpec>) => onChange({ ...value, ...patch })
  const toggleIdentity = (identity: LibrarySpecSupportedIdentityModesItem, enabled: boolean) => {
    const next = new Set(identities)
    if (enabled) next.add(identity)
    else next.delete(identity)
    update({ supportedIdentityModes: [...next] })
  }
  return (
    <FieldSet className="library-options" disabled={disabled}>
      <FieldLegend>宿主约束</FieldLegend>
      <FieldGroup>
        <Field data-disabled={disabled}>
          <FieldLabel>类型</FieldLabel>
          <SelectField ariaLabel="库类型" disabled={disabled} onChange={(kind) => update({ kind: kind as LibrarySpecKind })} options={[{ value: LibrarySpecKind.BUSINESS, label: '业务' }, { value: LibrarySpecKind.BUILT_IN, label: '内置' }]} value={value.kind ?? LibrarySpecKind.BUSINESS} />
        </Field>
        <Field data-disabled={disabled}>
          <FieldLabel htmlFor="library-module">目标模块</FieldLabel>
          <Input disabled={disabled} id="library-module" onChange={(event) => update({ dependency: event.target.value || null })} placeholder="//modules/example" value={value.dependency ?? ''} />
        </Field>
        <Field data-disabled={disabled}>
          <FieldLabel htmlFor="library-runtime-dependencies">运行依赖</FieldLabel>
          <Input disabled={disabled} id="library-runtime-dependencies" value={(value.runtimeDependencies ?? []).join(', ')} onChange={(event) => update({ runtimeDependencies: event.target.value.split(',').map((item) => item.trim()).filter(Boolean) })} placeholder="逗号分隔" />
        </Field>
        <CheckboxField checked={value.applicationSelectable ?? true} disabled={disabled} label="允许应用选择" onChange={(checked) => update({ applicationSelectable: checked })} />
        <CheckboxField checked={identities.has(LibrarySpecSupportedIdentityModesItem.EXTERNAL_JWT)} disabled={disabled} label="外部 JWT" onChange={(checked) => toggleIdentity(LibrarySpecSupportedIdentityModesItem.EXTERNAL_JWT, checked)} />
        <CheckboxField checked={identities.has(LibrarySpecSupportedIdentityModesItem.LOCAL)} disabled={disabled} label="本地身份" onChange={(checked) => toggleIdentity(LibrarySpecSupportedIdentityModesItem.LOCAL, checked)} />
        <CheckboxField checked={scopes.tenantScoped ?? false} disabled={disabled} label="租户范围" onChange={(checked) => update({ dataScope: { ...scopes, tenantScoped: checked } })} />
        <CheckboxField checked={scopes.userScoped ?? false} disabled={disabled} label="用户范围" onChange={(checked) => update({ dataScope: { ...scopes, userScoped: checked } })} />
        <CheckboxField checked={scopes.departmentScoped ?? false} disabled={disabled} label="部门范围" onChange={(checked) => update({ dataScope: { ...scopes, departmentScoped: checked } })} />
      </FieldGroup>
    </FieldSet>
  )
}

function defaultLibrarySpec(): LibrarySpec {
  return { schemaVersion: 3, description: null, contributorId: '', packagePrefix: '', scanPackage: 'com.example.application', dependency: null, kind: LibrarySpecKind.BUSINESS, runtimeDependencies: [], supportedIdentityModes: [LibrarySpecSupportedIdentityModesItem.EXTERNAL_JWT, LibrarySpecSupportedIdentityModesItem.LOCAL], applicationSelectable: true, dataScope: { tenantScoped: false, userScoped: false, departmentScoped: false } }
}

function completeLibrarySpec(value?: Partial<LibrarySpec>): LibrarySpec {
  const defaults = defaultLibrarySpec()
  return { ...defaults, ...value, dataScope: { ...defaults.dataScope, ...value?.dataScope } }
}
