import { describe, expect, test } from 'bun:test'
import { BUILTIN_DRIVERS, describeDriverRegistry } from '@zjarlin/plc4x-ts'
import {
  visibleDriversOf,
  visibleDriversWithRuntime,
} from '../backend/catalog/driver-catalog.ts'

/**
 * 级联器与驱动运行时必须看到同一批 S7 目录项。
 *
 * 现场缺陷：级联器只剩 `siemens-s7-200smart`，运行时列表却同时显示
 * `siemens-s7` 与 `siemens-s7-200smart` 两张已启用卡片。根因是两条入口用了
 * 不同的过滤判据：`visibleDriversOf()` 有 `plc4x:s7 → plc4x:siemens-s7` 特判，
 * `visibleDriversWithRuntime()` 没有；而运行时列表根本不走过滤，直接读注册表。
 *
 * 现在注册表本身只有一个 S7 协议，两条入口共用 `normalizeProtocolName()` 判据。
 * 这条用例同时守三件事：内置声明只剩一条、两个可见入口都只剩一条、旧 driverId
 * 仍然按别名可见（迁移前的存量数据不至于在界面上凭空消失）。
 */
const descriptors = describeDriverRegistry(BUILTIN_DRIVERS)

function s7Entries(list: readonly { driverId: string }[]): string[] {
  return list
    .map((driver) => driver.driverId)
    .filter((driverId) => driverId === 'plc4x:s7' || driverId.startsWith('plc4x:siemens'))
}

describe('S7 目录项只有一条', () => {
  test('内置驱动声明里不再有第二个 S7 协议', () => {
    const protocols = descriptors
      .map((driver) => driver.protocol)
      .filter((protocol) => protocol.startsWith('siemens'))
    expect(protocols).toEqual(['siemens-s7-200smart'])
  })

  test('级联器与运行时列表都只给一条', () => {
    expect(s7Entries(visibleDriversWithRuntime(descriptors, []))).toEqual([
      'plc4x:siemens-s7-200smart',
    ])
    expect(s7Entries(visibleDriversOf(descriptors))).toEqual([
      'plc4x:siemens-s7-200smart',
    ])
  })

  test('旧协议名的运行期目录项仍可见：判据走 normalizeProtocolName，不是写死一张 id 表', () => {
    // 模拟迁移前的运行期源码驱动：注册表里声明的协议名还是 `s7`。
    // 合并后的协议已能识别它，因此运行期目录项不该被可见性过滤静默丢掉。
    const legacy = descriptors.find((driver) => driver.protocol === 'siemens-s7-200smart')
    expect(legacy).toBeDefined()
    const withLegacy = [...descriptors, { ...legacy!, protocol: 's7' }]
    expect(s7Entries(visibleDriversWithRuntime(withLegacy, ['s7']))).toContain('plc4x:s7')
    // 静态目录只由 `PLC4X_EXAMPLES` 生成，`s7` 条目已删除；旧声明不会凭空造出第二条。
    // 存量连接由迁移改写，页面重选时自然落到合并后的那一项。
    expect(s7Entries(visibleDriversOf(withLegacy))).toEqual([
      'plc4x:siemens-s7-200smart',
    ])
  })
})
