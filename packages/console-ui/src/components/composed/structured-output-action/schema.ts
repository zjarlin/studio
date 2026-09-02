import type { AgentDefinitionSettingsCommand, AgentStructuredOutputCommandSchema } from '@generated/openapi/models'

import type { StructuredOutputSettings } from './commands'

export function settingsCommand(
  settings: StructuredOutputSettings,
  schemaText: string,
): AgentDefinitionSettingsCommand {
  const schema = parseSchema(schemaText)
  return {
    modelCode: settings.modelCode.trim(),
    instructions: settings.instructions.trim(),
    structuredOutput: {
      ...settings.structuredOutput,
      name: settings.structuredOutput.name.trim(),
      schema,
      strict: true,
    },
  }
}

export function formatSchema(value: AgentStructuredOutputCommandSchema): string {
  return JSON.stringify(value, null, 2)
}

function parseSchema(value: string): AgentStructuredOutputCommandSchema {
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch (error) {
    const message = error instanceof Error ? error.message : '格式错误'
    throw new Error(`输出 Schema 不是合法 JSON：${message}`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('输出 Schema 必须是 JSON 对象')
  }
  if ((parsed as Record<string, unknown>).type !== 'object') {
    throw new Error('输出 Schema 根节点 type 必须是 object')
  }
  return parsed as AgentStructuredOutputCommandSchema
}
