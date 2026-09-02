import { describe, expect, it } from 'vitest'

import {
  applyConstantCompletion,
  canCompleteConstant,
  constantCompletionInput,
} from './constant-completion'

const feature = { id: 1, libraryId: 2, featureCode: 'constant', name: '常量' }
const group = {
  featureId: 1,
  groupCode: 'statusConstants',
  objectName: 'StatusConstants',
  description: '状态常量',
  constants: [],
}

describe('constant completion', () => {
  it('sends row context and preserves user-entered values when applying output', () => {
    const current = { name: '', type: 'STRING', value: '1', description: '开启' }

    expect(canCompleteConstant(current)).toBe(true)
    expect(constantCompletionInput(feature, group, current)).toEqual({
      feature: { code: 'constant', name: '常量' },
      group: { code: 'statusConstants', objectName: 'StatusConstants', description: '状态常量' },
      constant: current,
    })
    expect(applyConstantCompletion(current, {
      name: 'ENABLED',
      type: 'INT',
      value: '2',
      description: '启用状态',
    })).toEqual({ name: 'ENABLED', type: 'INT', value: '1', description: '启用状态' })
  })
})
