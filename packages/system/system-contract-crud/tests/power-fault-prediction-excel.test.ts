/**
 * `powerFaultPrediction` 的**自定义导出投影**与分派。
 *
 * ## 期望值从哪来
 *
 * 投影逐列对应冻结的 Kotlin `PowerFaultPredictionExcelExportImpl.kt`；
 * 列顺序来自 `MODEL:powerFaultPrediction.excel.exportColumns`：
 *
 * ```
 * predictionCode, deviceId, deviceKey, deviceName, categoryNames, predictionLevel,
 * predictionContent, installLocation, processorName, processorMobile, predictionTime,
 * processStatus
 * ```
 *
 * ## 这份用例为什么直接调纯函数
 *
 * 投影的判据是「每个字段怎么取值、缺值怎么表示」，与 PostgreSQL 无关。
 * 端到端导出已经由 `contract-excel.test.ts` 用真库守住（那一条只覆盖
 * `iotFaultAlarm`）；这里把十二列的三态、两套码表与分派逐格钉住，
 * 不必为一条纯函数再建一个库。
 *
 * ## 最容易抄错的四处
 *
 * 1. **`categoryNames` 的缺设备是空串**。Kotlin 写的是
 *    `device?.categories.orEmpty()`，不是 `device?.categories` —— `orEmpty()`
 *    之后 `joinToString(",")` 对空列表给 `""`，与故障告警的「设备缺失 → 空单元格」
 *    是两套语义。
 * 2. **`processorName` 没有回退**。只有 `processor?.realname`，没有
 *    `nickname` / `username` 两级。
 * 3. **等级与状态的码不同**。等级是 `"0"/"1"/"2"` → `INFO/WARN/ERROR`，
 *    状态是 `"0"/"1"/"2"` → `未处理/处理中/已处理`，都不查字典。
 * 4. **未知码回原值**，`null` 才是空单元格 —— 不能把未知码一并折成 `null`。
 */
import { describe, expect, test } from 'bun:test'
import type { SheetCell } from '@zjarlin/system-api/backend'
import {
  customExportRowProjectorOf,
  faultAlarmExportRowOf,
  powerFaultPredictionExportRowOf,
} from '../backend/index.ts'

/**
 * 契约 `exportColumns` 的列序（12 列）。
 *
 * 写成断言里的字面量而不是从迁移里读：投影函数自己的契约是**固定列序**，
 * 而迁移是它的来源。两者各有一份，抄错任何一份这条用例都会红。
 */
const PAYLOAD_COLUMNS = [
  'predictionCode',
  'deviceId',
  'deviceKey',
  'deviceName',
  'categoryNames',
  'predictionLevel',
  'predictionContent',
  'installLocation',
  'processorName',
  'processorMobile',
  'predictionTime',
  'processStatus',
] as const

/** 一行的全部取值（只用于拼夹具，帮忙对齐「第几列是什么」）。 */
function cellsOf(values: Readonly<Record<typeof PAYLOAD_COLUMNS[number], SheetCell>>): readonly SheetCell[] {
  return PAYLOAD_COLUMNS.map((name) => values[name])
}

/** 一个完整的设备对象（`deviceViewOf()` 的形状）。 */
const DEVICE = {
  id: '1850000000000000010',
  name: '1号泵',
  deviceKey: 'pump-1',
  address: '变电站 A 区',
} as const

describe('列序与长度', () => {
  test('投影恰好 12 列，顺序与契约 exportColumns 一致', () => {
    const row = powerFaultPredictionExportRowOf({})
    expect(row.length).toBe(PAYLOAD_COLUMNS.length)
    expect(row.length).toBe(12)
    // 每一列都用一个**互不相同**的原值喂进去，按位置逐个对上，避免「都是 null 所以全过」。
    const filled = powerFaultPredictionExportRowOf({
      predictionCode: 'code-1',
      device: {
        id: 'device-id',
        deviceKey: 'device-key',
        name: 'device-name',
        address: 'device-address',
        categories: [{ name: 'category-a' }],
      },
      predictionLevel: '0',
      predictionContent: 'content-1',
      processor: { realname: 'processor-name', mobile: 'processor-mobile' },
      predictionTime: '2026-01-02 03:04:05.123456',
      processStatus: '0',
    })
    expect(filled).toEqual(cellsOf({
      predictionCode: 'code-1',
      deviceId: 'device-id',
      deviceKey: 'device-key',
      deviceName: 'device-name',
      categoryNames: 'category-a',
      predictionLevel: 'INFO',
      predictionContent: 'content-1',
      installLocation: 'device-address',
      processorName: 'processor-name',
      processorMobile: 'processor-mobile',
      predictionTime: '2026-01-02T03:04:05.123456',
      processStatus: '未处理',
    }))
  })
})

