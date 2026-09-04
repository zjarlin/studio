import { describe, expect, it } from 'vitest'

import { settingsContributions } from './contributions'

describe('设置贡献发现', () => {
  it('按约定发现智能体和流水线设置', () => {
    expect(settingsContributions.map((contribution) => contribution.key)).toEqual(['agent', 'pipeline'])
  })
})
