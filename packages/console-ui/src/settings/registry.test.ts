import { describe, expect, it, vi } from 'vitest'

import { createSettingsRegistry } from './registry'
import type { Settings } from './settings'

describe('设置贡献聚合', () => {
  it('按贡献顺序读取并把保存分发回所属功能', async () => {
    const saveAgent = vi.fn().mockResolvedValue(undefined)
    const savePipeline = vi.fn().mockResolvedValue(undefined)
    const contributions: Settings[] = [
      {
        key: 'pipeline',
        name: '流水线',
        order: 20,
        load: async () => [{ field: 'pipeline.repository', description: '代码仓库地址', value: '仓库', appId: 7 }],
        save: savePipeline,
      },
      {
        key: 'agent',
        name: '智能体',
        order: 10,
        load: async () => [{ field: 'agent.baseUrl', description: '模型服务地址', value: '服务', appId: null }],
        save: saveAgent,
      },
    ]
    const registry = createSettingsRegistry(contributions)
    const settings = await registry.load()

    expect(settings.map((setting) => setting.source)).toEqual(['agent', 'pipeline'])
    expect(settings.map((setting) => setting.sourceName)).toEqual(['智能体', '流水线'])
    await registry.save(settings)
    expect(saveAgent).toHaveBeenCalledWith([
      { field: 'agent.baseUrl', description: '模型服务地址', value: '服务', appId: null },
    ])
    expect(savePipeline).toHaveBeenCalledWith([
      { field: 'pipeline.repository', description: '代码仓库地址', value: '仓库', appId: 7 },
    ])
  })

  it('拒绝重复贡献标识', () => {
    const contribution: Settings = { key: 'same', name: '重复', load: async () => [], save: async () => undefined }
    expect(() => createSettingsRegistry([contribution, contribution])).toThrow('设置贡献标识不能重复')
  })
})