describe('设备关联的三态', () => {
  test('没有 device：设备五列全是空单元格，`categoryNames` 是空串', () => {
    const row = powerFaultPredictionExportRowOf({ predictionCode: 'code-1' })
    expect(row[0]).toBe('code-1')
    // `deviceId` / `deviceKey` / `deviceName` / `installLocation` 四列缺关联。
    expect(row[1]).toBeNull()
    expect(row[2]).toBeNull()
    expect(row[3]).toBeNull()
    expect(row[4]).toBe('')
    expect(row[7]).toBeNull()
  })

  test('device 存在但 categories 为空：同样是空串（Kotlin `orEmpty()`）', () => {
    const row = powerFaultPredictionExportRowOf({
      device: { id: 'device-id', categories: [] },
    })
    expect(row[1]).toBe('device-id')
    expect(row[4]).toBe('')
    // `categories` 键整个缺席时也是空数组 → 空串。
    expect(powerFaultPredictionExportRowOf({ device: { id: 'device-id' } })[4]).toBe('')
  })

  test('有分类：`name` 只排除 null，空串作为空元素参与半角 `,` 连接', () => {
    const row = powerFaultPredictionExportRowOf({
      device: {
        categories: [
          { name: '变电站' },
          { name: null },
          { name: '' },
          { name: '低压受总' },
          {},
        ],
      },
    })
    expect(row[4]).toBe('变电站,,低压受总')
  })

  test('分类只剩 null 与一个空串：空串仍是一个元素，join 后为空串', () => {
    const row = powerFaultPredictionExportRowOf({
      device: { categories: [{ name: null }, { name: '' }] },
    })
    expect(row[4]).toBe('')
  })

  test('分类有多个空串：`joinToString` 保留元素间分隔符', () => {
    const row = powerFaultPredictionExportRowOf({
      device: { categories: [{ name: '' }, { name: '' }] },
    })
    expect(row[4]).toBe(',')
  })
})

describe('处理人：只取 realname，没有回退', () => {
  test('只有 nickname / username 时 `processorName` 是 null', () => {
    const row = powerFaultPredictionExportRowOf({
      processor: { nickname: '昵称', username: 'admin', mobile: '13800000000' },
    })
    expect(row[8]).toBeNull()
    // 联系方式仍然照给。
    expect(row[9]).toBe('13800000000')
  })

  test('没有 processor：两列都是空单元格', () => {
    const row = powerFaultPredictionExportRowOf({})
    expect(row[8]).toBeNull()
    expect(row[9]).toBeNull()
  })

  test('有 realname：照原值，即使 nickname 也存在', () => {
    const row = powerFaultPredictionExportRowOf({
      processor: { realname: '张三', nickname: '昵称', username: 'admin' },
    })
    expect(row[8]).toBe('张三')
  })
})

