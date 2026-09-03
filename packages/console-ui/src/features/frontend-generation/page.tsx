import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { StudioApplicationView } from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { DataTable } from '@/components/composed/data-table/data-table'
import { PageHeader } from '@/components/composed/page-header/page-header'
import { QueryState } from '@/components/composed/query-state/query-state'
import { fetchApplications } from '@/features/applications/commands'
import type { ConsolePageProps } from '@/spi'
import { Checkbox } from '@platform/ui/components/generated/shadcn/checkbox'
import { Field, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Textarea } from '@platform/ui/components/generated/shadcn/textarea'

import { fetchFrontendGenerationModels, persistFrontendSourceDirectory } from './commands'

type Application = NonNullable<StudioApplicationView>

export default function FrontendGenerationPage({ route }: ConsolePageProps) {
  const applications = useQuery({ queryKey: ['applications'], queryFn: fetchApplications })
  const [selectedId, setSelectedId] = useState<number>()
  const selected = applications.data?.find((application) => application.id === selectedId) ?? applications.data?.[0]

  return (
    <div className="page-frame">
      <PageHeader route={route} />
      <QueryState error={applications.error} pending={applications.isPending}>
        <div className="workspace-grid">
          <section aria-label="前端代码生成应用目录" className="workspace-main frontend-generation-applications">
            <DataTable
              columns={[
                { key: 'name', header: '名称' },
                { key: 'applicationCode', header: '应用代码' },
                { key: 'frontendSourceDirectory', header: '源码根目录' },
              ]}
              data={applications.data ?? []}
              emptyText="尚未创建应用"
              getRowId={(application) => String(application.id)}
              onRowClick={(application) => setSelectedId(application.id)}
              selectedRowId={selected ? String(selected.id) : undefined}
            />
          </section>
          <aside aria-label="前端代码生成命令" className="inspector">
            {selected
              ? <GenerationCommand application={selected} key={selected.id} />
              : <div className="empty-state">选择应用</div>}
          </aside>
        </div>
      </QueryState>
    </div>
  )
}

function GenerationCommand({ application }: Readonly<{ application: Application }>) {
  const queryClient = useQueryClient()
  const [selectedCodes, setSelectedCodes] = useState<string[]>([])
  const [sourceDirectory, setSourceDirectory] = useState(application.frontendSourceDirectory ?? '')
  const [copied, setCopied] = useState(false)
  const models = useQuery({
    queryKey: ['frontend-generation-models', application.id, application.libraryIds],
    queryFn: () => fetchFrontendGenerationModels(application.libraryIds),
  })
  const command = selectedCodes.length
    ? `npm run studio:generate -- ${selectedCodes.join(' ')}`
    : ''
  const normalizedDirectory = sourceDirectory.trim()
  const pathSaved = normalizedDirectory === (application.frontendSourceDirectory ?? '')
  const savePath = useMutation({
    mutationFn: () => persistFrontendSourceDirectory(application, sourceDirectory),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['applications'] })
    },
  })
  const successMessage = copied ? '命令已复制' : savePath.isSuccess ? '路径已保存' : ''

  function selectModel(modelCode: string, selected: boolean) {
    setCopied(false)
    setSelectedCodes((current) => selected
      ? [...new Set([...current, modelCode])]
      : current.filter((candidate) => candidate !== modelCode))
  }

  async function copyCommand() {
    await navigator.clipboard.writeText(command)
    setCopied(true)
  }

  return (
    <div className="metadata-form">
      <div className="inspector-heading"><h2>{application.name}</h2></div>
      <header className="resource-section-heading">
        <strong>前端项目</strong>
        <CatalogAction
          disabled={savePath.isPending || pathSaved || !normalizedDirectory}
          elementKey="studio.frontend-generation.save"
          onClick={() => savePath.mutate()}
        />
      </header>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="frontend-source-directory">前端源码根目录</FieldLabel>
          <Textarea
            id="frontend-source-directory"
            onChange={(event) => {
              setCopied(false)
              savePath.reset()
              setSourceDirectory(event.target.value)
            }}
            placeholder="例如 /workspace/frontend/src/views"
            required
            rows={2}
            value={sourceDirectory}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="frontend-generation-command">npm 命令</FieldLabel>
          <Textarea id="frontend-generation-command" placeholder="选择模型" readOnly rows={2} value={command} />
        </Field>
      </FieldGroup>
      <header className="resource-section-heading">
        <strong>模型</strong>
        <CatalogAction
          disabled={!command || !normalizedDirectory}
          elementKey="studio.frontend-generation.copy"
          onClick={() => { void copyCommand() }}
        />
      </header>
      <QueryState error={models.error} pending={models.isPending}>
        <DataTable
          columns={[
            { key: 'id', header: '选择', cell: (_, model) => <Checkbox aria-label={`生成 ${model.name}`} checked={selectedCodes.includes(model.modelCode)} onCheckedChange={(checked) => selectModel(model.modelCode, checked === true)} /> },
            { key: 'name', header: '名称' },
            { key: 'modelCode', header: '模型代码' },
          ]}
          data={models.data ?? []}
          emptyText="当前应用没有可生成页面的模型"
          getRowId={(model) => String(model.id)}
        />
      </QueryState>
      {savePath.error ? <p className="form-error" role="alert">{savePath.error.message}</p> : null}
      {successMessage ? <p className="form-success" role="status">{successMessage}</p> : null}
    </div>
  )
}
