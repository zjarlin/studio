import { describe, expect, test } from 'bun:test'
import type { RuntimeDriverVO } from '../shared/index.ts'
import {
  canDeleteDriver,
  canEnableDriver,
  capabilitiesOf,
  diagnosticLabelOf,
  distributeRuntimeDrivers,
  driverStatusOf,
  filterRuntimeDrivers,
  originLabelOf,
  parameterCountOf,
  shortHashOf,
  sortRuntimeDrivers,
  summarizeRuntimeDrivers,
  transportLabelOf,
  versionLabelOf
} from '../frontend/views/iot/driver/runtime/driver-runtime-view.ts'

const runtimeRow = (overrides: Partial<RuntimeDriverVO> = {}): RuntimeDriverVO => ({
  id: '55b5adc4-92d0-4d4a-a9b6-7ff4b2f0d7a1',
  origin: 'runtime',
  protocol: 'example-line',
  name: '示例产线',
  version: 3,
  hash: '9f2c1a7b2ad61b2a4adfd9a01f33b5de',
  enabled: false,
  transportKind: 'tcp',
  capabilities: { read: true, write: false, bitRead: true, bitWrite: false, maxBytesPerRequest: 240 },
  descriptor: {
    protocol: 'example-line',
    transportKind: 'tcp',
    defaultPort: 9000,
    defaultDataFormat: 'ABCD',
    capabilities: { read: true, write: false, bitRead: true, bitWrite: false, maxBytesPerRequest: 240 },
    connectionParameters: [
      {
        name: 'unit-id',
        title: '单元号',
        kind: 'int',
        required: true
      },
      {
        name: 'byte-order',
        title: '字节序',
        kind: 'string'
      }
    ],
    supportsAuth: false,
    connectionHandshake: true,
    connectionParameterExclusions: []
  },
  createTime: '2026-12-01T02:00:00.000Z',
  updateTime: '2026-12-06T03:00:00.000Z',
  ...overrides
})

const builtinRow = (overrides: Partial<RuntimeDriverVO> = {}): RuntimeDriverVO => {
  const row: RuntimeDriverVO = {
    ...runtimeRow(),
    id: 'builtin:modbus-tcp',
    origin: 'builtin',
    protocol: 'modbus-tcp',
    name: 'Modbus TCP',
    version: 0,
    hash: '',
    enabled: true
  }
  const { createTime: _createTime, updateTime: _updateTime, ...builtin } = row
  return {
    ...builtin,
    ...overrides
  }
}

