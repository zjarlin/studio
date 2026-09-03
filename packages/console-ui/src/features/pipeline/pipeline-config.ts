import type { StudioApplicationCommand, StudioApplicationView, StudioFrontendPipelineCommand } from '@generated/openapi/models'

export interface FrontendPipelineDraft {
  enabled: boolean
  repositoryUrl: string
}

export function createFrontendPipelineDraft(application?: StudioApplicationView | null): FrontendPipelineDraft {
  const saved = readFrontendPipeline(application)
  return {
    enabled: Boolean(saved),
    repositoryUrl: saved?.repository?.url ?? '',
  }
}

export function readFrontendPipeline(application?: StudioApplicationView | null): NonNullable<StudioFrontendPipelineCommand> | undefined {
  return application?.pipeline.frontend ?? undefined
}

export function normalizeFrontendPipeline(draft: FrontendPipelineDraft): StudioFrontendPipelineCommand {
  if (!draft.enabled) return null
  return {
    repository: {
      url: draft.repositoryUrl.trim(),
    },
  }
}

export function validateFrontendPipeline(config: StudioFrontendPipelineCommand): string[] {
  if (!config) return []
  return config.repository?.url ? [] : ['前端仓库地址不能为空']
}

export function toPipelineApplicationCommand(
  application: NonNullable<StudioApplicationView>,
  frontendPipeline: StudioFrontendPipelineCommand,
): StudioApplicationCommand {
  return {
    id: application.id,
    applicationCode: application.applicationCode,
    name: application.name,
    identityMode: application.identityMode,
    libraryIds: application.libraryIds,
    infrastructure: application.infrastructure,
    configuration: application.configuration,
    frontendSourceDirectory: application.frontendSourceDirectory,
    status: application.status,
    pipeline: {
      ...application.pipeline,
      frontend: frontendPipeline,
    },
  }
}
