/**
 * `iot/{driver,thing}-binding` 写侧的两条业务规则。
 *
 * ## 这一份守的是什么
 *
 * 三条端点（`create` / `upsert` / `update`）的**其余部分**由
 * `system-contract-crud` 的契约 CRUD 提供，那部分有自己的用例
 * （`contract-write.test.ts` 对着真 PG 跑）。这一份只守**契约说不出来的那一层**：
 * `capabilityKey` 指向的能力清单是本进程的静态资源，`configuration` 的 schema
 * 由能力自带，同一个列在不同 `capabilityKey` 下要求不同的必填项。
 *
 * ## 期望值全部来自真库实测（`:48098`）
 *
 * 表在 `rule/binding-write-rules.ts` 的文件头，这里只挑几格复述：
 *
 * | 提交 | JVM |
 * | --- | --- |
 * | `capabilityKey` 缺席 + `configuration` 齐全 | 500 `UnloadedException`（JVM 缺陷） |
 * | `capabilityKey: null` + 通用配置 | **200** |
 * | `capabilityKey: ''` | 与 `null` 同义（都走通用分支） |
 * | `capabilityKey: 'NOPE'` | 400 `专有编解码能力不存在: NOPE` |
 * | 版本不匹配 | 400 `专有编解码能力版本不匹配: …，配置为 9.9.9，当前为 1.0.0` |
 * | `configuration: {}`（MODBUS_TCP） | 400 `配置.host 不能为空；配置.port 不能为空；配置.unitId 不能为空` |
 * | `configuration: '{}'` | 400 `配置 类型必须为 object` |
 *
 * ## 与 JVM 的三条**有意偏离**（见文件头）
 *
 * 1. `capabilityKey` 缺席 / `''` 的 500 -> 当通用分支（不复制 `UnloadedException`）；
 * 2. `capabilityVersion` 缺席 / `null` -> 统一 400 版本不匹配（不复制 500）；
 * 3. `thing-binding` 的 `create` 恒 400 是 JVM 缺陷，不复刻。
 */
import { describe, expect, test } from 'bun:test'
import { isPlatformError, platformError } from '@zjarlin/platform-http-contract/shared'
import type { ContractWriteValues } from '@zjarlin/system-contract-crud/backend'
import {
  CapabilityBindingRule,
  PollingBindingRule,
} from '../rule/binding-write-rules.ts'

/** 写侧交给规则的那一行（`configuration` 已经是 JSON **原文**）。 */
function valuesOf(fields: Readonly<Record<string, unknown>>): ContractWriteValues {
  return new Map(Object.entries(fields))
}

/** 跑一条规则，回它的拒绝文案；通过则回 `null`。 */
async function rejectionOf(
  rule: { beforeWrite?: (phase: never, values: ContractWriteValues) => void | Promise<void> },
  fields: Readonly<Record<string, unknown>>,
): Promise<string | null> {
  try {
    await rule.beforeWrite?.('create' as never, valuesOf(fields))
    return null
  } catch (error) {
    if (!isPlatformError(error)) throw error
    return error.message
  }
}

/** 一条完整的 MODBUS_TCP 连接配置。 */
const MODBUS = { host: '127.0.0.1', port: 502, unitId: 1 }

