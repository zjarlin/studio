import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import type { LibraryFeatureCommand, LibraryFeatureView, LibraryView } from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { DataTable } from '@/components/composed/data-table/data-table'
import { QueryState } from '@/components/composed/query-state/query-state'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Field, FieldError, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@platform/ui/components/generated/shadcn/tabs'
import { Textarea } from '@platform/ui/components/generated/shadcn/textarea'

import {
  fetchLibraryFeatures,
  persistLibraryFeature,
  removeLibraryFeature,
} from './commands'
import { ConstantWorkspace } from './constant-workspace'
import { ContractWorkspace } from './contract-workspace'
import { ConventionWorkspace } from './convention-workspace'
import { DictionaryWorkspace } from './dictionary-workspace'
import { FunctionWorkspace } from './function-workspace'
import { DtoWorkspace } from './dto-workspace'
import { ModelWorkspace } from './model-workspace'
import { QueryWorkspace } from './query-workspace'
import { LibraryPreviewWorkspace } from './library-preview-workspace'
import type { LibraryWorkspaceActivation, LibraryWorkspaceTab } from './library-search'

type Library = NonNullable<LibraryView>
type LibraryFeature = NonNullable<LibraryFeatureView>

export function FeatureWorkspace({ activation, editable, library }: Readonly<{
  activation?: LibraryWorkspaceActivation
  editable: boolean
  library: Library
}>) {
  const queryClient = useQueryClient()
  const queryKey = ['library-features', library.id] as const
  const features = useQuery({
    queryKey,
    queryFn: () => fetchLibraryFeatures(library.id),
  })
  const [selectedId, setSelectedId] = useState<number | undefined>(activation?.featureId)
  const [creating, setCreating] = useState(false)
  const [activeTab, setActiveTab] = useState<LibraryWorkspaceTab>(activation?.tab ?? 'definition')
  const selected: LibraryFeature | undefined = creating
    ? undefined
    : features.data?.find((feature) => feature.id === selectedId) ?? features.data?.[0]
  const save = useMutation({
    mutationFn: persistLibraryFeature,
    onSuccess: async (saved) => {
      setCreating(false)
      setSelectedId(saved.id)
      await queryClient.invalidateQueries({ queryKey })
    },
  })
  const remove = useMutation({
    mutationFn: removeLibraryFeature,
    onSuccess: async () => {
      setSelectedId(undefined)
      await queryClient.invalidateQueries({ queryKey })
    },
  })

  useEffect(() => {
    if (!activation) return
    setCreating(false)
    setSelectedId(activation.featureId)
    setActiveTab(activation.tab)
  }, [activation])

  return (
    <section className="feature-workspace" aria-label={`${library.displayName}功能目录`}>
      <header className="workspace-section-header">
        <div>
          <span className="eyebrow">功能目录</span>
          <h2>{library.displayName}</h2>
        </div>
        <CatalogAction
          disabled={!editable}
          elementKey="studio.library.feature.create"
          onClick={() => {
            setCreating(true)
            setActiveTab('definition')
          }}
        />
      </header>
      <QueryState error={features.error} pending={features.isPending}>
        <div className="feature-layout">
          <div className="feature-index">
            <DataTable
              ariaLabel="功能目录"
              columns={[
                { key: 'name', header: '名称' },
                { key: 'featureCode', header: '代码' },
              ]}
              data={features.data ?? []}
              emptyText="尚未创建功能目录"
              getRowId={(feature) => String(feature.id)}
              onRowClick={(feature) => {
                setCreating(false)
                setSelectedId(feature.id)
              }}
              selectedRowId={selected ? String(selected.id) : undefined}
            />
          </div>
          <div className="feature-editor">
            <Tabs onValueChange={(value) => setActiveTab(value as LibraryWorkspaceTab)} value={activeTab}>
              <TabsList aria-label="功能工作区" variant="line">
                <TabsTrigger value="definition">定义</TabsTrigger>
                <TabsTrigger disabled={!selected} value="models">模型</TabsTrigger>
                <TabsTrigger disabled={!selected} value="queries">查询</TabsTrigger>
                <TabsTrigger disabled={!selected} value="dtos">DTO</TabsTrigger>
                <TabsTrigger disabled={!selected} value="conventions">约定文件</TabsTrigger>
                <TabsTrigger disabled={!selected} value="constants">常量</TabsTrigger>
                <TabsTrigger disabled={!selected} value="dictionaries">字典</TabsTrigger>
                <TabsTrigger disabled={!selected} value="functions">函数</TabsTrigger>
                <TabsTrigger disabled={!selected} value="contracts">Service</TabsTrigger>
                <TabsTrigger value="preview">预览</TabsTrigger>
              </TabsList>
              <TabsContent value="definition">
                {(selected || creating) ? (
                  <FeatureEditor
                    editable={editable}
                    error={save.error ?? remove.error}
                    features={features.data ?? []}
                    initial={selected}
                    libraryId={library.id}
                    onCancel={() => setCreating(false)}
                    onDelete={selected ? () => remove.mutate(selected.id) : undefined}
                    onSave={(command) => save.mutate(command)}
                    pending={save.isPending || remove.isPending}
                  />
                ) : <div className="empty-state">新建功能目录后配置元数据资源</div>}
              </TabsContent>
              <TabsContent value="models">
                {selected && <ModelWorkspace editable={editable} feature={selected} />}
              </TabsContent>
              <TabsContent value="queries">
                {selected && <QueryWorkspace editable={editable} feature={selected} />}
              </TabsContent>
              <TabsContent value="dtos">
                {selected && <DtoWorkspace
                  contributorId={library.spec.contributorId}
                  editable={editable}
                  feature={selected}
                  packageName={[library.spec.packagePrefix, selected.featureCode].filter(Boolean).join('.')}
                />}
              </TabsContent>
              <TabsContent value="conventions">
                {selected && <ConventionWorkspace editable={editable} feature={selected} />}
              </TabsContent>
              <TabsContent value="constants">
                {selected && <ConstantWorkspace editable={editable} feature={selected} />}
              </TabsContent>
              <TabsContent value="dictionaries">
                {selected && <DictionaryWorkspace editable={editable} feature={selected} />}
              </TabsContent>
              <TabsContent value="functions">
                {selected && <FunctionWorkspace editable={editable} feature={selected} />}
              </TabsContent>
              <TabsContent value="contracts">
                {selected && <ContractWorkspace editable={editable} feature={selected} />}
              </TabsContent>
              <TabsContent value="preview">
                <LibraryPreviewWorkspace libraryId={library.id} featureId={selected?.id} featureName={selected?.name} />
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </QueryState>
    </section>
  )
}

