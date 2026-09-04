import type { StudioApplicationCommand, StudioApplicationView, StudioFrontendPipelineCommand } from '@generated/openapi/models'

export interface FrontendPipelineDraft {
  repositoryUrl: string
}

export function createFrontendPipelineDraft(application?: StudioApplicationView | null): FrontendPipelineDraft {
  return {
    repositoryUrl: application?.pipeline.frontend?.repository?.url ?? '',
  }
}

export function normalizeFrontendPipeline(draft: FrontendPipelineDraft): NonNullable<StudioFrontendPipelineCommand> {
  return {
    repository: {
      url: draft.repositoryUrl.trim(),
    },
  }
}

export function validateFrontendPipeline(config: NonNullable<StudioFrontendPipelineCommand>): string[] {
  return config.repository?.url ? [] : ['前端仓库地址不能为空']
}

export function toPipelineApplicationCommand(
  application: NonNullable<StudioApplicationView>,
  frontendPipeline: NonNullable<StudioFrontendPipelineCommand>,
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
    backendMigrationDirectory: application.backendMigrationDirectory,
    status: application.status,
    pipeline: {
      ...application.pipeline,
      frontend: frontendPipeline,
    },
  }
}