describe('CapabilityBindingRule：能力清单与 configSchema', () => {
  const rule = new CapabilityBindingRule()

  test('没有 capabilityKey（null）⇒ 走通用 schema，`transport: MQTT` 通过', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: null,
      configuration: JSON.stringify({ transport: 'MQTT' }),
    })).toBeNull()
  })

  test('`capabilityKey: ""` 与 `null` 同义（Kotlin 的 `takeIf(isNotBlank)`）', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: '',
      configuration: JSON.stringify({ transport: 'TCP', endpoint: 'tcp://1.2.3.4:1' }),
    })).toBeNull()
  })

  test('通用分支缺 transport ⇒ `配置.transport 不能为空`', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: null,
      configuration: JSON.stringify({}),
    })).toBe('配置.transport 不能为空')
  })

  test('通用分支 transport 不在 enum 里 ⇒ 逐字列出六个值', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: null,
      configuration: JSON.stringify({ transport: 'XXX' }),
    })).toBe('配置.transport 必须是 MQTT, TCP, HTTP, POLLING, SIMULATOR, CUSTOM 之一')
  })

  test('能力不存在 ⇒ `专有编解码能力不存在: NOPE`（大小写敏感）', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: 'NOPE',
      capabilityVersion: '1.0.0',
      configuration: JSON.stringify(MODBUS),
    })).toBe('专有编解码能力不存在: NOPE')
    expect(await rejectionOf(rule, {
      capabilityKey: 'modbus_tcp',
      capabilityVersion: '1.0.0',
      configuration: JSON.stringify(MODBUS),
    })).toBe('专有编解码能力不存在: modbus_tcp')
  })

  test('版本不匹配 ⇒ 三处值逐字进文案（含 `null` 那一路）', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: 'MODBUS_TCP',
      capabilityVersion: '9.9.9',
      configuration: JSON.stringify(MODBUS),
    })).toBe('专有编解码能力版本不匹配: MODBUS_TCP，配置为 9.9.9，当前为 1.0.0')
    // JVM 在这一格是 400（`配置为 null`）而不是 500 —— 版本号提交 null 是「明确给了空」，
    // 与「没提交」不同：后者在 JVM 上是 `UnloadedException`（我们按 400 处理）。
    expect(await rejectionOf(rule, {
      capabilityKey: 'MODBUS_TCP',
      capabilityVersion: null,
      configuration: JSON.stringify(MODBUS),
    })).toBe('专有编解码能力版本不匹配: MODBUS_TCP，配置为 null，当前为 1.0.0')
  })

  test('版本缺席 ⇒ 也判不匹配（**不**复制 JVM 的 500）', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: 'MODBUS_TCP',
      configuration: JSON.stringify(MODBUS),
    })).toBe('专有编解码能力版本不匹配: MODBUS_TCP，配置为 null，当前为 1.0.0')
  })

  test('MODBUS_TCP 缺三列 ⇒ 三条一次收齐，用 `；` 连', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: 'MODBUS_TCP',
      capabilityVersion: '1.0.0',
      configuration: JSON.stringify({}),
    })).toBe('配置.host 不能为空；配置.port 不能为空；配置.unitId 不能为空')
  })

  test('只缺一列 ⇒ 只报那一列（不是把三条都报）', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: 'MODBUS_TCP',
      capabilityVersion: '1.0.0',
      configuration: JSON.stringify({ host: 'h', port: 502 }),
    })).toBe('配置.unitId 不能为空')
  })

  test('`configuration` 是字符串 / 数组 ⇒ `配置 类型必须为 object`', async () => {
    // 写侧把字符串 `'{}'` 原样交进来（`objectColumnOf` 只对 object 做 stringify，
    // 非 object 走 `请求体格式错误`）。规则看到的是「不是对象」。
    expect(await rejectionOf(rule, {
      capabilityKey: 'MODBUS_TCP',
      capabilityVersion: '1.0.0',
      configuration: 'not-json',
    })).toBe('配置 类型必须为 object')
    expect(await rejectionOf(rule, {
      capabilityKey: 'MODBUS_TCP',
      capabilityVersion: '1.0.0',
      configuration: JSON.stringify([1]),
    })).toBe('配置 类型必须为 object')
  })

  test('空串不是 null：`{"host": ""}` 通过（Jackson 的 isNull 判据）', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: 'MODBUS_TCP',
      capabilityVersion: '1.0.0',
      configuration: JSON.stringify({ host: '', port: 502, unitId: 1 }),
    })).toBeNull()
  })

  test('port 给字符串 ⇒ `配置.port 类型必须为 integer`', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: 'MODBUS_TCP',
      capabilityVersion: '1.0.0',
      configuration: JSON.stringify({ host: 'h', port: 'x', unitId: 1 }),
    })).toBe('配置.port 类型必须为 integer')
  })

  test('thing-binding 走 bindingSchema（`thingModelId` 那一列在场）', async () => {
    // 通用（`capabilityKey: null`）**thing** 分支要的是 `bindingSchema` 的必填清单，
    // 与 driver 分支的 `transport` 完全不同 —— 判据是「这一行有没有 thingModelId 列」。
    //
    // ## 期望值是 TS 那一份 schema 的 actual required，**不是** JVM 的四条
    //
    // JVM 的 `/iot/ingestion/binding-schema` 回
    // `["recordsPath","sourcePath","sourceNumberPattern","mappings"]`，而本仓静态快照
    // 是 `["recordsPath","sourcePath","sourceIndex","valuePath","sourceNumberPattern"]`。
    // 差异不是手误，是**前端增强的副产品**：TS 那份给 `sourceIndex` / `valuePath` 加了
    // `x-mode: ["single"]`、给 `mappings` 加了 `x-mode: ["batch"]`，于是
    // `schemaForContext()` 会按 `mappingMode` 裁剪，逐 mode 判下来两条路都要求了
    // 「当前 mode 该填的那些」。JVM 没有 mode 概念，只有一张扁平的四条清单。
    //
    // 实测两条口径在**前端真实提交**上等价：single 模式一定填 `sourceIndex` +
    // `valuePath`（`syncGenericMapping()` 用它们生成 `mappings`），batch 模式一定填
    // `mappings`。差异只在手工调接口的极端形状上。台账记「已知偏离」。
    expect(await rejectionOf(rule, {
      capabilityKey: null,
      thingModelId: '0',
      configuration: JSON.stringify({ transport: 'TCP' }),
    })).toBe(
      '配置.recordsPath 不能为空；配置.sourcePath 不能为空；'
      + '配置.sourceIndex 不能为空；配置.valuePath 不能为空；'
      + '配置.sourceNumberPattern 不能为空',
    )
  })
})

