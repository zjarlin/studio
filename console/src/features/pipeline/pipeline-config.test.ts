import { describe, expect, it } from 'vitest'

import { createFrontendPipelineDraft, normalizeFrontendPipeline, readFrontendPipeline, toPipelineApplicationCommand, validateFrontendPipeline } from './pipeline-config'

describe('frontend pipeline configuration', () => {
  it('starts disabled without inventing repository values', () => {
    expect(createFrontendPipelineDraft()).toEqual({
      enabled: false,
      repositoryUrl: '',
      branch: 'main',
      contextPath: '.',
      installCommand: '',
      testCommand: '',
      buildCommand: '',
      artifactDirectory: '',
    })
  })

  it('normalizes enabled values and reports missing generator inputs', () => {
    const config = normalizeFrontendPipeline({
      enabled: true,
      repositoryUrl: '  https://git.example.test/frontend.git ',
      branch: ' main ',
      contextPath: ' . ',
      installCommand: ' pnpm install ',
      testCommand: '',
      buildCommand: ' pnpm build ',
      artifactDirectory: ' dist ',
    })
    expect(config).toEqual({
      repository: {
        url: 'https://git.example.test/frontend.git',
        branch: 'main',
        contextPath: '.',
      },
      installCommand: 'pnpm install',
      testCommand: null,
      buildCommand: 'pnpm build',
      artifactDirectory: 'dist',
    })
    if (!config) return
    expect(validateFrontendPipeline(config)).toEqual([])
    expect(validateFrontendPipeline({ ...config, buildCommand: '' })).toEqual(['构建命令不能为空'])
  })

  it('reads only the declared frontend pipeline shape', () => {
    const application = { pipeline: { frontend: { repository: { url: 'repo', branch: 'main', contextPath: '.' }, installCommand: 'install', testCommand: null, buildCommand: 'build', artifactDirectory: 'dist', ignored: 'value' } } }
    expect(readFrontendPipeline(application as never)).toEqual({
      repository: {
        url: 'repo',
        branch: 'main',
        contextPath: '.',
      },
      installCommand: 'install',
      testCommand: null,
      buildCommand: 'build',
      artifactDirectory: 'dist',
    })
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
      status: 1,
      pipeline: { backend: { url: 'backend', branch: 'main', contextPath: '.' } },
    }
    const command = toPipelineApplicationCommand(application as never, {
      repository: { url: 'frontend', branch: 'develop', contextPath: 'web' },
      installCommand: 'install',
      testCommand: null,
      buildCommand: 'build',
      artifactDirectory: 'dist',
    })
    expect((command as { pipeline?: { backend?: unknown; frontend?: unknown } }).pipeline).toEqual({
      backend: { url: 'backend', branch: 'main', contextPath: '.' },
      frontend: {
        repository: { url: 'frontend', branch: 'develop', contextPath: 'web' },
        installCommand: 'install',
        testCommand: null,
        buildCommand: 'build',
        artifactDirectory: 'dist',
      },
    })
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
      backend: { url: null, branch: 'main', contextPath: '.' },
      frontend: null,
    })
  })
})
