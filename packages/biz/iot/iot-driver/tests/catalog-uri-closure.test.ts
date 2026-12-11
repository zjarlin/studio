import { describe, expect, test } from 'bun:test'
import { BUILTIN_DRIVERS, describeDriverRegistry } from '@zjarlin/plc4x-ts'
import { parsePlcUri, parsePlcUriShape } from '@zjarlin/plc4x-ts/shared'
import { driversOf, visibleDriversOf } from '../backend/catalog/driver-catalog.ts'
import type { DriverDescriptor } from '../shared/index.ts'

/**
 * 「连接参数表单」与「URI 解析」必须闭合：**页面上能填的每个键，URI 层都接受**。
 *
 * ## 为什么这条值得单独一份用例
 *
 * 拆包之后这两件事住在不同的包里：表单的键来自 `driver-catalog.ts` 的 `options`
 * （本包，由 `plc4x-ts` 的驱动声明派生），接受的键来自 `plc4x-ts` 的
 * `validateProtocolParams()`（驱动声明 + `CONNECTION_PARAMETERS` + 传输参数 + 认证参数）。
 * 两边各自演进时症状分两种：
 *
 * - 表单**多**一个键 → 现场填了、`parsePlcUri` 报「未知连接参数」。页面看起来一切
 *   正常，只是保存后连不上，而报错在 worker 日志里；
 * - 表单**少**一个键 → 机架/网络号这类必需参数在界面上配不了，只能用隐藏的
 *   「连接串」字段绕过。
 *
 * 两种都不会在任何一处编译或运行时报错。所以判据写成「把表单的每个键原样拼进
 * 一条 URI 再解析一遍」—— 那正是页面按下「保存」之后发生的事。
 *
 * ## 为什么按驱动声明而不是按 `BUILTIN_DRIVERS`
 *
 * 目录的 `options` 是 `describeDriverRegistry(BUILTIN_DRIVERS)` 派生的（同协议取栈顶）。
 * 这里必须用**同一份**声明造 URI，否则「目录按 A 生成、解析按 B 校验」会假绿。
 *
 * ## 为什么三份驱动要跳过
 *
 * `mqtt` / `opcua` 由 `@zjarlin/mqtt-ts` / `@zjarlin/opcua-ts` 接入，不在 `plc4x-ts`
 * 的驱动表里；`custom-tcp` / `custom-udp` / `modbus-strict` / `mtsics` 等「Kotlin
 * 遗留、TS 未实现」的目录项也同理（它们的 `options` 恒为空，本用例的过滤条件天然跳过）。
 * 判据是「有 `plc4x-ts` 声明的驱动才比」，不是「凡是目录里的都比」—— 后者会把
 * 「这个协议本来就由别的包实现」误报成参数表漂移。
 */

/** plc4x-ts 声明的协议名 → 声明。 */
const declarations = new Map(describeDriverRegistry(BUILTIN_DRIVERS).map((item) => [item.protocol, item]))

/**
 * 目录项 → 库声明；**只有 `plc4x:*` 那批**才有声明。
 *
 * 判据是「`options` 从哪来」：`driver-catalog.ts` 的 `industrialOf()` 只为
 * `plc4x:*` 的目录项读驱动声明，Kotlin 遗留项（`fins` / `mtsics` / `custom-tcp` …）
 * 的 `options` 恒为空表 —— 它们 TS 侧还没有实现，页面据此不渲染表单。
 *
 * 把它们也拉进来比会得到一条假缺陷（「`fins` 库声明了 station，表单里没有」），
 * 而真实情况是「`fins` 是 `omron-fins-tcp` 的 Kotlin 别名，TS 侧已由
 * `plc4x:omron-fins-tcp` 承担，`fins` 本身不在界面下拉里」。
 *
 * 旧别名（`plc4x:s7` / `plc4x:siemens-s7`）由 `normalizeProtocolName()` 归一到
 * `siemens-s7-200smart`；这里按**示例串的协议段**解析，那是目录里唯一一处
 * 已经归一化过的协议名，比在测试里再抄一张别名表可靠。
 */
function declarationOf(driver: DriverDescriptor) {
  if (!driver.driverId.startsWith('plc4x:')) return undefined
  const direct = declarations.get(driver.driverId.slice('plc4x:'.length))
  if (direct !== undefined) return direct
  const example = driver.connectionExample
  if (example === undefined) return undefined
  try {
    return declarations.get(parsePlcUriShape(example).protocol)
  } catch {
    return undefined
  }
}

/**
 * 一份**合法**的表单值。
 *
 * 必须从库声明里取 `min` / `default`，不能拍一个 `1`：`pdu-size` 的合法区间是
 * 64..4096，拍 `1` 会让这条用例因为「测试自己造了个非法值」而红。
 *
 * 区间也从库声明取（`DriverOption.min` / `max` 由 `toOption()` 从 `PlcParameterSpec`
 * 搬过来）。这一条曾经是缺口：`options` 只搬了 name/type/required/default，
 * 于是页面把 `unit-id` 的 0..255 写死在模板里，而库把 `pdu-size` 定成 64..4096 ——
 * 症状是「界面填得进去、保存后 worker 报 CONNECT_FAILED」，用户看不到任何红字。
 */