describe('PollingBindingRule：轮询采集的三段判据', () => {
  const rule = new PollingBindingRule()
  const polling = {
    transport: 'POLLING',
    connectionString: 'modbus-tcp://127.0.0.1:502',
    points: [{ identifier: 'a', address: 'holding-register:1' }],
  }

  test('transport 不是 POLLING ⇒ 整条规则不参与', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: 'MODBUS_TCP',
      capabilityVersion: '1.0.0',
      status: 1,
      configuration: JSON.stringify(MODBUS),
    })).toBeNull()
  })

  test('status ≠ 1 ⇒ 不参与（停用的行可以留着坏配置）', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: null,
      status: 0,
      configuration: JSON.stringify({ transport: 'POLLING' }),
    })).toBeNull()
  })

  test('POLLING + 有 capabilityKey ⇒ `轮询采集通过连接地址选择协议，无需专有编解码能力`', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: 'MODBUS_TCP',
      capabilityVersion: '1.0.0',
      status: 1,
      configuration: JSON.stringify(polling),
    })).toBe('轮询采集通过连接地址选择协议，无需专有编解码能力')
  })

  test('缺 connectionString ⇒ `connectionString 不能为空`', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: null,
      status: 1,
      configuration: JSON.stringify({ transport: 'POLLING', points: [] }),
    })).toBe('connectionString 不能为空')
  })

  test('缺 points（不是数组）⇒ `请配置采集点位`', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: null,
      status: 1,
      configuration: JSON.stringify({ transport: 'POLLING', connectionString: 'x' }),
    })).toBe('请配置采集点位')
  })

  test('一个点缺 address ⇒ `address 不能为空`', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: null,
      status: 1,
      configuration: JSON.stringify({
        transport: 'POLLING',
        connectionString: 'x',
        points: [{ identifier: 'a' }],
      }),
    })).toBe('address 不能为空')
  })

  test('一个点缺 identifier ⇒ `identifier 不能为空`', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: null,
      status: 1,
      configuration: JSON.stringify({
        transport: 'POLLING',
        connectionString: 'x',
        points: [{ address: 'holding-register:1' }],
      }),
    })).toBe('identifier 不能为空')
  })

  test('全齐 ⇒ 通过（`reader.validate()` 那一层在 TS 侧留空，见文件头）', async () => {
    expect(await rejectionOf(rule, {
      capabilityKey: null,
      status: 1,
      configuration: JSON.stringify(polling),
    })).toBeNull()
  })
})

