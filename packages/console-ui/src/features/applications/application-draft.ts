import type { StudioApplicationCommand, StudioApplicationView } from '@generated/openapi/models'

type Application = NonNullable<StudioApplicationView>

export function applicationViewToCommand(application: Application): StudioApplicationCommand {
  return {
    id: application.id,
    applicationCode: application.applicationCode,
    name: application.name,
    identityMode: application.identityMode,
    libraryIds: application.libraryIds,
    infrastructure: application.infrastructure,
    configuration: application.configuration,
    pipeline: application.pipeline,
    status: application.status,
  }
}

export function createApplicationDraft(): StudioApplicationCommand {
  return {
    applicationCode: 'example-app',
    name: '示例应用',
    identityMode: 'EXTERNAL_JWT',
    libraryIds: [],
    infrastructure: [],
    configuration: [],
    pipeline: {
      backend: { url: null, branch: 'main', contextPath: '.' },
      frontend: null,
    },
    status: 1,
  }
}
