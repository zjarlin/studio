import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { StudioApplicationView } from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { DataTable } from '@/components/composed/data-table/data-table'
import { QueryState } from '@/components/composed/query-state/query-state'
import { PageHeader } from '@/components/composed/page-header/page-header'
import type { ConsolePageProps } from '@/spi'
import { Checkbox } from '@platform/ui/components/generated/shadcn/checkbox'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

import { fetchApplications } from '@/features/applications/commands'

import { persistFrontendPipeline } from './commands'
import {
  createFrontendPipelineDraft,
  readFrontendPipeline,
  type FrontendPipelineDraft,
} from './pipeline-config'

type Application = NonNullable<StudioApplicationView>
type ApplicationRow = Application & { pipelineState: string }

export default function PipelinePage({ route }: ConsolePageProps) {
  const queryClient = useQueryClient()
  const applications = useQuery({ queryKey: ['applications'], queryFn: fetchApplications })
  const [selectedId, setSelectedId] = useState<number>()
  const selected = applications.data?.find((item) => item.id === selectedId) ?? applications.data?.[0]
  const save = useMutation({
    mutationFn: ({ application, draft }: { application: Application; draft: FrontendPipelineDraft }) => persistFrontendPipeline(application, draft),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['applications'] })
    },
  })

  const rows: ApplicationRow[] = (applications.data ?? []).map((application) => ({
    ...application,
    pipelineState: readFrontendPipeline(application) ? '已启用' : '未启用',
  }))

  return (
    <div className="page-frame">
      <PageHeader route={route} />
      <QueryState error={applications.error} pending={applications.isPending}>
        <div className="workspace-grid">
          <section aria-label="应用流水线目录" className="workspace-main">
            <DataTable
              columns={[
                { key: 'name', header: '名称' },
                { key: 'applicationCode', header: '代码' },
                { key: 'pipelineState', header: '前端流水线' },
              ]}
              data={rows}
              emptyText="尚未创建应用"
              getRowId={(item) => String(item.id)}
              onRowClick={(item) => { setSelectedId(item.id); save.reset() }}
              selectedRowId={selected ? String(selected.id) : undefined}
            />
          </section>
          <aside aria-label="前端流水线配置" className="inspector">
            {selected ? <PipelineEditor application={selected} error={save.error} key={selected.id} onSave={(draft) => save.mutate({ application: selected, draft })} pending={save.isPending} saveSuccess={save.isSuccess} /> : <div className="empty-state">选择应用开始配置</div>}
          </aside>
        </div>
      </QueryState>
    </div>
  )
}

function PipelineEditor({ application, error, onSave, pending, saveSuccess }: Readonly<{
  application: Application
  error: Error | null
  onSave: (draft: FrontendPipelineDraft) => void
  pending: boolean
  saveSuccess: boolean
}>) {
  const [draft, setDraft] = useState(() => createFrontendPipelineDraft(application))
  const update = <K extends keyof FrontendPipelineDraft>(key: K, value: FrontendPipelineDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  return (
    <form className="metadata-form" onSubmit={(event) => { event.preventDefault(); onSave(draft) }}>
      <div className="inspector-heading">
        <div className="eyebrow">TeamCity</div>
        <h2>{application.name}</h2>
        <p>前端流水线由 teamcity-compiler 按仓库约定生成。</p>
      </div>
      <FieldGroup>
        <Field orientation="horizontal">
          <Checkbox checked={draft.enabled} id="frontend-pipeline-enabled" onCheckedChange={(checked) => update('enabled', checked === true)} />
          <FieldLabel htmlFor="frontend-pipeline-enabled">启用前端流水线</FieldLabel>
        </Field>
        <Field>
          <FieldLabel htmlFor="frontend-repository-url">仓库地址</FieldLabel>
          <Input disabled={!draft.enabled} id="frontend-repository-url" onChange={(event) => update('repositoryUrl', event.target.value)} placeholder="填写前端 Git 仓库地址" required={draft.enabled} value={draft.repositoryUrl} />
          <FieldDescription>约定：main 分支、仓库根目录、pnpm 构建、dist 制品。</FieldDescription>
        </Field>
      </FieldGroup>
      {error && <p className="form-error" role="alert">{error.message}</p>}
      {saveSuccess && <p className="form-success" role="status">流水线配置已保存</p>}
      <p className="form-hint">保存后重新生成应用预览，确认 `.teamcity` 设置中的前端 VCS 根、步骤和制品规则。</p>
      <footer className="metadata-form-actions">
        <CatalogAction disabled={pending} elementKey="studio.pipeline.reset" onClick={() => setDraft(createFrontendPipelineDraft(application))} />
        <CatalogAction disabled={pending} elementKey="studio.pipeline.save" type="submit" variant="primary" />
      </footer>
    </form>
  )
}