describe('PollingBindingRule：解析器与两个值对象的静态判据', () => {
  const rule = new PollingBindingRule()

  /** 一份**只差一处**的合格配置：每条用例改一处，期望值才只钉那一件事。 */
  const base = () => ({
    transport: 'POLLING',
    connectionString: 'modbus-tcp://127.0.0.1:502',
    points: [{ identifier: 'a', address: 'holding-register:1:INT' }],
  })

  /** 跑一份配置，回拒绝文案。`status` / `capabilityKey` 恒为「轮询该参与」。 */
  const rejectOfConfig = (configuration: unknown) => rejectionOf(rule, {
    capabilityKey: null,
    status: 1,
    configuration: JSON.stringify(configuration),
  })

  test('points 与 connectionString 都缺 ⇒ 点位先判（`请配置采集点位`）', async () => {
    // 顺序判据：Kotlin 先 `require(points.isArray)` 再 `requiredText(connectionString)`。
    // 写反了这条用例会红，而两条单独看都「有文案」—— 顺序错不会自己暴露。
    expect(await rejectOfConfig({ transport: 'POLLING' })).toBe('请配置采集点位')
  })

  test('points 是对象 / 字符串 ⇒ 同一句（只认 `isArray`）', async () => {
    for (const points of [{ a: 1 }, 'oops', 5, null]) {
      expect(await rejectOfConfig({ ...base(), points })).toBe('请配置采集点位')
    }
  })

  test('connectionString 是数字/布尔 ⇒ `connectionString 不能为空`（`isString` 的判据）', async () => {
    for (const connectionString of [5, true, null, {}]) {
      expect(await rejectOfConfig({ ...base(), connectionString }))
        .toBe('connectionString 不能为空')
    }
  })

  test('connectionString 全空白 ⇒ `connectionString 不能为空`（`isBlank` 而不是 `isEmpty`）', async () => {
    expect(await rejectOfConfig({ ...base(), connectionString: '   ' }))
      .toBe('connectionString 不能为空')
  })

  test('connectionString 无 `://` ⇒ `设备连接地址格式不合法`', async () => {
    expect(await rejectOfConfig({ ...base(), connectionString: 'x' }))
      .toBe('设备连接地址格式不合法')
  })

  test('connectionString 长度边界是 2048 / 2049（**trim 后**算）', async () => {
    const at = (length: number) => 'x://' + 'a'.repeat(length - 4)
    expect(await rejectOfConfig({ ...base(), connectionString: at(2048) })).toBeNull()
    expect(await rejectOfConfig({ ...base(), connectionString: at(2049) }))
      .toBe('设备连接地址格式不合法')
    // `requiredText` 返回的是 `trim()` 后的值：外面套空格不占长度额度。
    expect(await rejectOfConfig({ ...base(), connectionString: `  ${at(2048)}  ` })).toBeNull()
  })

  test('intervalMillis 区间是 [1000, 86400001)（上界**开**）', async () => {
    expect(await rejectOfConfig({ ...base(), intervalMillis: 999 }))
      .toBe('采集周期须为 1 秒至 24 小时')
    expect(await rejectOfConfig({ ...base(), intervalMillis: 1000 })).toBeNull()
    expect(await rejectOfConfig({ ...base(), intervalMillis: 86_400_000 })).toBeNull()
    expect(await rejectOfConfig({ ...base(), intervalMillis: 86_400_001 }))
      .toBe('采集周期须为 1 秒至 24 小时')
  })

  test('timeoutMillis 区间是 [500, 60001)（上界**开**）', async () => {
    expect(await rejectOfConfig({ ...base(), timeoutMillis: 499 }))
      .toBe('读取超时须为 0.5 至 60 秒')
    expect(await rejectOfConfig({ ...base(), timeoutMillis: 500 })).toBeNull()
    expect(await rejectOfConfig({ ...base(), timeoutMillis: 60_000 })).toBeNull()
    expect(await rejectOfConfig({ ...base(), timeoutMillis: 60_001 }))
      .toBe('读取超时须为 0.5 至 60 秒')
  })

  test('两个整数位：字符串 / 小数 / null 都是 `… 必须为整数`', async () => {
    for (const value of ['5', 5.5, null, true]) {
      expect(await rejectOfConfig({ ...base(), intervalMillis: value }))
        .toBe('intervalMillis 必须为整数')
      expect(await rejectOfConfig({ ...base(), timeoutMillis: value }))
        .toBe('timeoutMillis 必须为整数')
    }
  })

  test('两个整数位：缺键取默认 5000（不是「缺键就 0」）', async () => {
    // 默认值 5000 落在两个区间里，所以「缺键」必须通过 —— 若默认值写错（比如 0），
    // 这一格会变成 400 而两条单独看都对。
    expect(await rejectOfConfig(base())).toBeNull()
  })

  test('点数区间是 [1, 500]（空数组与 501 个都红）', async () => {
    expect(await rejectOfConfig({ ...base(), points: [] }))
      .toBe('每个连接须配置 1 至 500 个点位')
    const point = (index: number) => ({ identifier: `a${index}`, address: 'holding-register:1:INT' })
    expect(await rejectOfConfig({ ...base(), points: Array.from({ length: 500 }, (_, i) => point(i)) }))
      .toBeNull()
    expect(await rejectOfConfig({ ...base(), points: Array.from({ length: 501 }, (_, i) => point(i)) }))
      .toBe('每个连接须配置 1 至 500 个点位')
  })

  test('属性标识格式：只收 `[A-Za-z_][A-Za-z0-9_.-]{0,99}`', async () => {
    const withIdentifier = (identifier: string) => ({
      ...base(),
      points: [{ identifier, address: 'holding-register:1:INT' }],
    })
    for (const identifier of ['温度', '1a', '.a', '-a', 'a b', 'a' .repeat(1) + '/']) {
      expect(await rejectOfConfig(withIdentifier(identifier)))
        .toBe(`属性标识格式不合法: ${identifier}`)
    }
    // 合法的那几种：下划线开头、带点与连字符、整 100 字符。
    for (const identifier of ['_a', 'a-b.c', 'A_1.2-3', 'a'.repeat(100)]) {
      expect(await rejectOfConfig(withIdentifier(identifier))).toBeNull()
    }
    expect(await rejectOfConfig(withIdentifier('a'.repeat(101))))
      .toBe(`属性标识格式不合法: ${'a'.repeat(101)}`)
  })

  test('地址长度边界是 512 / 513（**trim 后**算）', async () => {
    const withAddress = (address: string) => ({
      ...base(),
      points: [{ identifier: 'a', address }],
    })
    expect(await rejectOfConfig(withAddress('r'.repeat(512)))).toBeNull()
    expect(await rejectOfConfig(withAddress('r'.repeat(513))))
      .toBe('点位地址不能为空且不能超过 512 字符')
    expect(await rejectOfConfig(withAddress(`  ${'r'.repeat(512)}  `))).toBeNull()
  })

  test('scale / offset：不是数值就红，缺键取 1 与 0', async () => {
    for (const value of ['1', null, true, []]) {
      expect(await rejectOfConfig({
        ...base(),
        points: [{ identifier: 'a', address: 'r:1', scale: value }],
      })).toBe('scale 必须为数值')
      expect(await rejectOfConfig({
        ...base(),
        points: [{ identifier: 'a', address: 'r:1', offset: value }],
      })).toBe('offset 必须为数值')
    }
    expect(await rejectOfConfig({
      ...base(),
      points: [{ identifier: 'a', address: 'r:1', scale: 2, offset: -1.5, unit: '℃' }],
    })).toBeNull()
  })

  test('倍率/偏移是 `Infinity` ⇒ `倍率和偏移必须是有限数值`', async () => {
    // `JSON.parse("1e400")` 得到 `Infinity`（JVM 在反序列化层就报
    // `Non-standard token 'Infinity'`；两条都是 400，文案不同 —— 见文件头偏离 3）。
    const text = JSON.stringify({
      ...base(),
      points: [{ identifier: 'a', address: 'r:1' }],
    }).replace('"address":"r:1"', '"address":"r:1","scale":1e400')
    expect(await rejectionOf(rule, { capabilityKey: null, status: 1, configuration: text }))
      .toBe('倍率和偏移必须是有限数值')
  })

  test('属性标识重复判在 **trim 之后**', async () => {
    // `parse$lambda$2` 的 `identifier` 走的是 `requiredText`，它返回 `trim()` 后的值，
    // 所以 `'a'` 与 `' a '` 是两个相同的标识 —— 「空白也算不同」会让重复点混过去。
    expect(await rejectOfConfig({
      ...base(),
      points: [
        { identifier: 'a', address: 'holding-register:1:INT' },
        { identifier: ' a ', address: 'holding-register:2:INT' },
      ],
    })).toBe('属性标识不能重复')
  })

  test('点位那一段**先于**连接地址格式：标识坏 + 连接串无 `://` ⇒ 报标识', async () => {
    // 顺序判据：`points.map{}` 在构造 `ReadConfiguration` 的实参时已经跑完，
    // 于是「点位不合格」压过「连接串不合格」。写反了这条用例会红。
    expect(await rejectOfConfig({
      ...base(),
      connectionString: 'x',
      points: [{ identifier: '温度', address: 'r:1' }],
    })).toBe('属性标识格式不合法: 温度')
  })

  test('点位那一段**先于**周期与超时区间', async () => {
    expect(await rejectOfConfig({
      ...base(),
      intervalMillis: 1,
      points: [{ identifier: '温度', address: 'r:1' }],
    })).toBe('属性标识格式不合法: 温度')
  })

  test('address 全空白 ⇒ `address 不能为空`（`requiredText` 先于长度那一条）', async () => {
    // 两句话是两条判据：`requiredText` 抓全空白，`ReadPoint` 抓超 512。
    // 合成一条的代价是 512 那格漏过去（那时 address 非空但超长）。
    expect(await rejectOfConfig({
      ...base(),
      points: [{ identifier: '温度', address: '   ' }],
    })).toBe('address 不能为空')
  })

  test('一个点位不是对象 ⇒ `identifier 不能为空`（Jackson 的 NullNode 也走这一条）', async () => {
    for (const point of [null, 5, 'abc', [], true]) {
      expect(await rejectOfConfig({ ...base(), points: [point] })).toBe('identifier 不能为空')
    }
  })

  test('可选的 `unit`：不是字符串就当没给（不报错）', async () => {
    expect(await rejectOfConfig({
      ...base(),
      points: [{ identifier: 'a', address: 'r:1', unit: 5 }],
    })).toBeNull()
  })
})