describe('运行期驱动瀑布阵列的展示规则', () => {
  test('关键字同时匹配协议与显示名，空关键字不过滤', () => {
    const rows = [runtimeRow(), builtinRow()]
    expect(filterRuntimeDrivers(rows, { keyword: '', origin: 'all', status: 'all' })).toHaveLength(2)
    expect(filterRuntimeDrivers(rows, { keyword: 'modbus', origin: 'all', status: 'all' }).map((row) => row.protocol))
      .toEqual(['modbus-tcp'])
    expect(filterRuntimeDrivers(rows, { keyword: '示例产线', origin: 'all', status: 'all' }).map((row) => row.protocol))
      .toEqual(['example-line'])
  })

  test('来源与状态筛选可以叠加，声明异常不混进已启用', () => {
    const rows = [
      runtimeRow(),
      runtimeRow({ id: 'b', protocol: 'bad-line', validationError: 'descriptor 不是合法 JSON' }),
      builtinRow()
    ]
    expect(filterRuntimeDrivers(rows, { keyword: '', origin: 'runtime', status: 'invalid' }).map((row) => row.protocol))
      .toEqual(['bad-line'])
    expect(filterRuntimeDrivers(rows, { keyword: '', origin: 'runtime', status: 'disabled' }).map((row) => row.protocol))
      .toEqual(['example-line', 'bad-line'])
    expect(filterRuntimeDrivers(rows, { keyword: '', origin: 'builtin', status: 'enabled' }).map((row) => row.protocol))
      .toEqual(['modbus-tcp'])
  })

  test('族筛选与图标同一判据：选中 Modbus 只留下 Modbus，再点一次才回到全部', () => {
    const rows = [
      builtinRow({ id: 'builtin:modbus-tcp', protocol: 'modbus-tcp', name: 'Modbus TCP' }),
      builtinRow({ id: 'builtin:siemens-s7', protocol: 'siemens-s7', name: 'Siemens S7' }),
      runtimeRow({ protocol: 'demo-runtime-verify' })
    ]
    expect(
      filterRuntimeDrivers(rows, { keyword: '', origin: 'all', status: 'all', family: 'modbus' })
        .map((row) => row.protocol)
    ).toEqual(['modbus-tcp'])
    expect(
      filterRuntimeDrivers(rows, { keyword: '', origin: 'all', status: 'all', family: 'custom' })
        .map((row) => row.protocol)
    ).toEqual(['demo-runtime-verify'])
    expect(filterRuntimeDrivers(rows, { keyword: '', origin: 'all', status: 'all' })).toHaveLength(3)
  })

  test('瀑布阵列按族聚拢，族内运行期在前、协议名升序', () => {
    const rows = [
      builtinRow({ id: 'builtin:siemens-s7', protocol: 'siemens-s7' }),
      builtinRow({ id: 'builtin:modbus-udp', protocol: 'modbus-udp' }),
      runtimeRow({ id: 'runtime-modbus', protocol: 'modbus-tcp-custom' }),
      builtinRow({ id: 'builtin:modbus-tcp', protocol: 'modbus-tcp' }),
      runtimeRow({ id: 'runtime-custom', protocol: 'demo-runtime-verify' })
    ]
    expect(sortRuntimeDrivers(rows).map((row) => row.protocol)).toEqual([
      'demo-runtime-verify',
      'modbus-tcp-custom',
      'modbus-tcp',
      'modbus-udp',
      'siemens-s7'
    ])
  })

  test('瀑布列轮流发牌：行数少于列数时不渲染空列', () => {
    const rows = Array.from({ length: 5 }, (_, index) =>
      builtinRow({ id: `builtin:${index}`, protocol: `modbus-${index}` })
    )
    expect(distributeRuntimeDrivers(rows, 3).map((column) => column.length)).toEqual([2, 2, 1])
    expect(distributeRuntimeDrivers(rows, 3)[0]!.map((row) => row.protocol)).toEqual([
      'modbus-0',
      'modbus-3'
    ])
    expect(distributeRuntimeDrivers(rows, 8)).toHaveLength(5)
    expect(distributeRuntimeDrivers(rows, 0)).toHaveLength(1)
  })

  test('状态只描述声明层，不冒充设备在线', () => {
    expect(driverStatusOf(runtimeRow())).toMatchObject({ label: '已停用', type: 'info' })
    expect(driverStatusOf(runtimeRow({ enabled: true }))).toMatchObject({ label: '已启用', type: 'success' })
    const invalid = driverStatusOf(runtimeRow({ validationError: '声明字段缺失' }))
    expect(invalid.type).toBe('danger')
    expect(invalid.detail).toContain('声明字段缺失')
  })

  test('内置行没有可伪造的版本与哈希，运行期行展示草稿版本', () => {
    expect(versionLabelOf(builtinRow())).toBe('内置')
    expect(versionLabelOf(runtimeRow())).toBe('v3')
    expect(shortHashOf(builtinRow())).toBe('—')
    expect(shortHashOf(runtimeRow())).toBe('9f2c1a7b2a')
  })

  test('能力标签只列真实声明，全 false 时明确写无声明', () => {
    expect(capabilitiesOf(runtimeRow())).toEqual(['读', '位读'])
    expect(
      capabilitiesOf(
        runtimeRow({
          capabilities: { read: false, write: false, bitRead: false, bitWrite: false, maxBytesPerRequest: 1 }
        })
      )
    ).toEqual(['无声明'])
  })

  test('启用要求是运行期行、已停用且声明无误；删除还要求已停用', () => {
    expect(canEnableDriver(runtimeRow())).toBe(true)
    expect(canEnableDriver(runtimeRow({ enabled: true }))).toBe(false)
    expect(canEnableDriver(runtimeRow({ validationError: '坏声明' }))).toBe(false)
    expect(canDeleteDriver(runtimeRow())).toBe(true)
    expect(canDeleteDriver(runtimeRow({ enabled: true }))).toBe(false)
    expect(canEnableDriver(builtinRow())).toBe(false)
    expect(canDeleteDriver(builtinRow())).toBe(false)
  })

  test('声明解析失败的行没有传输、能力与描述符，展示层不伪造缺省值', () => {
    // 声明解析失败时后端不返回这三项；用例按真实响应构造一次缺字段的 VO。
    const broken: RuntimeDriverVO = {
      ...runtimeRow({ validationError: 'iot_driver_source.descriptor 不是合法 JSON' }),
      transportKind: undefined,
      capabilities: undefined,
      descriptor: undefined
    } as unknown as RuntimeDriverVO
    expect(transportLabelOf(broken.transportKind)).toBe('—')
    expect(capabilitiesOf(broken)).toEqual(['—'])
    expect(parameterCountOf(broken)).toBe(0)
    expect(filterRuntimeDrivers([broken], { keyword: 'example-line', origin: 'all', status: 'invalid' }))
      .toHaveLength(1)
  })

  test('未知诊断码保留原始码，不渲染空白标签', () => {
    expect(diagnosticLabelOf('DUPLICATE_PROTOCOL')).toBe('协议名重复')
    expect(diagnosticLabelOf('NEW_SERVER_CODE')).toBe('未知诊断（NEW_SERVER_CODE）')
  })

  test('汇总与连接参数计数按 VO 实际字段算', () => {
    const rows = [
      runtimeRow(),
      runtimeRow({ id: 'b', enabled: true, validationError: '坏声明' }),
      builtinRow()
    ]
    expect(summarizeRuntimeDrivers(rows)).toEqual({ builtin: 1, runtime: 2, enabled: 2, invalid: 1 })
    expect(parameterCountOf(rows[0]!)).toBe(2)
    expect(transportLabelOf('serial')).toBe('串口')
    expect(originLabelOf('runtime')).toBe('运行期')
  })
})
