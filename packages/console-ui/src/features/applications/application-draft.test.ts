import { describe, expect, it } from 'vitest'

import { applicationViewToCommand, createApplicationDraft, normalizeApplicationCommand } from './application-draft'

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
      frontendSourceDirectory: '/workspace/frontend/src/views',
      backendMigrationDirectory: '/workspace/backend/db/migration',
      status: 1,
      contributorId: 'me',
    })

    expect(command.pipeline?.backend?.branch).toBe('release')
    expect(command.pipeline?.backend?.contextPath).toBe('backend')
    expect(command.frontendSourceDirectory).toBe('/workspace/frontend/src/views')
    expect(command.backendMigrationDirectory).toBe('/workspace/backend/db/migration')
  })

  it('starts with a complete pipeline shape', () => {
    expect(createApplicationDraft().pipeline).toEqual({
      backend: { url: null, branch: 'main', contextPath: '.' },
      frontend: null,
    })
    expect(createApplicationDraft().frontendSourceDirectory).toBeNull()
    expect(createApplicationDraft().backendMigrationDirectory).toBeNull()
  })

  it('normalizes form values before saving', () => {
    const command = normalizeApplicationCommand({
      applicationCode: '  billing ',
      name: ' Billing ',
      configuration: [{ path: ' app.database.url ', value: ' DB_URL ', defaultValue: '  ' }],
    })

    expect(command.applicationCode).toBe('billing')
    expect(command.name).toBe('Billing')
    expect(command.configuration).toEqual([{ path: 'app.database.url', value: 'DB_URL', defaultValue: null }])
  })
})
