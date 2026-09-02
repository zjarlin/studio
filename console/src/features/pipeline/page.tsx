import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { StudioApplicationView } from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { DataTable } from '@/components/composed/data-table/data-table'
import { QueryState } from '@/components/composed/query-state/query-state'
import { PageHeader } from '@/components/composed/page-header/page-header'
import type { CatalogPageProps } from '@/features/page-registry'
import { Checkbox } from '@platform/ui/components/generated/shadcn/checkbox'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Textarea } from '@platform/ui/components/generated/shadcn/textarea'

import { fetchApplications } from '@/features/applications/commands'

import { persistFrontendPipeline } from './commands'
import {
  createFrontendPipelineDraft,
  readFrontendPipeline,
  type FrontendPipelineDraft,
} from './pipeline-config'

type Application = NonNullable<StudioApplicationView>
type ApplicationRow = Application & { pipelineState: string }

export default function PipelinePage({ route }: CatalogPageProps) {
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
        <p>前端仓库单独检出并生成构建制品，仓库凭据由 TeamCity VCS 根配置提供。</p>
      </div>
      <FieldGroup>
        <Field orientation="horizontal">
          <Checkbox checked={draft.enabled} id="frontend-pipeline-enabled" onCheckedChange={(checked) => update('enabled', checked === true)} />
          <FieldLabel htmlFor="frontend-pipeline-enabled">启用前端流水线</FieldLabel>
        </Field>
        <Field>
          <FieldLabel htmlFor="frontend-repository-url">仓库地址</FieldLabel>
          <Input disabled={!draft.enabled} id="frontend-repository-url" onChange={(event) => update('repositoryUrl', event.target.value)} placeholder="填写前端 Git 仓库地址" required={draft.enabled} value={draft.repositoryUrl} />
          <FieldDescription>由生成器写入 TeamCity VCS 根，不在 Studio 保存凭据。</FieldDescription>
        </Field>
        <div className="metadata-form-grid">
          <Field>
            <FieldLabel htmlFor="frontend-branch">分支</FieldLabel>
            <Input disabled={!draft.enabled} id="frontend-branch" onChange={(event) => update('branch', event.target.value)} placeholder="例如 main" required={draft.enabled} value={draft.branch} />
          </Field>
          <Field>
            <FieldLabel htmlFor="frontend-context-path">工作目录</FieldLabel>
            <Input disabled={!draft.enabled} id="frontend-context-path" onChange={(event) => update('contextPath', event.target.value)} placeholder="仓库根目录或相对目录" required={draft.enabled} value={draft.contextPath} />
          </Field>
        </div>
      </FieldGroup>
      <section className="resource-subsection">
        <header className="resource-section-heading"><strong>构建步骤</strong><span>按顺序执行安装、测试和构建命令</span></header>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="frontend-install-command">安装命令</FieldLabel>
            <Textarea disabled={!draft.enabled} id="frontend-install-command" onChange={(event) => update('installCommand', event.target.value)} placeholder="填写依赖安装命令" required={draft.enabled} rows={2} value={draft.installCommand} />
          </Field>
          <Field>
            <FieldLabel htmlFor="frontend-test-command">测试命令</FieldLabel>
            <Textarea disabled={!draft.enabled} id="frontend-test-command" onChange={(event) => update('testCommand', event.target.value)} placeholder="可选，留空表示跳过测试" rows={2} value={draft.testCommand} />
          </Field>
          <Field>
            <FieldLabel htmlFor="frontend-build-command">构建命令</FieldLabel>
            <Textarea disabled={!draft.enabled} id="frontend-build-command" onChange={(event) => update('buildCommand', event.target.value)} placeholder="填写生产构建命令" required={draft.enabled} rows={2} value={draft.buildCommand} />
          </Field>
          <Field>
            <FieldLabel htmlFor="frontend-artifact-directory">制品目录</FieldLabel>
            <Input disabled={!draft.enabled} id="frontend-artifact-directory" onChange={(event) => update('artifactDirectory', event.target.value)} placeholder="相对于工作目录的制品目录" required={draft.enabled} value={draft.artifactDirectory} />
          </Field>
        </FieldGroup>
      </section>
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
