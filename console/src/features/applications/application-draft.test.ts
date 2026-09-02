import { describe, expect, it } from 'vitest'

import { applicationViewToCommand, createApplicationDraft } from './application-draft'

describe('application drafts', () => {
  it('keeps pipeline configuration when editing an application', () => {
    const command = applicationViewToCommand({
      id: 7,
      applicationCode: 'billing',
      name: 'Billing',
      identityMode: 'LOCAL',
      libraryIds: [3],
      infrastructure: [],
      configuration: [],
      pipeline: {
        backend: { url: 'https://git.example/billing.git', branch: 'release', contextPath: 'backend' },
        frontend: null,
      },
      status: 1,
      contributorId: 'me',
    })

    expect(command.pipeline?.backend?.branch).toBe('release')
    expect(command.pipeline?.backend?.contextPath).toBe('backend')
  })

  it('starts with a complete pipeline shape', () => {
    expect(createApplicationDraft().pipeline).toEqual({
      backend: { url: null, branch: 'main', contextPath: '.' },
      frontend: null,
    })
  })
})
