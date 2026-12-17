import { expect, test } from 'bun:test'
import { registeredEnvironments, startupOnlyKeysOf } from '@zjarlin/config-center/shared/config'
import { SystemAgentEnvironmentSchema } from '../backend/environment.ts'

test('Pi 配置键由本包自注册：全部可选、不参与启动校验', () => {
  const registration = registeredEnvironments().get('@zjarlin/system-agent-ui')
  expect(registration?.schema).toBe(SystemAgentEnvironmentSchema)
  expect(Object.keys(SystemAgentEnvironmentSchema.shape)).toEqual([
    'PI_BASE_URL', 'PI_API_KEY', 'PI_MODEL',
  ])
  for (const key of Object.keys(SystemAgentEnvironmentSchema.shape)) {
    expect(SystemAgentEnvironmentSchema.shape[key as keyof typeof SystemAgentEnvironmentSchema.shape].safeParse(undefined).success).toBe(true)
    expect(startupOnlyKeysOf().has(key)).toBe(false)
  }
  expect(SystemAgentEnvironmentSchema.parse({})).toEqual({})
})
