import { expect, test } from 'bun:test'
import { createCodexAgentConfigLoader, parseCodexAgentConfig } from '../backend/agent/codex-config.ts'

const CONFIG = `
model_provider = "company"
model = "configured-model"

[model_providers.company]
base_url = "https://ai.example/v1"
env_key = "COMPANY_AI_TOKEN"
wire_api = "responses"
`

test('Codex 供应商解析复用服务端令牌并允许部署指定 auto-free', () => {
  expect(parseCodexAgentConfig(CONFIG, {
    env: { COMPANY_AI_TOKEN: 'secret-token' },
    model: 'auto-free',
  })).toEqual({
    baseUrl: 'https://ai.example/v1',
    apiKey: 'secret-token',
    model: 'auto-free',
  })
})

test('Codex 静态 Bearer 配置可解析，未引用环境变量时保持缺失供租户补全', () => {
  const source = CONFIG
    .replace('env_key = "COMPANY_AI_TOKEN"', 'experimental_bearer_token = "static-token"')
  expect(parseCodexAgentConfig(source, { env: {} })).toEqual({
    baseUrl: 'https://ai.example/v1',
    apiKey: 'static-token',
    model: 'configured-model',
  })
  expect(parseCodexAgentConfig(CONFIG, { env: {} })).toEqual({
    baseUrl: 'https://ai.example/v1',
    model: 'configured-model',
  })
})

test('Codex 配置文件缺失视为未配置，其他读取错误保留原始原因', async () => {
  const missing = createCodexAgentConfigLoader({
    home: '/config',
    readText: async () => {
      const error = new Error('missing')
      error.name = 'ENOENT'
      Object.assign(error, { code: 'ENOENT' })
      throw error
    },
  })
  await expect(missing()).resolves.toBeUndefined()
  const denied = createCodexAgentConfigLoader({
    home: '/config',
    readText: async () => { throw new Error('permission denied') },
  })
  await expect(denied()).rejects.toThrow('permission denied')
})
