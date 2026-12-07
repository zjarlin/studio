import { describe, expect, test } from 'bun:test'

import type { DriverDescriptor } from '../shared/assembly.ts'
import {
  FAMILY_VALUE_PREFIX,
  protocolCascaderOptions,
  protocolCascaderPath
} from '../frontend/views/iot/assembly/authoring/protocolCascader.ts'

/**
 * 协议级联选项树的判据。
 *
 * 要证明的不是「渲染出来了」，而是三件会让现场配错协议的事：
 * 1. **只有末级可选**：族节点不能是可选中值，否则 `driverId` 会存成 `family:modbus`；
 * 2. **取值仍是 `driverId`**：落库字段、`protocolCode` 派生、驱动查找都按它比对，
 *    换成协议名（`s7`）会让存量连接「打开就对不上驱动」；
 * 3. **未登记协议不丢**：MQTT / OPC UA / Kotlin 遗留项必须在「其他协议」里能选到，
 *    否则界面上看不见、只能改数据库。
 */
const labels = { family: {}, other: '其他协议' }

function driver(overrides: Partial<DriverDescriptor> & { driverId: string; code: string }): DriverDescriptor {
  return {
    name: overrides.code,
    operations: ['READ', 'WRITE'],
    transports: ['tcp'],
    options: [],
    ...overrides
  } as DriverDescriptor
}

const drivers: DriverDescriptor[] = [
  driver({ driverId: 'plc4x:modbus-tcp', code: 'modbus-tcp', name: 'modbus-tcp', transports: ['tcp'] }),
  driver({ driverId: 'plc4x:modbus-rtu', code: 'modbus-rtu', name: 'modbus-rtu', transports: ['serial'] }),
  driver({ driverId: 'plc4x:s7', code: 's7', name: 's7', transports: ['tcp'] }),
  driver({
    driverId: 'plc4x:siemens-s7-200smart',
    code: 'siemens-s7-200smart',
    name: 'siemens-s7-200smart',
    transports: ['tcp']
  }),
  driver({ driverId: 'mqtt', code: 'mqtt', name: 'MQTT', transports: ['tcp', 'ssl'] }),
  driver({ driverId: 'opcua', code: 'opcua', name: 'OPC UA', transports: ['tcp'] })
]

describe('协议级联选项树', () => {
  test('族 → 系列 → 驱动；末级 value 是 driverId，不是协议名', () => {
    const options = protocolCascaderOptions(drivers, labels)
    const siemens = options.find((node) => node.label === 'Siemens S7')
    expect(siemens?.kind).toBe('family')
    expect(siemens?.children?.map((child) => child.label)).toEqual([
      'S7-1200 / 1500 / 300 / 400',
      'S7-200 SMART'
    ])
    expect(siemens?.children?.map((child) => child.value)).toEqual([
      'plc4x:s7',
      'plc4x:siemens-s7-200smart'
    ])
    for (const group of options) {
      expect(group.value.startsWith(FAMILY_VALUE_PREFIX)).toBe(true)
      for (const child of group.children ?? []) {
        expect(child.kind).toBe('protocol')
      }
    }
  })

  test('族标题可用调用方的文案覆盖，未登记协议收进「其他协议」', () => {
    const options = protocolCascaderOptions(drivers, { family: { melsec: '三菱 MC' }, other: '其他协议' })
    const other = options.at(-1)
    expect(other?.label).toBe('其他协议')
    expect(other?.children?.map((child) => child.value)).toEqual(['mqtt', 'opcua'])
    // 族表里的顺序不受目录顺序影响（目录按 driverId 排序，界面按现场频率排序）。
    expect(options[0]?.label).toBe('Modbus')
  })

  test('搜索文本覆盖协议名、驱动 id、传输与能力词（默认只比显示路径会搜不到）', () => {
    const options = protocolCascaderOptions(drivers, labels)
    const s7 = options
      .flatMap((group) => group.children ?? [])
      .find((child) => child.value === 'plc4x:siemens-s7-200smart')
    expect(s7?.keywords).toContain('siemens-s7-200smart')
    expect(s7?.keywords).toContain('tcp')
    expect(s7?.keywords).toContain('read')
  })

  test('族名与能力词的本地化写法也进搜索文本（搜「西门子」「订阅」要命中）', () => {
    const options = protocolCascaderOptions(drivers, {
      family: { siemens: '西门子 S7' },
      other: '其他协议',
      operations: { READ: '读取', WRITE: '写入', OBSERVE: '订阅' }
    })
    const leaf = options
      .flatMap((group) => group.children ?? [])
      .find((child) => child.value === 'plc4x:s7')
    // 族名两套都要收：库里的英文兜底与界面语言，现场资料上两种写法都有。
    expect(leaf?.keywords).toContain('siemens s7')
    expect(leaf?.keywords).toContain('西门子 s7')
    expect(leaf?.keywords).toContain('读取')
    expect(leaf?.keywords).toContain('写入')
    // 族节点自己的 `keywords` 保持空：`checkStrictly: false` 下它本来就不是候选，
    // 让它命中只会把整个族拉到候选列表里，点下去又不能选中。
    expect(options[0]?.keywords).toBe('')
  })

  test('已选 driverId 能反解出路径；失效协议给空路径而不是编一个节点', () => {
    const options = protocolCascaderOptions(drivers, labels)
    expect(protocolCascaderPath(options, 'plc4x:modbus-rtu')).toEqual([
      `${FAMILY_VALUE_PREFIX}modbus`,
      'plc4x:modbus-rtu'
    ])
    expect(protocolCascaderPath(options, 'mtsics')).toEqual([])
    expect(protocolCascaderPath(options, '')).toEqual([])
    expect(protocolCascaderPath(options, undefined)).toEqual([])
  })

  test('同一条协议在目录里出现两次（新旧驱动并存）时两个都保留', () => {
    const duplicated = [
      driver({ driverId: 'plc4x:s7', code: 'siemens-s7', name: 'S7（新）' }),
      driver({ driverId: 'plc4x:s7-legacy', code: 'siemens-s7', name: 'S7（旧）' })
    ]
    const options = protocolCascaderOptions(duplicated, labels)
    const leaves = options.flatMap((group) => group.children ?? [])
    expect(leaves.map((leaf) => leaf.value)).toEqual(['plc4x:s7', 'plc4x:s7-legacy'])
  })
})