describe('两条规则的元数据（DI 与调用顺序）', () => {
  test('id 唯一、models 各管哪些、顺序固定', () => {
    const capability = new CapabilityBindingRule()
    const polling = new PollingBindingRule()
    expect([capability.id, polling.id]).toEqual([
      'iot-assembly.capability-binding',
      'iot-assembly.polling-binding',
    ])
    // 能力校验先于轮询校验：JVM 的 `validate()` 里 `bindingValidator.validate` 在前，
    // 所以同一份请求同时踩两条时，文案是「专有编解码能力不存在」而不是轮询那句。
    expect(capability.order).toBeLessThan(polling.order)
    expect([...capability.models].sort()).toEqual(['iotDriverBinding', 'iotThingBinding'])
    // 轮询只服务 driver 侧：thing-binding 的 configuration 是「字段映射」，没有 transport。
    expect([...polling.models]).toEqual(['iotDriverBinding'])
  })

  test('两条都只实现 `beforeWrite`（`afterWrite` 等钩子缺席）', () => {
    const capability = new CapabilityBindingRule() as unknown as Record<string, unknown>
    const polling = new PollingBindingRule() as unknown as Record<string, unknown>
    expect(typeof capability['beforeWrite']).toBe('function')
    expect(capability['afterWrite']).toBeUndefined()
    expect(capability['beforeDelete']).toBeUndefined()
    expect(typeof polling['beforeWrite']).toBe('function')
    expect(polling['afterWrite']).toBeUndefined()
  })
})

