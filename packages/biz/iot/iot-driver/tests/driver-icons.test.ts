import { describe, expect, test } from 'bun:test'
import {
  DRIVER_FAMILY_ORDER,
  driverFamilyOf,
  driverFamilyRankOf,
  familyCountsOf,
  withAlphaOf
} from '../frontend/views/iot/driver/runtime/driver-icons.ts'

/**
 * 驱动族与图标的判定。
 *
 * 这条用例守的是「图标跟协议名走」：族只由协议名前缀推导，不落库、不进 VO。
 * 一旦有人把它改成读数据库字段，新装的驱动在同步之前就没有图标 —— 那时
 * 这条用例会先在映射上红掉。
 */
describe('驱动族与图标', () => {
  test('内置驱动按厂商归族，一个都不漏', () => {
    const expected: Record<string, string> = {
      'ge-srtp': 'ge',
      // 表计与远动是内置驱动，不是「自定义」：645 / 188 各两个变体都要归到 meter，
      // 104 归 power。缺规则时它们会落 custom，页面上被标成「自定义驱动」。
      cjt188: 'meter',
      'cjt188-over-tcp': 'meter',
      dlt645: 'meter',
      'dlt645-over-tcp': 'meter',
      'iec-60870-5-104': 'power',
      'melsec-mc-ascii-tcp': 'melsec',
      'melsec-mc-ascii-udp': 'melsec',
      'melsec-mc-tcp': 'melsec',
      'melsec-mc-udp': 'melsec',
      'modbus-ascii': 'modbus',
      'modbus-ascii-over-tcp': 'modbus',
      'modbus-rtu': 'modbus',
      'modbus-rtu-over-tcp': 'modbus',
      'modbus-tcp': 'modbus',
      'modbus-udp': 'modbus',
      'omron-fins-tcp': 'omron',
      'omron-fins-udp': 'omron',
      'siemens-s7': 'siemens',
      'siemens-s7-200smart': 'siemens'
    }
    for (const [protocol, key] of Object.entries(expected)) {
      expect(driverFamilyOf(protocol).key as string).toBe(key)
    }
  })

  test('自定义与未来协议落 custom，不编一个「未知」状态', () => {
    expect(driverFamilyOf('demo-runtime-verify').key).toBe('custom')
    expect(driverFamilyOf('  Demo-Runtime-Verify  ').key).toBe('custom')
    expect(driverFamilyOf('opcua-line').key).toBe('opcua')
    expect(driverFamilyOf('mqtt-gateway').key).toBe('mqtt')
  })

  test('表计族与远动族的短标注可读，且不复用「自定义」', () => {
    expect(driverFamilyOf('dlt645').short).toBe('表计')
    expect(driverFamilyOf('cjt188-over-tcp').short).toBe('表计')
    expect(driverFamilyOf('iec-60870-5-104').short).toBe('IEC 104')
    expect(driverFamilyOf('dlt645').short).not.toBe(driverFamilyOf('demo-runtime-verify').short)
  })

  test('族顺序固定：自定义在最前，其余按厂商', () => {
    expect(driverFamilyRankOf('demo-runtime-verify')).toBe(0)
    expect(driverFamilyRankOf('modbus-tcp')).toBeLessThan(driverFamilyRankOf('siemens-s7'))
    expect(driverFamilyRankOf('siemens-s7')).toBeLessThan(driverFamilyRankOf('melsec-mc-tcp'))
    // 表计与远动排在厂商族之后、订阅栈之前：追加在末尾不改变既有卡片的相对顺序。
    expect(driverFamilyRankOf('ge-srtp')).toBeLessThan(driverFamilyRankOf('dlt645'))
    expect(driverFamilyRankOf('dlt645')).toBeLessThan(driverFamilyRankOf('iec-60870-5-104'))
    expect(driverFamilyRankOf('iec-60870-5-104')).toBeLessThan(driverFamilyRankOf('mqtt-x'))
    expect(DRIVER_FAMILY_ORDER).toHaveLength(10)
  })

  test('筛选条的族计数只含有驱动的族，顺序与族顺序一致', () => {
    const counts = familyCountsOf([
      'modbus-tcp',
      'siemens-s7',
      'modbus-rtu',
      'demo-runtime-verify',
      'melsec-mc-tcp'
    ])
    expect(counts.map((entry) => [entry.family.key, entry.count])).toEqual([
      ['custom', 1],
      ['modbus', 2],
      ['siemens', 1],
      ['melsec', 1]
    ])
    expect(familyCountsOf([])).toEqual([])
  })

  test('品牌色透明度：十六进制转 rgba，异常输入原样返回', () => {
    expect(withAlphaOf('#1F4FD8', 0.12)).toBe('rgba(31, 79, 216, 0.12)')
    expect(withAlphaOf('#E60012', 1)).toBe('rgba(230, 0, 18, 1)')
    expect(withAlphaOf('var(--x)', 0.2)).toBe('var(--x)')
  })
})
