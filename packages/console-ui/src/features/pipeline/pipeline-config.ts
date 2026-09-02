import type { StudioApplicationCommand, StudioApplicationView } from '@generated/openapi/models'

export interface FrontendPipelineConfig {
  repository: RepositoryContext
  installCommand: string
  testCommand: string | null
  buildCommand: string
  artifactDirectory: string
}

export interface RepositoryContext {
  url: string | null
  branch: string
  contextPath: string
}

export interface ApplicationPipelineConfig {
  backend?: RepositoryContext
  frontend?: FrontendPipelineConfig | null
  [key: string]: unknown
}

export interface FrontendPipelineDraft {
  enabled: boolean
  repositoryUrl: string
  branch: string
  contextPath: string
  installCommand: string
  testCommand: string
  buildCommand: string
  artifactDirectory: string
}

export type PipelineApplicationCommand = Omit<StudioApplicationCommand, 'pipeline'> & {
  pipeline?: ApplicationPipelineConfig
}

export function createFrontendPipelineDraft(application?: StudioApplicationView | null): FrontendPipelineDraft {
  const saved = readFrontendPipeline(application)
  return {
    enabled: Boolean(saved),
    repositoryUrl: saved?.repository.url ?? '',
    branch: saved?.repository.branch ?? 'main',
    contextPath: saved?.repository.contextPath ?? '.',
    installCommand: saved?.installCommand ?? '',
    testCommand: saved?.testCommand ?? '',
    buildCommand: saved?.buildCommand ?? '',
    artifactDirectory: saved?.artifactDirectory ?? '',
  }
}

export function readFrontendPipeline(application?: StudioApplicationView | null): FrontendPipelineConfig | undefined {
  const pipeline = (application as { pipeline?: unknown } | null | undefined)?.pipeline
  if (!isObject(pipeline) || !isObject(pipeline.frontend)) return undefined
  const value = pipeline.frontend
  const repository = isObject(value.repository) ? value.repository : undefined
  if (!repository) return undefined
  return {
    repository: {
      url: stringValue(repository.url),
      branch: stringValue(repository.branch),
      contextPath: stringValue(repository.contextPath),
    },
    installCommand: stringValue(value.installCommand),
    testCommand: nullableString(value.testCommand),
    buildCommand: stringValue(value.buildCommand),
    artifactDirectory: stringValue(value.artifactDirectory),
  }
}

export function normalizeFrontendPipeline(draft: FrontendPipelineDraft): FrontendPipelineConfig | null {
  if (!draft.enabled) return null
  return {
    repository: {
      url: draft.repositoryUrl.trim(),
      branch: draft.branch.trim(),
      contextPath: draft.contextPath.trim(),
    },
    installCommand: draft.installCommand.trim(),
    testCommand: draft.testCommand.trim() || null,
    buildCommand: draft.buildCommand.trim(),
    artifactDirectory: draft.artifactDirectory.trim(),
  }
}

export function validateFrontendPipeline(config: FrontendPipelineConfig | null): string[] {
  if (!config) return []
  const errors: string[] = []
  if (!config.repository.url) errors.push('前端仓库地址不能为空')
  if (!config.repository.branch) errors.push('分支不能为空')
  if (!config.repository.contextPath) errors.push('工作目录不能为空')
  if (!config.installCommand) errors.push('安装命令不能为空')
  if (!config.buildCommand) errors.push('构建命令不能为空')
  if (!config.artifactDirectory) errors.push('制品目录不能为空')
  return errors
}

export function toPipelineApplicationCommand(
  application: NonNullable<StudioApplicationView>,
  frontendPipeline: FrontendPipelineConfig | null,
): PipelineApplicationCommand {
  const existingPipeline = readPipeline(application)
  const pipeline = {
    backend: existingPipeline?.backend ?? defaultRepositoryContext(),
    ...(existingPipeline ?? {}),
    frontend: frontendPipeline,
  }
  return {
    id: application.id,
    applicationCode: application.applicationCode,
    name: application.name,
    identityMode: application.identityMode,
    libraryIds: application.libraryIds,
    infrastructure: application.infrastructure,
    configuration: application.configuration,
    status: application.status,
    pipeline,
  }
}

function defaultRepositoryContext(): RepositoryContext {
  return { url: null, branch: 'main', contextPath: '.' }
}

function readPipeline(application: NonNullable<StudioApplicationView>): ApplicationPipelineConfig | undefined {
  const value = (application as { pipeline?: unknown }).pipeline
  return isObject(value) ? value as ApplicationPipelineConfig : undefined
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function nullableString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
