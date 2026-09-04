import { beforeEach, describe, expect, it, vi } from 'vitest'

import agentSettings from './settings'

const api = vi.hoisted(() => ({
  get: vi.fn(),
  update: vi.fn(),
}))

vi.mock('@generated/openapi/client', () => ({
  getAgentSettings: api.get,
  updateAgentSettings: api.update,
}))

vi.mock('@/lib/application-client', () => ({
  applicationRequestOptions: vi.fn().mockResolvedValue({ baseUrl: '/应用接口' }),
}))

beforeEach(() => {
  api.get.mockReset()
  api.update.mockReset()
})

describe('智能体设置贡献', () => {
  it('不向通用设置面板暴露已保存密钥', async () => {
    api.get.mockResolvedValue({
      code: 0,
      msg: '',
      data: { baseUrl: '服务地址', apiKeyConfigured: true, apiKeyMasked: '已隐藏' },
    })

    const settings = await agentSettings.load()

    expect(settings).toEqual([
      expect.objectContaining({ field: 'agent.baseUrl', value: '服务地址', appId: null }),
      expect.objectContaining({ field: 'agent.apiKey', value: '', appId: null, sensitive: true }),
    ])
  })

  it('将两项设置合并回智能体接口', async () => {
    api.update.mockResolvedValue({ code: 0, msg: '', data: { baseUrl: '新地址', apiKeyConfigured: true } })

    await agentSettings.save([
      { field: 'agent.baseUrl', description: '服务地址', value: ' 新地址 ', appId: null },
      { field: 'agent.apiKey', description: '访问密钥', value: ' 新密钥 ', appId: null },
    ])

    expect(api.update).toHaveBeenCalledWith(
      { baseUrl: '新地址', apiKey: '新密钥' },
      { baseUrl: '/应用接口' },
    )
  })
})
