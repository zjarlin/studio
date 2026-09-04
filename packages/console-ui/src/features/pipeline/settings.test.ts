import { beforeEach, describe, expect, it, vi } from 'vitest'

import pipelineSettings from './settings'

const api = vi.hoisted(() => ({
  applications: vi.fn(),
  save: vi.fn(),
}))

vi.mock('@/features/applications/commands', () => ({ fetchApplications: api.applications }))
vi.mock('./commands', () => ({ persistFrontendPipeline: api.save }))

const application = {
  id: 7,
  pipeline: { frontend: { repository: { url: '原仓库' } } },
}

beforeEach(() => {
  api.applications.mockReset()
  api.save.mockReset()
  api.applications.mockResolvedValue([application])
})

describe('流水线设置贡献', () => {
  it('按应用编号贡献仓库地址', async () => {
    await expect(pipelineSettings.load()).resolves.toEqual([
      expect.objectContaining({
        field: 'pipeline.frontend.repository',
        value: '原仓库',
        appId: 7,
      }),
    ])
  })

  it('只保存实际变化的应用', async () => {
    await pipelineSettings.save([
      { field: 'pipeline.frontend.repository', description: '代码仓库地址', value: '原仓库', appId: 7 },
    ])
    expect(api.save).not.toHaveBeenCalled()

    await pipelineSettings.save([
      { field: 'pipeline.frontend.repository', description: '代码仓库地址', value: ' 新仓库 ', appId: 7 },
    ])
    expect(api.save).toHaveBeenCalledWith(application, { repositoryUrl: '新仓库' })
  })
})
