import { useState, type FormEvent } from 'react'
import type {
  ApplicationInfrastructureProviderView,
  LibraryView,
  StudioApplicationCommand,
  StudioApplicationConfigEntryCommand,
  StudioApplicationView,
} from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { ConfirmDialog } from '@/components/composed/confirm-dialog/confirm-dialog'
import { DataTable } from '@/components/composed/data-table/data-table'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Checkbox } from '@platform/ui/components/generated/shadcn/checkbox'
import { Field, FieldError, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

import { ApplicationPreviewWorkspace } from './application-preview-workspace'
import { applicationViewToCommand, createApplicationDraft, normalizeApplicationCommand } from './application-draft'

type Application = NonNullable<StudioApplicationView>
type Library = NonNullable<LibraryView>
type ConfigurationRow = StudioApplicationConfigEntryCommand & { id: string; __index: number }

const identityOptions = [
  { value: 'EXTERNAL_JWT', label: '外部 JWT' },
  { value: 'LOCAL', label: '本地身份' },
]
const profileOptions = [
  { value: 'COMMON', label: '公共' },
  { value: 'DEVELOPMENT', label: '开发' },
  { value: 'PRODUCTION', label: '生产' },
]
const sourceOptions = [
  { value: 'ENVIRONMENT', label: '环境变量' },
  { value: 'LITERAL', label: '字面量' },
]

export function ApplicationForm({ error, initial, libraries, providers, onCancel, onDelete, onSave, pending }: Readonly<{
  error: Error | null
  initial?: Application
  libraries: Library[]
  providers: ApplicationInfrastructureProviderView[]
  onCancel: () => void
  onDelete?: () => void
  onSave: (command: StudioApplicationCommand) => void
  pending: boolean
}>) {
  const [draft, setDraft] = useState<StudioApplicationCommand>(() => initial ? applicationViewToCommand(initial) : createApplicationDraft())
  const configuration = draft.configuration ?? []
  const selectedConfigurationKeys = new Set(configuration.map(configurationKey))
  const applicationLibraries = libraries.filter((library) => library.spec?.applicationSelectable !== false)
  const configurationOptions = providers
    .flatMap((provider) => provider.configuration ?? [])
    .filter((item, index, entries) => entries.findIndex(
      (candidate) => configurationKey(candidate) === configurationKey(item),
    ) === index)
    .filter((item) => !selectedConfigurationKeys.has(configurationKey(item)))
    .map((item) => ({
      value: configurationKey(item),
      label: `${item.path} (${item.profile ?? 'COMMON'})`,
    }))
  const providerOptions = [
    { value: '', label: '添加基础设施' },
    ...providers.map((provider) => ({
      value: `${provider.capability}:${provider.providerId}`,
      label: `${provider.name} (${provider.capability})`,
    })),
  ]

  function updateConfig(index: number, update: Partial<StudioApplicationConfigEntryCommand>) {
    setDraft((current) => ({
      ...current,
      configuration: (current.configuration ?? []).map((item, itemIndex) => (
        itemIndex === index ? { ...item, ...update } : item
      )),
    }))
  }

  function updateDraft(update: Partial<StudioApplicationCommand>) {
    setDraft((current) => ({ ...current, ...update }))
  }

  function toggleLibrary(libraryId: number, checked: boolean) {
    setDraft((current) => ({
      ...current,
      libraryIds: checked
        ? [...new Set([...(current.libraryIds ?? []), libraryId])]
        : (current.libraryIds ?? []).filter((id) => id !== libraryId),
    }))
  }

  function removeInfrastructure(index: number) {
    setDraft((current) => ({
      ...current,
      infrastructure: (current.infrastructure ?? []).filter((_, itemIndex) => itemIndex !== index),
    }))
  }

  function removeConfiguration(index: number) {
    setDraft((current) => ({
      ...current,
      configuration: (current.configuration ?? []).filter((_, itemIndex) => itemIndex !== index),
    }))
  }

  function addProvider(providerId: string) {
    const provider = providers.find((item) => `${item.capability}:${item.providerId}` === providerId)
    if (!provider) return
    const knownKeys = new Set(
      providers
        .filter((item) => item.capability === provider.capability)
        .flatMap((item) => item.configuration ?? [])
        .map(configurationKey),
    )
    setDraft((current) => ({
      ...current,
      infrastructure: [
        ...(current.infrastructure ?? []).filter((item) => item.capability !== provider.capability),
        {
          capability: provider.capability,
          providerId: provider.providerId,
          dependency: provider.dependency,
        },
      ],
      configuration: [
        ...(current.configuration ?? []).filter((item) => !knownKeys.has(configurationKey(item))),
        ...(provider.configuration ?? []),
      ],
    }))
  }

  function addConfiguration(key: string) {
    if (!key) return
    if (key === 'custom') {
      setDraft((current) => ({
        ...current,
        configuration: [...(current.configuration ?? []), { path: '', source: 'ENVIRONMENT', value: '', profile: 'COMMON', sensitive: false }],
      }))
      return
    }
    const descriptor = providers
      .flatMap((provider) => provider.configuration ?? [])
      .find((item) => configurationKey(item) === key)
    if (descriptor && !selectedConfigurationKeys.has(key)) {
      setDraft((current) => ({ ...current, configuration: [...(current.configuration ?? []), descriptor] }))
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSave(normalizeApplicationCommand(draft))
  }

  const infrastructureRows = (draft.infrastructure ?? []).map((item, __index) => ({
    ...item,
    id: `${item.capability}:${__index}`,
    __index,
  }))
  const configurationRows: ConfigurationRow[] = configuration.map((item, __index) => ({
    ...item,
    id: `${item.path}:${__index}`,
    __index,
  }))

  return (
    <form className="metadata-form application-form" onSubmit={submit}>
      <div className="inspector-heading">
        <div className="eyebrow">应用配置</div>
        <h2>{initial?.name ?? '新建应用'}</h2>
        <p>配置应用身份、可用模块和生成应用所需的运行参数。</p>
      </div>
      <FieldGroup>
        <div className="metadata-form-grid">
          <Field>
            <FieldLabel htmlFor="application-code">应用代码</FieldLabel>
            <Input
              id="application-code"
              onChange={(event) => updateDraft({ applicationCode: event.target.value })}
              pattern="[a-z][a-z0-9-]*"
              required
              value={draft.applicationCode}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="application-name">名称</FieldLabel>
            <Input
              id="application-name"
              onChange={(event) => updateDraft({ name: event.target.value })}
              required
              value={draft.name}
            />
          </Field>
        </div>
        <Field>
          <FieldLabel>身份模式</FieldLabel>
          <SelectField
            ariaLabel="应用身份模式"
            onChange={(value) => updateDraft({ identityMode: value as StudioApplicationCommand['identityMode'] })}
            options={identityOptions}
            value={draft.identityMode ?? 'EXTERNAL_JWT'}
          />
        </Field>
      </FieldGroup>

      <section className="resource-subsection">
        <header className="resource-section-heading"><strong>生成路径</strong></header>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="frontend-source-directory">前端源码根目录</FieldLabel>
            <Input
              id="frontend-source-directory"
              onChange={(event) => updateDraft({ frontendSourceDirectory: event.target.value || null })}
              placeholder="/workspace/frontend/src/views"
              value={draft.frontendSourceDirectory ?? ''}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="backend-migration-directory">后端 Flyway 迁移目录</FieldLabel>
            <Input
              id="backend-migration-directory"
              onChange={(event) => updateDraft({ backendMigrationDirectory: event.target.value || null })}
              placeholder="/workspace/backend/lib/biz/system-user/src/main/resources/db/migration"
              value={draft.backendMigrationDirectory ?? ''}
            />
          </Field>
        </FieldGroup>
      </section>

      <section className="resource-subsection">
        <header className="resource-section-heading"><strong>应用库</strong></header>
        <DataTable
          columns={[
            {
              key: 'id',
              header: '使用',
              cell: (_, item) => (
                <Checkbox
                  aria-label={`使用 ${item.displayName}`}
                  checked={(draft.libraryIds ?? []).includes(item.id)}
                  onCheckedChange={(checked) => toggleLibrary(item.id, checked === true)}
                />
              ),
            },
            { key: 'displayName', header: '名称' },
            { key: 'code', header: '代码' },
          ]}
          data={applicationLibraries}
          emptyText="没有可选 Library"
          getRowId={(item) => String(item.id)}
        />
      </section>

      <section className="resource-subsection">
        <header className="resource-section-heading">
          <strong>基础设施</strong>
          <SelectField
            ariaLabel="添加基础设施"
            onChange={addProvider}
            options={providerOptions}
            value=""
          />
        </header>
        <DataTable
          columns={[
            { key: 'capability', header: '能力' },
            { key: 'providerId', header: '实现' },
            { key: 'dependency', header: '依赖' },
            { key: 'id', header: '操作', cell: (_, item) => <CatalogIconAction elementKey="studio.application.infrastructure.delete" onClick={() => removeInfrastructure(item.__index)} variant="destructive" /> },
          ]}
          data={infrastructureRows}
          emptyText="尚未选择数据库或对象存储实现"
          getRowId={(item) => item.id}
        />
      </section>

      <section className="resource-subsection">
        <header className="resource-section-heading">
          <strong>配置条目</strong>
          <SelectField
            ariaLabel="添加配置条目"
            onChange={addConfiguration}
            options={[
              { value: '', label: '添加配置条目' },
              ...configurationOptions,
              { value: 'custom', label: '自定义配置条目' },
            ]}
            value=""
          />
        </header>
        <DataTable
          columns={[
            {
              key: 'path',
              header: '配置路径',
              cell: (_, item) => (
                <Input
                  aria-label="配置路径"
                  disabled={isBuiltInConfiguration(item, providers)}
                  onChange={(event) => updateConfig(item.__index, { path: event.target.value })}
                  required={!isBuiltInConfiguration(item, providers)}
                  value={item.path}
                />
              ),
            },
            {
              key: 'profile',
              header: '环境',
              cell: (_, item) => (
                <SelectField
                  ariaLabel="配置环境"
                  disabled={isBuiltInConfiguration(item, providers)}
                  onChange={(value) => updateConfig(item.__index, { profile: value as StudioApplicationConfigEntryCommand['profile'] })}
                  options={profileOptions}
                  value={item.profile ?? 'COMMON'}
                />
              ),
            },
            {
              key: 'source',
              header: '来源',
              cell: (_, item) => (
                <SelectField
                  ariaLabel="配置来源"
                  disabled={item.sensitive || isBuiltInLiteralConfiguration(item, providers)}
                  onChange={(value) => updateConfig(item.__index, {
                    source: value as StudioApplicationConfigEntryCommand['source'],
                    defaultValue: value === 'LITERAL' ? null : item.defaultValue,
                  })}
                  options={sourceOptions}
                  value={item.source ?? 'ENVIRONMENT'}
                />
              ),
            },
            {
              key: 'value',
              header: '值/变量名',
              cell: (_, item) => (
                <Input
                  aria-label="配置值"
                  disabled={isBuiltInLiteralConfiguration(item, providers)}
                  onChange={(event) => updateConfig(item.__index, { value: event.target.value })}
                  placeholder={item.source === 'ENVIRONMENT' ? (item.defaultValue ?? 'ENV_NAME') : '填写配置值'}
                  required={!isBuiltInLiteralConfiguration(item, providers)}
                  type={item.sensitive ? 'password' : 'text'}
                  value={item.value ?? ''}
                />
              ),
            },
            {
              key: 'defaultValue',
              header: '默认值',
              cell: (_, item) => (
                <Input
                  aria-label="配置默认值"
                  disabled={item.source !== 'ENVIRONMENT' || item.sensitive || isBuiltInLiteralConfiguration(item, providers)}
                  onChange={(event) => updateConfig(item.__index, { defaultValue: event.target.value || null })}
                  placeholder={item.sensitive ? '敏感配置不保存默认值' : '可选'}
                  value={item.defaultValue ?? ''}
                />
              ),
            },
            { key: 'description', header: '说明', cell: (_, item) => item.description ?? '' },
            {
              key: 'id',
              header: '操作',
              cell: (_, item) => (
                <CatalogIconAction
                  elementKey="studio.application.configuration.delete"
                  onClick={() => removeConfiguration(item.__index)}
                  variant="destructive"
                />
              ),
            },
          ]}
          data={configurationRows}
          emptyText="尚未配置应用参数"
          getRowId={(item) => item.id}
        />
      </section>

      <p className="form-hint">数据库和对象存储配置会写入生成应用的配置文件。保存后请重新生成并重启应用；敏感配置只能使用环境变量。</p>
      <FieldError>{error?.message}</FieldError>
      <footer className="metadata-form-actions">
        {!initial && <CatalogAction elementKey="studio.application.cancel" onClick={onCancel} variant="ghost" />}
        {onDelete && (
          <ConfirmDialog description={`此操作会删除应用「${draft.name}」及其生成配置。`} onConfirm={onDelete} title="删除应用">
            <CatalogAction disabled={pending} elementKey="studio.application.delete" variant="destructive" />
          </ConfirmDialog>
        )}
        <CatalogAction
          disabled={pending || !draft.applicationCode.trim() || !draft.name.trim()}
          elementKey="studio.application.save"
          type="submit"
          variant="primary"
        />
      </footer>
      {initial && <ApplicationPreviewWorkspace applicationId={initial.id} />}
    </form>
  )
}

function configurationKey(item: StudioApplicationConfigEntryCommand): string {
  return `${item.profile ?? 'COMMON'}:${item.path}`
}

function isBuiltInConfiguration(item: ConfigurationRow, providers: ApplicationInfrastructureProviderView[]): boolean {
  const key = configurationKey(item)
  return providers.some((provider) => (provider.configuration ?? []).some((descriptor) => configurationKey(descriptor) === key))
}

function isBuiltInLiteralConfiguration(item: ConfigurationRow, providers: ApplicationInfrastructureProviderView[]): boolean {
  const key = configurationKey(item)
  return providers.some((provider) => (provider.configuration ?? []).some((descriptor) => configurationKey(descriptor) === key && descriptor.source === 'LITERAL'))
}
