/**
 * 装配保存期的**运行期驱动**校验。
 *
 * 这里使用真实 `loadDriverSource()` 执行源码，不 mock 装载器。要证明的是：
 * 已启用的源码驱动不仅参与 `driverId → 协议` 匹配，还把作者定义的
 * `convertAddress()` 接入了点位地址校验。若这里退回内置 `pointToPlcTag()`，
 * 自定义协议的成功地址会直接被判成「地址换算尚未实现」，本文件的通过用例不会绿。
 *
 * 协议名刻意避开全部内置协议，地址也只对源码驱动有意义，避免测试因内置驱动的
 * 语法碰巧通过而失去鉴别力。
 */
import { describe, expect, test } from 'bun:test'
import { loadRuntimeDriverValidators, validateConnection } from '../service/connection-validation.ts'
import type { AssemblyPlan } from '../service/assembly-plan.ts'
import type {
  AssemblyConfiguration,
  ConnectionConfiguration,
  PropertyConfiguration,
} from '../../shared/assembly.ts'
import type { RuntimeDriverSource } from '../../shared/runtime-driver.ts'

const PROTOCOL = 'runtime-line'
const ACCEPTED_ADDRESS = 'runtime-only:accepted-42'
const REJECTED_ADDRESS = 'runtime-only:rejected-13'
const REJECTED_MESSAGE = `自定义驱动拒绝 read 地址：${REJECTED_ADDRESS}`

function planOf(properties: AssemblyConfiguration['properties']): AssemblyPlan {
  return {
    configuration: {
      expectedRevision: '1',
      modelId: 'model-1',
      productId: null,
      components: [],
      connections: [],
      properties,
      actions: [],
      events: [],
      enabled: true,
    },
    interactions: [],
  }
}

function connectionOf(over: Partial<ConnectionConfiguration> = {}): ConnectionConfiguration {
  return {
    id: 'runtime-connection',
    name: '运行线柜',
    driverId: `plc4x:${PROTOCOL}`,
    protocolCode: PROTOCOL,
    connectionString: `${PROTOCOL}://127.0.0.1:9100`,
    timeoutMillis: 5000,
    intervalMillis: 5000,
    enabled: true,
    ...over,
  }
}

function pointOf(readAddress: string): PropertyConfiguration {
  return {
    key: 'level',
    connectionId: 'runtime-connection',
    readAddress,
    scale: 1,
    offset: 0,
    quadratic: 0,
  }
}

/**
 * 一段能被真实装载器执行的源码驱动。
 *
 * `convertAddress()` 对拒绝地址抛出只存在于本段的文案；成功地址返回合法的
 * `plc.point()`。两个分支都不会走到内置地址换算，因而能区分两条实现路径。
 */
function driverSourceOf(protocol = PROTOCOL): string {
  return `
export default function createDriver(plc) {
  return {
    protocol: '${protocol}',
    transportKind: 'tcp',
    defaultPort: 9100,
    defaultDataFormat: 'ABCD',
    capabilities: {
      read: true,
      write: false,
      bitRead: false,
      bitWrite: false,
      maxBytesPerRequest: 16,
    },
    connectionHandshake: false,
    supportsAuth: false,
    parseAddress(raw, defaults) {
      const offset = Number.parseInt(raw, 10)
      if (!Number.isSafeInteger(offset) || offset < 0) {
        throw new Error('地址必须是零基非负整数：' + raw)
      }
      return plc.address({ raw, offset, zeroBased: true }, defaults)
    },
    convertAddress(raw, direction) {
      if (raw === '${REJECTED_ADDRESS}') {
        throw new Error('自定义驱动拒绝 ' + direction + ' 地址：' + raw)
      }
      return plc.point({
        address: 'custom:' + raw + ':' + direction,
        dataType: 'uint16',
        length: 1,
      })
    },
    createSession(context) {
      return plc.session({
        async connect() {
          await context.transport.open()
        },
        async read(request) {
          return new Uint8Array(request.bytes)
        },
        async write() {
          throw new Error('测试驱动未实现写入')
        },
        close() {
          context.transport.close()
        },
      })
    },
  }
}
`
}

function sourceOf(protocol = PROTOCOL): RuntimeDriverSource {
  return {
    protocol,
    name: '运行线驱动',
    version: 1,
    hash: `hash-${protocol}-v1`,
    source: driverSourceOf(protocol),
  }
}

function failureOf(work: () => void): unknown {
  try {
    work()
  } catch (error) {
    return error
  }
  throw new Error('期望抛错，但调用成功了')
}

describe('装配保存期：运行期源码驱动的协议与地址校验', () => {
  test('合法源码装载成带 convertAddress 的校验条目', async () => {
    const entries = await loadRuntimeDriverValidators([sourceOf()])

    expect(entries).toHaveLength(1)
    expect(entries[0]?.protocol).toBe(PROTOCOL)
    expect(entries[0]?.shape.protocol).toBe(PROTOCOL)
    expect(typeof entries[0]?.driver.convertAddress).toBe('function')
  })

  test('driverId 与 protocolCode 一致时接受连接，并由源码驱动换算读地址', async () => {
    const entries = await loadRuntimeDriverValidators([sourceOf()])
    const plan = planOf([pointOf(ACCEPTED_ADDRESS)])

    // 内置换算不认识 `runtime-line`，此地址不抛即证明调用的是源码驱动的
    // `convertAddress()`；连接串与协议码也走同一条真实装载路径。
    expect(() => validateConnection(connectionOf(), plan, entries)).not.toThrow()
  })

  test('源码驱动拒绝的地址原样报出其独特文案，而非内置换算的错误', async () => {
    const entries = await loadRuntimeDriverValidators([sourceOf()])
    const plan = planOf([pointOf(REJECTED_ADDRESS)])
    const failure = failureOf(() => validateConnection(connectionOf(), plan, entries))

    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toBe(REJECTED_MESSAGE)
    expect((failure as { code?: unknown }).code).toBe(400)
  })

  test('protocolCode 与源码协议不一致时拒绝，并点名连接', async () => {
    const entries = await loadRuntimeDriverValidators([sourceOf()])
    const failure = failureOf(() => validateConnection(
      connectionOf({ name: '错配柜', protocolCode: 's7' }),
      planOf([]),
      entries,
    ))

    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).name).toBe('LegacyBusinessError')
    expect((failure as { code?: unknown }).code).toBe(400)
    expect((failure as Error).message).toBe('驱动未安装或协议不匹配：错配柜')
  })

  test('坏源码只跳过自身，装载整体返回空数组而不抛出', async () => {
    const syntaxBroken: RuntimeDriverSource = {
      protocol: `${PROTOCOL}-syntax`,
      name: '语法错误驱动',
      version: 1,
      hash: 'hash-runtime-line-syntax',
      source: 'export default function createDriver( {',
    }
    const factoryBroken: RuntimeDriverSource = {
      protocol: `${PROTOCOL}-factory`,
      name: '工厂抛错驱动',
      version: 1,
      hash: 'hash-runtime-line-factory',
      source: `
export default function createDriver() {
  throw new Error('工厂故意失败')
}
`,
    }

    const entries = await loadRuntimeDriverValidators([syntaxBroken, factoryBroken])

    expect(entries).toEqual([])
  })
})
