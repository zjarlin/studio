import { useMutation, useQuery } from '@tanstack/react-query'
import { CheckCircle2Icon, CircleAlertIcon } from 'lucide-react'
import { useState } from 'react'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Field, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

import {
  fetchFrontendGenerationModels,
  generateFrontendSources,
} from './commands'
import { GenerationManifest } from './generation-manifest'
import { withTreeTableDependencies } from './generation-plan'
import {
  type FrontendGenerationTarget,
  readSourceDirectory,
  rememberSourceDirectory,
} from './generation-target'
import { ModelPicker } from './model-picker'

export function GenerationWorkbench({
  onTargetChange,
  target,
  targets,
}: Readonly<{
  onTargetChange: (targetKey: string) => void
  target: FrontendGenerationTarget
  targets: FrontendGenerationTarget[]
}>) {
  const [search, setSearch] = useState('')
  const [selectedCodes, setSelectedCodes] = useState<string[]>([])
  const [sourceDirectory, setSourceDirectory] = useState(() => readSourceDirectory(target))
  const models = useQuery({
    queryKey: ['frontend-generation-models', target.key, target.libraryIds],
    queryFn: () => fetchFrontendGenerationModels(target.libraryIds),
  })
  const normalizedDirectory = sourceDirectory.trim()
  const selectedModels = (models.data ?? []).filter((model) => selectedCodes.includes(model.modelCode))
  const plannedModels = withTreeTableDependencies(selectedModels, models.data ?? [])
  const generation = useMutation({
    mutationFn: () => generateFrontendSources({
      applicationId: target.applicationId,
      sourceDirectory: normalizedDirectory,
      modelCodes: selectedCodes,
    }),
  })
  const feedback = generation.data
    ? generationResultMessage(generation.data.createdFiles, generation.data.skippedDirectories, generation.data.menuMigration)
    : generation.error?.message
  const ready = Boolean(normalizedDirectory)

  function selectModel(modelCode: string, selected: boolean) {
    generation.reset()
    setSelectedCodes((current) => selected
      ? [...new Set([...current, modelCode])]
      : current.filter((candidate) => candidate !== modelCode))
  }

  return (
    <section aria-label="前端代码生成工作台" className="generation-workbench">
      <FieldGroup className="generation-context">
        <Field>
          <FieldLabel>应用</FieldLabel>
          <SelectField
            ariaLabel="应用"
            className="generation-application-select"
            onChange={onTargetChange}
            options={targets.map((item) => ({ value: item.key, label: item.name }))}
            value={target.key}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="frontend-source-directory">前端源码根目录</FieldLabel>
          <div className="generation-path-control">
            <Input
              id="frontend-source-directory"
              onChange={(event) => {
                generation.reset()
                const value = event.target.value
                setSourceDirectory(value)
                rememberSourceDirectory(target, value)
              }}
              placeholder="/workspace/frontend/src/views"
              required
              value={sourceDirectory}
            />
          </div>
        </Field>
        <Field data-disabled>
          <FieldLabel htmlFor="backend-migration-directory">后端 Flyway 迁移目录</FieldLabel>
          <Input
            id="backend-migration-directory"
            readOnly
            value={target.backendMigrationDirectory ?? (target.applicationId === undefined ? '当前宿主不写入应用菜单迁移' : '未配置')}
          />
        </Field>
      </FieldGroup>
      <div className="generation-workspace-body">
        <ModelPicker
          error={models.error}
          models={models.data ?? []}
          onSearchChange={setSearch}
          onSelect={selectModel}
          pending={models.isPending}
          search={search}
          selectedCodes={selectedCodes}
        />
        <GenerationManifest models={plannedModels} />
      </div>
      <footer className="generation-footer">
        <div
          className="generation-target-status"
          data-error={Boolean(generation.error)}
          role={generation.error ? 'alert' : 'status'}
        >
          {ready ? <CheckCircle2Icon /> : <CircleAlertIcon />}
          <span>{feedback ?? (ready ? '目标目录已就绪' : '未配置目标目录')}</span>
          {ready && !feedback ? <code>{normalizedDirectory}</code> : null}
        </div>
        <CatalogAction
          disabled={!selectedCodes.length || !ready || generation.isPending}
          elementKey="studio.frontend-generation.generate"
          onClick={() => generation.mutate()}
          variant="primary"
        />
      </footer>
    </section>
  )
}

function generationResultMessage(createdFiles: string[], skippedDirectories: string[], menuMigration?: string | null): string {
  const messages = []
  if (createdFiles.length) messages.push(`已生成 ${createdFiles.length} 个文件`)
  if (skippedDirectories.length) messages.push(`已跳过已有目录：${skippedDirectories.join('、')}`)
  if (menuMigration) messages.push(`菜单 Flyway 已写入：${menuMigration}`)
  return messages.join('；') || '没有需要生成的文件'
}
