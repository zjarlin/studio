import { describe, expect, it } from 'vitest'

import { formatSchema, settingsCommand } from './schema'

describe('structured output settings schema', () => {
  it('normalizes the editable command and rejects non-object schemas', () => {
    const command = settingsCommand({
      agentCode: 'constantItemCompletion',
      name: '常量项补全',
      modelCode: ' model-test ',
      instructions: ' 补全当前常量 ',
      structuredOutput: {
        name: ' constant_item_completion ',
        schema: { type: 'object', properties: {} },
      },
    }, '{"type":"object","properties":{}}')

    expect(command.modelCode).toBe('model-test')
    expect(command.instructions).toBe('补全当前常量')
    expect(command.structuredOutput.name).toBe('constant_item_completion')
    expect(command.structuredOutput.strict).toBe(true)
    expect(formatSchema(command.structuredOutput.schema)).toContain('"type": "object"')
    expect(() => settingsCommand({
      agentCode: 'constantItemCompletion',
      name: '常量项补全',
      modelCode: 'model-test',
      instructions: '补全当前常量',
      structuredOutput: command.structuredOutput,
    }, '{"type":"array"}')).toThrow('根节点 type 必须是 object')
  })
})
