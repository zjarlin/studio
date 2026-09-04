import { describe, expect, it } from 'vitest'

import { createFrontendPipelineDraft, normalizeFrontendPipeline, toPipelineApplicationCommand, validateFrontendPipeline } from './pipeline-config'

describe('frontend pipeline configuration', () => {
  it('starts without inventing a repository URL', () => {
    expect(createFrontendPipelineDraft()).toEqual({
      repositoryUrl: '',
    })
  })

  it('submits only the repository URL and lets the compiler apply conventions', () => {
    const config = normalizeFrontendPipeline({
      repositoryUrl: '  https://git.example.test/frontend.git ',
    })
    expect(config).toEqual({
      repository: {
        url: 'https://git.example.test/frontend.git',
      },
    })
    expect(validateFrontendPipeline(config)).toEqual([])
    expect(validateFrontendPipeline({ repository: { url: '' } })).toEqual(['前端仓库地址不能为空'])
  })

  it('reads existing frontend pipeline settings', () => {
    const application = { pipeline: { frontend: { repository: { url: 'repo' } } } }
    expect(createFrontendPipelineDraft(application as never)).toEqual({ repositoryUrl: 'repo' })
  })

  it('keeps the backend repository context when saving frontend settings', () => {
    const application = {
      id: 7,
      applicationCode: 'example-app',
      name: 'Example',
      identityMode: 'EXTERNAL_JWT',
      libraryIds: [],
      infrastructure: [],
      configuration: [],
      frontendSourceDirectory: '/workspace/frontend/src/views',
      backendMigrationDirectory: '/workspace/backend/db/migration',
      status: 1,
      pipeline: { backend: { url: 'backend', branch: 'main', contextPath: '.' } },
    }
    const command = toPipelineApplicationCommand(application as never, {
      repository: { url: 'frontend' },
    })
    expect((command as { pipeline?: { backend?: unknown; frontend?: unknown } }).pipeline).toEqual({
      backend: { url: 'backend', branch: 'main', contextPath: '.' },
      frontend: {
        repository: { url: 'frontend' },
      },
    })
    expect(command.frontendSourceDirectory).toBe('/workspace/frontend/src/views')
    expect(command.backendMigrationDirectory).toBe('/workspace/backend/db/migration')
  })

})
