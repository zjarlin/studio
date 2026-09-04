import type { StudioApplicationView, StudioClientConfig } from '@generated/openapi/models'

export interface FrontendGenerationTarget {
  key: string
  name: string
  applicationId?: number
  libraryIds?: number[]
  sourceDirectory?: string
  backendMigrationDirectory?: string
}

export function currentGenerationTarget(config: NonNullable<StudioClientConfig>): FrontendGenerationTarget | undefined {
  const applicationId = config.applicationId ?? (config.hostApplication ? config.contributorId : undefined)
  if (!applicationId) return undefined
  return {
    key: `current:${applicationId}`,
    name: `${config.hostApplication ? config.displayName : applicationId}（当前）`,
  }
}

export function applicationGenerationTarget(application: NonNullable<StudioApplicationView>): FrontendGenerationTarget {
  return {
    key: `application:${application.id}`,
    name: application.name,
    applicationId: application.id,
    libraryIds: application.libraryIds,
    sourceDirectory: application.frontendSourceDirectory ?? undefined,
    backendMigrationDirectory: application.backendMigrationDirectory ?? undefined,
  }
}

export function readSourceDirectory(target: FrontendGenerationTarget): string {
  if (typeof window === 'undefined') return target.sourceDirectory ?? ''
  return window.localStorage.getItem(storageKey(target.key)) ?? target.sourceDirectory ?? ''
}

export function rememberSourceDirectory(target: FrontendGenerationTarget, sourceDirectory: string) {
  if (typeof window !== 'undefined') window.localStorage.setItem(storageKey(target.key), sourceDirectory)
}

function storageKey(targetKey: string): string {
  return `studio.frontend-generation.directory.v1.${targetKey}`
}
