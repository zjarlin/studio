import { expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { ConfigCenterService } from '@zjarlin/config-center/shared'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { AgentCredentialCipher } from '../backend/service/agent-credential-cipher.ts'
import { AgentStore } from '../backend/service/agent-store.ts'
import { PiAgentRuntime } from '../backend/service/pi-agent-runtime.ts'
import type { PiAgentSessionConfig, PiAgentSessionHandle } from '../backend/service/pi-agent-session.ts'

interface FixtureOptions {
  readonly center?: Record<string, string> | (() => Record<string, string>)
  readonly settings?: { readonly baseUrl: string; readonly encryptedApiKey: string } | null
  readonly decrypt?: (value: string) => Promise<string>
  readonly definition?: { readonly modelCode: string; readonly instructions: string } | null
}

function fixture(options: FixtureOptions) {
  const calls = { listEnv: 0, settings: 0, decrypt: 0, definition: 0, opened: [] as PiAgentSessionConfig[] }
  const center = {
    async getEnv() { throw new Error('PiAgentRuntime 应一次 listEnv 读取，不逐键查询') },
    async listEnv() {
      calls.listEnv += 1
      return typeof options.center === 'function' ? options.center() : (options.center ?? {})
    },
  }
  const store = {
    async settings() {
      calls.settings += 1
      return options.settings ?? null
    },
    async enabledDefinition() {
      calls.definition += 1
      return options.definition ?? null
    },
  }
  const cipher = {
    async decrypt(value: string) {
      calls.decrypt += 1
      if (options.decrypt !== undefined) return options.decrypt(value)
      return `plain:${value}`
    },
  }
  const handle: PiAgentSessionHandle = {
    async prompt() { return '' },
    async dispose() {},
  }
  const runtime = new PiAgentRuntime(
    store as never,
    cipher as never,
    center as never,
    async (config) => {
      calls.opened.push(config)
      return handle
    },
  )
  return { runtime, calls }
}

test('每次 open 都动态读取配置中心：保存后立即生效，配置齐全时不摸旧表也不解密', async () => {
  let current: Record<string, string> = {
    PI_BASE_URL: ' https://center.example/v1 ',
    PI_API_KEY: ' sk-center-1 ',
    PI_MODEL: ' gpt-center ',
  }
  const { runtime, calls } = fixture({
    center: () => current,
    settings: null,
    decrypt: async () => { throw new Error('配置中心已有 Key，不应解密旧表') },
  })

  await runtime.open({})
  current = {
    PI_BASE_URL: 'https://center.example/v2',
    PI_API_KEY: 'sk-center-2',
    PI_MODEL: 'gpt-center-2',
  }
  await runtime.open({})

  expect(calls.listEnv).toBe(2)
  expect(calls.settings).toBe(0)
  expect(calls.decrypt).toBe(0)
  expect(calls.opened[0]).toMatchObject({
    baseUrl: 'https://center.example/v1',
    apiKey: 'sk-center-1',
    model: 'gpt-center',
  })
  expect(calls.opened[1]).toMatchObject({
    baseUrl: 'https://center.example/v2',
    apiKey: 'sk-center-2',
    model: 'gpt-center-2',
  })
})

test('模型优先级：request.model > PI_MODEL > 智能体定义；提示词仍拼定义指令', async () => {
  let env: Record<string, string> = {
    PI_BASE_URL: 'https://center.example', PI_API_KEY: 'sk', PI_MODEL: 'center-model',
  }
  const { runtime, calls } = fixture({
    center: () => env,
    definition: { modelCode: 'definition-model', instructions: '定义指令' },
  })

  await runtime.open({ agentCode: 'page:notice', prompt: '页面提示词', model: '  request-model  ' })
  expect(calls.opened[0]).toMatchObject({
    model: 'request-model',
    prompt: '页面提示词\n\n定义指令',
  })

  await runtime.open({ agentCode: 'page:notice' })
  expect(calls.opened[1]).toMatchObject({ model: 'center-model', prompt: '定义指令' })

  env = { PI_BASE_URL: 'https://center.example', PI_API_KEY: 'sk' }
  await runtime.open({ agentCode: 'page:notice' })
  expect(calls.opened[2]).toMatchObject({ model: 'definition-model' })
})

test('配置中心未配时回退旧表；旧表密钥解密失败保留原文案', async () => {
  const legacy = fixture({
    center: { PI_BASE_URL: '   ' },
    settings: { baseUrl: 'https://legacy.example', encryptedApiKey: 'cipher' },
  })
  await legacy.runtime.open({ model: 'legacy-model' })
  expect(legacy.calls.opened[0]).toMatchObject({
    baseUrl: 'https://legacy.example',
    apiKey: 'plain:cipher',
    model: 'legacy-model',
  })
  expect(legacy.calls.decrypt).toBe(1)

  const broken = fixture({
    center: {},
    settings: { baseUrl: 'https://legacy.example', encryptedApiKey: 'broken' },
    decrypt: async () => { throw new Error('bad cipher') },
  })
  await expect(broken.runtime.open({ model: 'm' })).rejects.toThrow('已保存的 API Key 无法解密，请重新保存')
})

test('配置中心优先覆盖旧表：只配 PI_API_KEY 时沿用旧表地址且不解密旧密钥', async () => {
  const keyOnly = fixture({
    center: { PI_API_KEY: 'sk-center' },
    settings: { baseUrl: 'https://legacy.example', encryptedApiKey: 'broken' },
    decrypt: async () => { throw new Error('配置中心已有 Key，不应解密旧表') },
  })
  await keyOnly.runtime.open({ model: 'm' })
  expect(keyOnly.calls.opened[0]).toMatchObject({
    baseUrl: 'https://legacy.example',
    apiKey: 'sk-center',
  })
  expect(keyOnly.calls.decrypt).toBe(0)

  const baseOnly = fixture({
    center: { PI_BASE_URL: 'https://center.example' },
    settings: { baseUrl: 'https://legacy.example', encryptedApiKey: 'cipher' },
  })
  await baseOnly.runtime.open({ model: 'm' })
  expect(baseOnly.calls.opened[0]).toMatchObject({
    baseUrl: 'https://center.example',
    apiKey: 'plain:cipher',
  })
})

test('缺少配置时指明缺失键与配置中心入口，缺少模型时提示 PI_MODEL', async () => {
  const empty = fixture({ center: {}, settings: null })
  await expect(empty.runtime.open({ model: 'm' }))
    .rejects.toThrow(/PI_BASE_URL.*PI_API_KEY.*设置中心 → 配置中心 → 智能体 \/ Pi/)

  const noKey = fixture({ center: { PI_BASE_URL: 'https://center.example' }, settings: null })
  await expect(noKey.runtime.open({ model: 'm' })).rejects.toThrow(/缺少 PI_API_KEY/)

  const noModel = fixture({
    center: { PI_BASE_URL: 'https://center.example', PI_API_KEY: 'sk' },
    settings: null,
  })
  await expect(noModel.runtime.open({})).rejects.toThrow(/PI_MODEL/)
})

test('PiAgentRuntime 经 Cordis 容器注入配置中心服务并保持单例', async () => {
  const root = new Context()
  await root.plugin(InversifyBackend)
  try {
    root.di.bindInstance(AgentStore, {
      settings: async () => null,
      enabledDefinition: async () => null,
    } as never)
    root.di.bindInstance(AgentCredentialCipher, {
      decrypt: async () => { throw new Error('不应解密') },
    } as never)
    root.di.bindInstance(ConfigCenterService, {
      getEnv: async () => undefined,
      listEnv: async () => ({ PI_BASE_URL: 'https://center.example', PI_API_KEY: 'sk', PI_MODEL: 'm' }),
    } as never)
    const runtime = root.di.get(PiAgentRuntime)
    expect(runtime).toBeInstanceOf(PiAgentRuntime)
    expect(root.di.get(PiAgentRuntime)).toBe(runtime)
  } finally {
    await root.fiber.dispose()
  }
})
