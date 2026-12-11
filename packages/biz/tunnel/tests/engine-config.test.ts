import { describe, expect, test } from 'bun:test'
import { loadConfig } from '@zjarlin/config-center/shared/config'
import { engineConfigFromEnv } from '../backend/service/engine-config.ts'

describe('隧道引擎配置', () => {
  test('URL / 令牌都没配时是 unconfigured（正常状态，不是错误）', () => {
    const config = engineConfigFromEnv(loadConfig({ TUNNEL_AGENT_TIMEOUT_MS: '1500' }))
    expect(config.url).toBeUndefined()
    expect(config.token).toBeUndefined()
    expect(config.timeoutMs).toBe(1500)
  })

  test('空串按没配处理：部署模板里留着空行是常态', () => {
    const config = engineConfigFromEnv(loadConfig({
      TUNNEL_AGENT_TIMEOUT_MS: '1500',
      TUNNEL_AGENT_URL: '  ',
      TUNNEL_AGENT_TOKEN: '',
    }))
    expect(config.url).toBeUndefined()
    expect(config.token).toBeUndefined()
  })

  test('URL 去掉结尾斜杠，令牌原样保留（令牌里可能有空格以外的字符）', () => {
    const config = engineConfigFromEnv(loadConfig({
      TUNNEL_AGENT_TIMEOUT_MS: '1500',
      TUNNEL_AGENT_URL: 'http://172.18.0.1:8121/',
      TUNNEL_AGENT_TOKEN: 'abc-123',
    }))
    expect(config.url).toBe('http://172.18.0.1:8121')
    expect(config.token).toBe('abc-123')
  })

  test('超时是必填正整数：缺键 / 零 / 负数 / 非数字都直接报错，不回落默认值', () => {
    expect(engineConfigFromEnv(loadConfig({ TUNNEL_AGENT_TIMEOUT_MS: '1500' })).timeoutMs).toBe(1500)
    expect(() => engineConfigFromEnv(loadConfig({}))).toThrow('缺少配置 TUNNEL_AGENT_TIMEOUT_MS')
    for (const value of ['0', '-5', 'abc']) {
      expect(() => engineConfigFromEnv(loadConfig({ TUNNEL_AGENT_TIMEOUT_MS: value })))
        .toThrow('TUNNEL_AGENT_TIMEOUT_MS')
    }
  })
})