describe('顺序：能力先判，轮询后判', () => {
  test('同时踩两条时文案来自能力校验', async () => {
    // `capabilityKey: 'NOPE'` 且 transport 是 POLLING：能力那一句先出。
    const values = valuesOf({
      capabilityKey: 'NOPE',
      capabilityVersion: '1.0.0',
      status: 1,
      configuration: JSON.stringify({ transport: 'POLLING' }),
    })
    const rules = [new CapabilityBindingRule(), new PollingBindingRule()]
      .sort((left, right) => left.order - right.order)
    let message: string | null = null
    for (const rule of rules) {
      try {
        await rule.beforeWrite?.('create', values)
      } catch (error) {
        if (!isPlatformError(error)) throw error
        message ??= error.message
      }
    }
    expect(message).toBe('专有编解码能力不存在: NOPE')
  })

  test('能力那一条通过之后，轮询那一条仍然会拦住', async () => {
    // 这一格是「`sort` 把两条都跑完」的证据：`message` 只有一句，但两句都会被跑到。
    expect(typeof platformError).toBe('function')
    const values = valuesOf({
      capabilityKey: null,
      status: 1,
      configuration: JSON.stringify({ transport: 'POLLING', connectionString: 'x', points: 'oops' }),
    })
    const capability = new CapabilityBindingRule()
    const polling = new PollingBindingRule()
    expect(await rejectionOf(capability, Object.fromEntries(values))).toBeNull()
    expect(await rejectionOf(polling, Object.fromEntries(values))).toBe('请配置采集点位')
  })
})
