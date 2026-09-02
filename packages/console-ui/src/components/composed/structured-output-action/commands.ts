import {
  generateAgentStructuredOutput,
  getAgentDefinitionSettings,
  listAgentModels,
  updateAgentDefinitionSettings,
} from '@generated/openapi/client'
import type {
  AgentDefinitionSettingsCommand,
  AgentDefinitionSettingsView,
  AgentProviderModel,
  AgentStructuredOutputRequestInput,
  GenerateAgentStructuredOutput200Data,
} from '@generated/openapi/models'

import { applicationRequestOptions } from '@/lib/application-client'
import { requireApiData } from '@/lib/http'

export type StructuredOutputInput = AgentStructuredOutputRequestInput
export type StructuredOutputResult = NonNullable<GenerateAgentStructuredOutput200Data>
export type StructuredOutputSettings = NonNullable<AgentDefinitionSettingsView>

export async function fetchStructuredOutputSettings(agentCode: string): Promise<StructuredOutputSettings> {
  const options = await applicationRequestOptions()
  return requireApiData(
    await getAgentDefinitionSettings(agentCode, options),
    '结构化输出设置响应缺少 data',
  )
}

export async function fetchStructuredOutputModels(): Promise<AgentProviderModel[]> {
  const options = await applicationRequestOptions()
  return requireApiData(await listAgentModels(options), 'Agent 模型响应缺少 data')
}

export async function saveStructuredOutputSettings(
  agentCode: string,
  command: AgentDefinitionSettingsCommand,
): Promise<StructuredOutputSettings> {
  const options = await applicationRequestOptions()
  return requireApiData(
    await updateAgentDefinitionSettings(agentCode, command, options),
    '结构化输出设置保存响应缺少 data',
  )
}

export async function generateStructuredOutput(
  agentCode: string,
  input: StructuredOutputInput,
): Promise<StructuredOutputResult> {
  const options = await applicationRequestOptions()
  return requireApiData(
    await generateAgentStructuredOutput({ agentCode, input }, options),
    '结构化输出响应缺少 data',
  )
}