describe('码表：合法映射与未知回原值', () => {
  test('predictionLevel：0/1/2 → INFO/WARN/ERROR', () => {
    expect(powerFaultPredictionExportRowOf({ predictionLevel: '0' })[5]).toBe('INFO')
    expect(powerFaultPredictionExportRowOf({ predictionLevel: '1' })[5]).toBe('WARN')
    expect(powerFaultPredictionExportRowOf({ predictionLevel: '2' })[5]).toBe('ERROR')
  })

  test('predictionLevel：未知码原样回，null 是空单元格', () => {
    expect(powerFaultPredictionExportRowOf({ predictionLevel: '9' })[5]).toBe('9')
    expect(powerFaultPredictionExportRowOf({ predictionLevel: 'INFO' })[5]).toBe('INFO')
    expect(powerFaultPredictionExportRowOf({ predictionLevel: null })[5]).toBeNull()
    expect(powerFaultPredictionExportRowOf({})[5]).toBeNull()
  })

  test('processStatus：0/1/2 → 未处理/处理中/已处理', () => {
    expect(powerFaultPredictionExportRowOf({ processStatus: '0' })[11]).toBe('未处理')
    expect(powerFaultPredictionExportRowOf({ processStatus: '1' })[11]).toBe('处理中')
    expect(powerFaultPredictionExportRowOf({ processStatus: '2' })[11]).toBe('已处理')
  })

  test('processStatus：未知码原样回，null 是空单元格', () => {
    expect(powerFaultPredictionExportRowOf({ processStatus: '9' })[11]).toBe('9')
    expect(powerFaultPredictionExportRowOf({ processStatus: '未处理' })[11]).toBe('未处理')
    expect(powerFaultPredictionExportRowOf({ processStatus: null })[11]).toBeNull()
  })
})

describe('predictionTime：与故障告警同一个 `LocalDateTime.toString()`', () => {
  test('带 `T`、保留微秒', () => {
    expect(powerFaultPredictionExportRowOf({ predictionTime: '2026-01-02 03:04:05.123456' })[10])
      .toBe('2026-01-02T03:04:05.123456')
  })

  test('秒与纳秒都为零才省略秒，小数秒按 3/6/9 位分组补零', () => {
    expect(powerFaultPredictionExportRowOf({ predictionTime: '2026-01-02 00:00:00' })[10])
      .toBe('2026-01-02T00:00')
    expect(powerFaultPredictionExportRowOf({ predictionTime: '2026-01-02 03:04:05.500' })[10])
      .toBe('2026-01-02T03:04:05.500')
    expect(powerFaultPredictionExportRowOf({ predictionTime: '2026-01-02 03:04:05.1234' })[10])
      .toBe('2026-01-02T03:04:05.123400')
    expect(powerFaultPredictionExportRowOf({ predictionTime: '2026-01-02 03:04:05.0001' })[10])
      .toBe('2026-01-02T03:04:05.000100')
    expect(powerFaultPredictionExportRowOf({ predictionTime: '2026-01-02 00:00:00.500' })[10])
      .toBe('2026-01-02T00:00:00.500')
  })

  test('缺值是空单元格', () => {
    expect(powerFaultPredictionExportRowOf({ predictionTime: null })[10]).toBeNull()
  })
})

describe('分派：按 modelCode 选投影', () => {
  test('iotFaultAlarm 仍走故障告警投影', () => {
    const projector = customExportRowProjectorOf('iotFaultAlarm')
    expect(projector({ alarmLevel: 'SERIOUS', processStatus: 'PROCESSED' }))
      .toEqual(faultAlarmExportRowOf({ alarmLevel: 'SERIOUS', processStatus: 'PROCESSED' }))
  })

  test('powerFaultPrediction 走故障预警投影，不会串到 11 列的告警投影', () => {
    const projector = customExportRowProjectorOf('powerFaultPrediction')
    const projected = projector({ predictionCode: 'code-1', predictionLevel: '2' })
    expect(projected.length).toBe(12)
    expect(projected[0]).toBe('code-1')
    expect(projected[5]).toBe('ERROR')
    expect(projected).toEqual(powerFaultPredictionExportRowOf({ predictionCode: 'code-1', predictionLevel: '2' }))
  })

  test('未知 customExport 模型响亮抛错，错误文案点名模型与投影清单', () => {
    expect(() => customExportRowProjectorOf('someUnknownModel')).toThrow('someUnknownModel')
    expect(() => customExportRowProjectorOf('someUnknownModel')).toThrow('customExport')
    // 普通对象做映射时 `__proto__` 会命中原型链；这里也必须是「缺投影」的错误。
    expect(() => customExportRowProjectorOf('__proto__')).toThrow('没有 customExport 投影')
  })
})
