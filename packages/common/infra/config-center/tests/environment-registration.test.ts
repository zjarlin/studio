import { describe, expect, test } from 'bun:test'
import { z } from 'zod'
import {
  Env,
  HostEnvironmentSchema,
  loadConfig,
  registerEnvironment,
  registeredEnvironments,
  startupOnlyKeysOf,
} from '../shared/environment/config.ts'

/**
 * 自注册机制本身：config-center 不认识业务键，schema 由功能包交进来。
 *
 * 这些用例用**探针包名**（`probe-*`），不依赖任何真实功能包 —— 测的是
 * 「登记 → 校验 → 派生 → 启动期拒绝」这条链路，而不是某个具体业务键的语义。
 */

describe('功能包自注册环境键', () => {
  test('注册后 env.get() 走该包的 schema；没注册的键不是静态键', () => {
    registerEnvironment('probe-fields', z.object({
      PROBE_PORT: z.coerce.number().int().positive(),
      PROBE_NAME: z.string().optional(),
    }))
    const env = loadConfig({ PROBE_PORT: '8080' })
    // 注册前 `PROBE_PORT` 只会作为动态标量返回字符串；注册后是 schema 的输出类型。
    expect(env.getDynamic('PROBE_PORT')).toBe(8080)
    expect(env.getDynamic('PROBE_NAME')).toBeUndefined()
    expect(registeredEnvironments().has('probe-fields')).toBe(true)
  })

  test('同名键被两个包声明是装配错误，不是后写者覆盖', () => {
    registerEnvironment('probe-owner-a', z.object({ PROBE_SHARED: z.string().optional() }))
    expect(() => registerEnvironment('probe-owner-b', z.object({ PROBE_SHARED: z.string().optional() })))
      .toThrow('PROBE_SHARED')
  })

  test('功能包不能声明宿主核心键', () => {
    expect(() => registerEnvironment('probe-host', z.object({ LOG_LEVEL: z.string() })))
      .toThrow('LOG_LEVEL')
    expect(Object.hasOwn(HostEnvironmentSchema.shape, 'LOG_LEVEL')).toBe(true)
  })

  test('同一包重复注册幂等：保留最后一份，不重复校验', () => {
    const first = z.object({ PROBE_IDEMPOTENT: z.string().optional() })
    const second = z.object({ PROBE_IDEMPOTENT: z.string().optional() })
    registerEnvironment('probe-idempotent', first)
    registerEnvironment('probe-idempotent', second)
    expect(registeredEnvironments().get('probe-idempotent')?.schema).toBe(second)
  })

  test('派生键必须在本包 schema 里；派生输入缺失时报缺键，不回落默认值', () => {
    expect(() => registerEnvironment('probe-bad-derived', z.object({ PROBE_INPUT: z.string() }), {
      derived: { PROBE_OUTPUT: { from: ['PROBE_INPUT'], value: () => 'x' } },
    })).toThrow('PROBE_OUTPUT')

    registerEnvironment('probe-derived', z.object({
      PROBE_DAYS: z.coerce.number().int().positive().optional(),
      PROBE_SECONDS: z.coerce.number().int().positive(),
    }), {
      derived: {
        PROBE_SECONDS: {
          from: ['PROBE_DAYS'],
          value: (source) => source.PROBE_DAYS === undefined
            ? undefined
            : Number(source.PROBE_DAYS) * 86_400,
          overridesExplicit: true,
        },
      },
    })
    expect(new Env({ PROBE_DAYS: '2', PROBE_SECONDS: '60' }).getDynamic('PROBE_SECONDS')).toBe(172_800)
    expect(() => new Env({}).getDynamic('PROBE_SECONDS')).toThrow('PROBE_SECONDS')
  })

  test('startupOnly 由包自己声明：配置中心挡回它，其余键照常覆盖', async () => {
    registerEnvironment('probe-startup', z.object({
      PROBE_STARTUP_ONLY: z.string().optional(),
      PROBE_RUNTIME: z.string().optional(),
    }), { startupOnly: ['PROBE_STARTUP_ONLY'] })

    expect(startupOnlyKeysOf()).toContain('PROBE_STARTUP_ONLY')
    const env = new Env({ PROBE_STARTUP_ONLY: 'from-env', PROBE_RUNTIME: 'from-env' })
    const { applyConfigCenterRuntime } = await import('../shared/environment/config.ts')
    await applyConfigCenterRuntime(env, {
      listEnv: async () => ({
        PROBE_STARTUP_ONLY: 'from-center',
        PROBE_RUNTIME: 'from-center',
      }),
    })
    expect(env.getDynamic('PROBE_STARTUP_ONLY')).toBe('from-env')
    expect(env.getDynamic('PROBE_RUNTIME')).toBe('from-center')
  })

  test('validate() 覆盖已注册的包：包声明了必填键就会参与启动校验', () => {
    registerEnvironment('probe-required', z.object({ PROBE_REQUIRED_KEY: z.string().min(1) }))
    expect(() => new Env({}).validate()).toThrow('PROBE_REQUIRED_KEY')
  })
})

describe('注册表变化后读取缓存失效', () => {
  test('同一个 Env 先读动态键、后才有包注册：重新按新 schema 解析', () => {
    const env = new Env({ PROBE_LATE_REGISTERED: '8080' })
    // 注册前：未知键按标量原样返回（这里是字符串）。
    expect(env.getDynamic('PROBE_LATE_REGISTERED')).toBe('8080')

    registerEnvironment('probe-late', z.object({
      PROBE_LATE_REGISTERED: z.coerce.number().int().positive(),
    }))
    // 注册后：同一个键必须按新 schema 重新解析，而不是命中上一次的缓存。
    expect(env.getDynamic('PROBE_LATE_REGISTERED')).toBe(8080)
  })
})