function FeatureEditor({ editable, error, features, initial, libraryId, onCancel, onDelete, onSave, pending }: Readonly<{
  editable: boolean
  error: Error | null
  features: LibraryFeature[]
  initial?: LibraryFeature
  libraryId: number
  onCancel: () => void
  onDelete?: () => void
  onSave: (command: LibraryFeatureCommand) => void
  pending: boolean
}>) {
  const [draft, setDraft] = useState<LibraryFeatureCommand>(() => initial ?? {
    libraryId,
    parentId: null,
    featureCode: `feature${features.length + 1}`,
    name: `功能 ${features.length + 1}`,
    description: null,
  })

  return (
    <form className="metadata-form" onSubmit={(event) => {
      event.preventDefault()
      onSave({
        ...draft,
        featureCode: draft.featureCode.trim(),
        name: draft.name.trim(),
        description: draft.description?.trim() || null,
      })
    }}>
      <FieldGroup>
        <div className="metadata-form-grid">
          <Field data-disabled={!editable}>
            <FieldLabel htmlFor="feature-name">名称</FieldLabel>
            <Input
              disabled={!editable}
              id="feature-name"
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              required
              value={draft.name}
            />
          </Field>
          <Field data-disabled={!editable}>
            <FieldLabel htmlFor="feature-code">代码</FieldLabel>
            <Input
              disabled={!editable}
              id="feature-code"
              onChange={(event) => setDraft({ ...draft, featureCode: event.target.value })}
              pattern="[a-z][A-Za-z0-9_]*(\.[a-z][A-Za-z0-9_]*)*"
              required
              value={draft.featureCode}
            />
          </Field>
        </div>
        <Field data-disabled={!editable}>
          <FieldLabel htmlFor="feature-parent">父级</FieldLabel>
          <SelectField ariaLabel="父级" disabled={!editable} onChange={(value) => setDraft({ ...draft, parentId: value ? Number(value) : null })} options={[{ value: '', label: '无' }, ...features.filter((feature) => feature.id !== draft.id).map((feature) => ({ value: String(feature.id), label: feature.name }))]} value={draft.parentId == null ? '' : String(draft.parentId)} />
        </Field>
        <Field data-disabled={!editable}>
          <FieldLabel htmlFor="feature-description">说明</FieldLabel>
          <Textarea
            disabled={!editable}
            id="feature-description"
            onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            value={draft.description ?? ''}
          />
        </Field>
        <FieldError>{error?.message}</FieldError>
      </FieldGroup>
      {editable && (
        <footer className="metadata-form-actions">
          {!initial && <CatalogAction elementKey="studio.library.feature.cancel" onClick={onCancel} variant="ghost" />}
          {onDelete && (
            <CatalogAction
              disabled={pending}
              elementKey="studio.library.feature.delete"
              onClick={onDelete}
              variant="destructive"
            />
          )}
          <CatalogAction
            disabled={pending || !draft.name.trim() || !draft.featureCode.trim()}
            elementKey="studio.library.feature.save"
            type="submit"
            variant="primary"
          />
        </footer>
      )}
    </form>
  )
}
