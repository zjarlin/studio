import { useState, type FormEvent } from 'react'
import type {
  StudioClientConfig,
  StudioHostApplicationUpdateCommand,
  StudioHostConfigEntryView,
  StudioHostEnvironmentView,
} from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@platform/ui/components/generated/shadcn/tabs'
import { AdministratorSettings } from './administrator-settings'

type Config = NonNullable<StudioClientConfig>
type Drafts = Record<string, Record<string, string>>

const groups = [
  { title: '服务', paths: ['ktor.deployment.port', 'app.publicBaseUrl', 'app.web.apiPrefix'] },
  { title: '数据库', paths: ['app.database.jdbcUrl', 'app.database.username', 'app.database.password'] },
  { title: '安全', paths: ['app.jwt.secret'] },
]

const labels: Record<string, string> = {
  'ktor.deployment.port': '服务端口',
  'app.publicBaseUrl': '公开地址',
  'app.web.apiPrefix': 'API 前缀',
  'app.database.jdbcUrl': 'JDBC 地址',
  'app.database.username': '数据库用户',
  'app.database.password': '数据库密码',
  'app.jwt.secret': 'JWT 密钥',
}

export function CurrentApplication({ config, error, onEdit, onSave, pending, saved }: Readonly<{
  config: Config
  error: Error | null
  onEdit: () => void
  onSave: (command: StudioHostApplicationUpdateCommand) => void
  pending: boolean
  saved: boolean
}>) {
  const application = config.hostApplication
  const applicationId = config.applicationId ?? config.contributorId
  const defaultEnvironment = application?.environments.find((environment) => environment.active)?.id
    ?? application?.environments[0]?.id
    ?? ''
  const [activeEnvironment, setActiveEnvironment] = useState(defaultEnvironment)
  const [drafts, setDrafts] = useState<Drafts>(() => Object.fromEntries(
    application?.environments.map((environment) => [environment.id, configurationValues(environment)]) ?? [],
  ))
  if (!application) {
    return (
      <section aria-label="当前应用配置" className="metadata-form application-form">
        <div className="inspector-heading">
          <div className="eyebrow">当前应用</div>
          <h2>{applicationId}</h2>
          <p>应用身份来自 CLI 初始化；当前 Library 开发宿主不提供运行配置编辑。</p>
        </div>
        <Field>
          <FieldLabel htmlFor="current-application-code">应用代码</FieldLabel>
          <Input id="current-application-code" readOnly value={applicationId} />
        </Field>
      </section>
    )
  }

  function updateValue(environment: string, path: string, value: string) {
    onEdit()
    setDrafts((current) => ({
      ...current,
      [environment]: { ...current[environment], [path]: value },
    }))
  }

  function submit(event: FormEvent<HTMLFormElement>, environment: StudioHostEnvironmentView) {
    event.preventDefault()
    onSave({ environment: environment.id, values: changedValues(environment, drafts[environment.id] ?? {}) })
  }

  return (
    <section aria-label="当前应用配置" className="metadata-form application-form">
      <div className="inspector-heading">
        <div className="eyebrow">当前应用</div>
        <h2>{config.displayName}</h2>
        <p>编辑配置文件默认值；运行环境变量优先，保存后重启生效。</p>
      </div>
      <FieldGroup>
        <div className="metadata-form-grid">
          <Field>
            <FieldLabel htmlFor="current-application-code">应用代码</FieldLabel>
            <Input id="current-application-code" readOnly value={applicationId} />
          </Field>
          <Field>
            <FieldLabel htmlFor="current-application-identity">身份模式</FieldLabel>
            <Input id="current-application-identity" readOnly value={application.identityMode} />
          </Field>
        </div>
      </FieldGroup>
      {application.identityMode === 'LOCAL' && <AdministratorSettings />}
      <Tabs onValueChange={setActiveEnvironment} value={activeEnvironment}>
        <TabsList aria-label="应用环境" variant="line">
          {application.environments.map((environment) => (
            <TabsTrigger key={environment.id} value={environment.id}>
              {environment.id}{environment.active ? '（当前）' : ''}
            </TabsTrigger>
          ))}
        </TabsList>
        {application.environments.map((environment) => (
          <TabsContent key={environment.id} value={environment.id}>
            <form className="metadata-form" onSubmit={(event) => submit(event, environment)}>
              {groups.map((group) => (
                <section className="resource-subsection" key={group.title}>
                  <header className="resource-section-heading"><strong>{group.title}</strong></header>
                  <FieldGroup>
                    {environment.configuration
                      .filter((entry) => group.paths.includes(entry.path))
                      .map((entry) => (
                        <ConfigurationField
                          disabled={!environment.editable || pending}
                          entry={entry}
                          environment={environment.id}
                          key={entry.path}
                          onChange={(value) => updateValue(environment.id, entry.path, value)}
                          value={drafts[environment.id]?.[entry.path] ?? ''}
                        />
                      ))}
                  </FieldGroup>
                </section>
              ))}
              <FieldError>{error?.message}</FieldError>
              {saved && <p className="form-hint">配置已保存，重启应用后生效。</p>}
              {environment.editable ? (
                <footer className="metadata-form-actions">
                  <CatalogAction
                    disabled={pending || Object.keys(changedValues(environment, drafts[environment.id] ?? {})).length === 0}
                    elementKey="studio.application.current.save"
                    type="submit"
                    variant="primary"
                  />
                </footer>
              ) : <p className="form-hint">当前运行方式没有可写的源码配置目录。</p>}
            </form>
          </TabsContent>
        ))}
      </Tabs>
    </section>
  )
}

function ConfigurationField({ disabled, entry, environment, onChange, value }: Readonly<{
  disabled: boolean
  entry: StudioHostConfigEntryView
  environment: string
  onChange: (value: string) => void
  value: string
}>) {
  const id = `current-${environment}-${entry.path.replaceAll('.', '-')}`
  const placeholder = entry.sensitive && entry.configured
    ? '已配置，留空保持不变'
    : `由 ${entry.environmentVariable} 提供`
  return (
    <Field>
      <FieldLabel htmlFor={id}>{labels[entry.path] ?? entry.path}</FieldLabel>
      <Input
        autoComplete={entry.sensitive ? 'new-password' : undefined}
        disabled={disabled}
        id={id}
        inputMode={entry.path === 'ktor.deployment.port' ? 'numeric' : undefined}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        type={entry.sensitive ? 'password' : 'text'}
        value={value}
      />
      <FieldDescription>{entry.path} · {entry.environmentVariable}</FieldDescription>
    </Field>
  )
}

function configurationValues(environment: StudioHostEnvironmentView): Record<string, string> {
  return Object.fromEntries(environment.configuration.map((entry) => [entry.path, entry.value ?? '']))
}

function changedValues(environment: StudioHostEnvironmentView, draft: Record<string, string>): Record<string, string> {
  return Object.fromEntries(environment.configuration.flatMap((entry) => {
    const value = draft[entry.path]?.trim() ?? ''
    if (entry.sensitive) return value ? [[entry.path, value]] : []
    return value !== (entry.value ?? '') ? [[entry.path, value]] : []
  }))
}
