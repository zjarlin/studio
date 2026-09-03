import { describe, expect, it } from 'vitest'

import { createFrontendPipelineDraft, normalizeFrontendPipeline, readFrontendPipeline, toPipelineApplicationCommand, validateFrontendPipeline } from './pipeline-config'

describe('frontend pipeline configuration', () => {
  it('starts disabled without inventing repository values', () => {
    expect(createFrontendPipelineDraft()).toEqual({
      enabled: false,
      repositoryUrl: '',
    })
  })

  it('submits only the repository URL and lets the compiler apply conventions', () => {
    const config = normalizeFrontendPipeline({
      enabled: true,
      repositoryUrl: '  https://git.example.test/frontend.git ',
    })
    expect(config).toEqual({
      repository: {
        url: 'https://git.example.test/frontend.git',
      },
    })
    if (!config) return
    expect(validateFrontendPipeline(config)).toEqual([])
    expect(validateFrontendPipeline({ repository: { url: '' } })).toEqual(['前端仓库地址不能为空'])
  })

  it('reads existing frontend pipeline settings', () => {
    const application = { pipeline: { frontend: { repository: { url: 'repo', branch: 'main', contextPath: '.' }, installCommand: 'install', testCommand: null, buildCommand: 'build', artifactDirectory: 'dist', ignored: 'value' } } }
    expect(createFrontendPipelineDraft(application as never)).toEqual({ enabled: true, repositoryUrl: 'repo' })
    expect(readFrontendPipeline(application as never)).toBe(application.pipeline.frontend)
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
  })

  it('sends the default backend context when disabling a new frontend pipeline', () => {
    const application = {
      id: 8,
      applicationCode: 'example-app',
      name: 'Example',
      identityMode: 'EXTERNAL_JWT',
      libraryIds: [],
      infrastructure: [],
      configuration: [],
      status: 1,
    }
    const command = toPipelineApplicationCommand(application as never, null)
    expect(command.pipeline).toEqual({
      frontend: null,
    })
  })
})