function sampleValueOf(
  option: DriverDescriptor['options'][number],
  declaration: ReturnType<typeof declarationOf>,
): string {
  if (option.type === 'BOOLEAN') return 'true'
  // 有取值域就取第一项：这是**页面下拉的第一格**，也就是用户第一次落值的地方。
  // 早先这里按参数名写 `if (option.name === 'byte-order') return 'ABCD'` —— 那正说明
  // 契约当时没有 `enums`，用例只好绕过去；现在 `enums` 齐了，判断也一起没了。
  const firstEnum = option.enums?.[0]
  if (firstEnum !== undefined) return firstEnum
  const spec = (declaration?.connectionParameters ?? []).find((item) => item.name === option.name)
  if (option.type === 'INTEGER' || option.type === 'LONG') {
    if (option.defaultValue !== undefined) return option.defaultValue
    // 契约里已经有 `min`：这里优先用它，`spec.min` 只作为「契约漏搬」的兜底探针
    // —— 两者不一致本身就说明 `toOption()` 掉了字段。
    if (option.min !== undefined) return String(option.min)
    if (spec?.min !== undefined) return String(spec.min)
    return option.type === 'LONG' ? '1000' : '1'
  }
  return option.defaultValue ?? 'sample'
}

/** 一条 URI：把给定的表单键都放进 query，目标沿用目录里的示例地址。 */
function uriOf(
  driver: DriverDescriptor,
  options: readonly DriverDescriptor['options'][number][],
  declaration: ReturnType<typeof declarationOf>,
): string {
  const base = driver.connectionExample ?? `${driver.driverId}://127.0.0.1:1`
  const [head = base] = base.split('?')
  const query = options
    .map((option) => `${encodeURIComponent(option.name)}=${encodeURIComponent(sampleValueOf(option, declaration))}`)
    .join('&')
  return query.length === 0 ? head : `${head}?${query}`
}

describe('表单键 ⊆ URI 接受的键', () => {
  const checked = driversOf()
    .map((driver) => ({ driver, declaration: declarationOf(driver) }))
    .filter((entry): entry is { driver: DriverDescriptor; declaration: NonNullable<ReturnType<typeof declarationOf>> } =>
      entry.declaration !== undefined && entry.driver.options.length > 0)

  test('至少覆盖 12 条有库声明的驱动（参数表按驱动声明生成，不是空转）', () => {
    expect(checked.length).toBeGreaterThanOrEqual(12)
  })

  test('每条驱动的每个表单键都能被 parsePlcUri 接受', () => {
    const problems: string[] = []
    for (const { driver, declaration } of checked) {
      for (const option of driver.options) {
        try {
          parsePlcUri(uriOf(driver, [option], declaration), declaration)
        } catch (error) {
          problems.push(`${driver.driverId} 的 ${option.name}：${(error as Error).message}`)
        }
      }
    }
    expect(problems).toEqual([])
  })

  test('整张表单一次性提交也能解析（键之间不冲突，例如别名撞车）', () => {
    const problems: string[] = []
    for (const { driver, declaration } of checked) {
      try {
        parsePlcUri(uriOf(driver, driver.options, declaration), declaration)
      } catch (error) {
        problems.push(`${driver.driverId}：${(error as Error).message}`)
      }
    }
    expect(problems).toEqual([])
  })
})

describe('界面可见的驱动全部有可解析的示例地址', () => {
  test('每条可见驱动的 connectionExample 都能拆出 protocol 与传输（试连的 fallback 依赖它）', () => {
    const problems: string[] = []
    for (const driver of visibleDriversOf()) {
      const example = driver.connectionExample
      if (example === undefined) {
        // 试连在缺 `url` 时用示例地址；没有示例就只能报 UNKNOWN，页面上的「测试」
        // 按钮会永远拿不到结论 —— 那对本仓「每个可见驱动都要能测」的判据是不合格。
        problems.push(`${driver.driverId}：没有 connectionExample，试连缺省时只能报 UNKNOWN`)
        continue
      }
      try {
        const shape = parsePlcUriShape(example)
        if (shape.protocol.length === 0) problems.push(`${driver.driverId}：示例地址拆不出协议段（${example}）`)
      } catch (error) {
        problems.push(`${driver.driverId}：${(error as Error).message}`)
      }
    }
    expect(problems).toEqual([])
  })
})

describe('契约里的区间与枚举必须与库声明一致', () => {
  test('库声明有的 min / max / values，目录项一个都不能漏', () => {
    /**
     * 判据是**逐个比对**而不是「有没有」：`toOption()` 里有条件展开
     * （`...(spec.min === undefined ? {} : { min: spec.min })`），写成「有就比」
     * 会让「库新增了 max、契约没搬」这件事在两边都 `undefined` 时静默通过。
     *
     * 这条守的是页面能拦住非法输入 —— 拦不住的后果不是报错，是「填了、存了、
     * 采集一直 bad」。
     */
    const problems: string[] = []
    for (const { driver, declaration } of driversOf()
      .map((driver) => ({ driver, declaration: declarationOf(driver) }))
      .filter((entry): entry is { driver: DriverDescriptor; declaration: NonNullable<ReturnType<typeof declarationOf>> } =>
        entry.declaration !== undefined && entry.driver.options.length > 0)) {
      for (const spec of declaration.connectionParameters ?? []) {
        const option = driver.options.find((item) => item.name === spec.name)
        if (option === undefined) {
          problems.push(`${driver.driverId}：库声明了 ${spec.name}，表单里没有`)
          continue
        }
        if (spec.min !== undefined && option.min !== spec.min) {
          problems.push(`${driver.driverId}.${spec.name}：min 库 ${spec.min} / 表单 ${option.min}`)
        }
        if (spec.max !== undefined && option.max !== spec.max) {
          problems.push(`${driver.driverId}.${spec.name}：max 库 ${spec.max} / 表单 ${option.max}`)
        }
        const enums = spec.values === undefined ? undefined : [...spec.values]
        if (enums !== undefined && JSON.stringify(option.enums) !== JSON.stringify(enums)) {
          problems.push(`${driver.driverId}.${spec.name}：enums 库 ${JSON.stringify(enums)} / 表单 ${JSON.stringify(option.enums)}`)
        }
      }
    }
    expect(problems).toEqual([])
  })
})
