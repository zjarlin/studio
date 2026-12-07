/**
 * 变量与函数的**内容校验** —— Kotlin `validateResource()` 的两个分支，以及它们各自
 * 用到的三块可选配置（`history` / `engineering` / `alarm`）。
 *
 * 冻结语义来自四个文件（`cd studio && git show f90601df:<path>`）：
 *
 * | Kotlin | 行数 | 这里 |
 * | --- | --- | --- |
 * | `ScadaAssetValidation.kt` 的 `validateResource()` 的 `"VARIABLE"` 分支（`:42`） | 58 | {@link validateVariableContent} |
 * | 同上 `"FUNCTION"` 分支（`:90`） | 16 | {@link validateFunctionContent} |
 * | `ScadaVariableHistory.kt` 的 `validateVariableHistory()`（`:31`） | 32 | 私有 `validateHistory` |
 * | `ScadaEngineering.kt` 的 `validateVariableEngineering()` / `validateVariableScaling()`（`:24`/`:60`） | 60 | 私有 `validateEngineering` / `validateScaling` |
 * | `ScadaVariableAlarm.kt` 的 `validateVariableAlarm()`（`:20`） | 45 | 私有 `validateAlarm` |
 *
 * ## 为什么这一轮必须把它搬过来
 *
 * 点表（`PUT /variable-table`）走的是「先解析成 content，再逐行校验」的路径：
 * Kotlin 的 `variableRow()` 在最后一步调 `validateHeader(code, name, "VARIABLE")` 与
 * `validateResource("VARIABLE", content)`，**校验不通过的行不进计划**。少了这一段，
 * 点表就能写进一个「内部变量值类型不对」「量程上限小于下限」「告警限落在量程外」
 * 的位号 —— 而库里那一行随后会让 `GET /runtime` 采样时静默 BAD。
 *
 * ## 文案是契约，不是描述
 *
 * 每一句 `platformError('validation', …)` 的字符串与 Kotlin 逐字相同，包括两处
 * **带空格**的（`位号量程下限 应为数值`、`告警限值 lolo 应为数值`）—— 它们来自
 * Kotlin 的字符串插值 `"位号$label 应为数值"`，去掉那个空格就等于改了文案。
 * 前端按这些句子分支（例如「量程上限不能小于下限」高亮两个输入框），
 * 而 `tests/asset-variable.test.ts` 逐条钉住它们。
 *
 * ## 与 Kotlin 的**有意**偏离
 *
 * 1. **不校验 `content["value"]` 的 `Number` 窄化**：Kotlin 的 `value is Number`
 *    对 `NaN` 也成立，随后用 `toDouble().isFinite()` 排除；JS 侧 `typeof === 'number'`
 *    同样包含 `NaN` 与 `Infinity`，判据 `Number.isFinite()` 一一对应。
 * 2. **`engineering.containsKey("x")` → `Object.hasOwn(block, 'x')`**：Kotlin 的
 *    `containsKey` 判「键在」，`undefined` 值也算在。改成 `block.x !== undefined`
 *    会让 `{rangeMin: null}` 与「没写」变成两件事，而 Kotlin 那边它们是两件事
 *    （`null` 会走 `bound(it)` 抛「应为数值」）。
 * 3. **`as? Number` 不接受数字字符串**：与 Kotlin 的 `as? Number` 一致
 *    （`"1"` 不是 `Number`）。点表解析阶段已经把单元格转成了真数字，所以这条
 *    差异只在「手工拼 content」时才走得到。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { engineering } from './asset-table.ts'
import { isRecord, validateHeader } from './asset-validation.ts'

/** 三基本类型；变量与函数的声明类型都落在这里。 */
const VALUE_TYPES = new Set(['number', 'string', 'boolean'])

/** 接口资产标识（Kotlin `DRAWING_API_CODE`，与画面绑定的接口同一套）。 */
const DRAWING_API_CODE = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/

/**
 * 接口变量的取值路径（Kotlin `DRAWING_API_PATH`）。
 *
 * 与 `scada-evaluator/assets.mjs#VARIABLE_API_PATH`、`scada-kernel` 的
 * `API_VALUE_PATH`、Kotlin 侧共四处，改一处必须四处一起改。
 */
const DRAWING_API_PATH = /^(?:\[[0-9]{1,4}\]|[A-Za-z_$][A-Za-z0-9_$]*)(?:\.[A-Za-z_$][A-Za-z0-9_$]*|\[[0-9]{1,4}\])*$/

/** 归档与告警的上界（`ScadaVariableHistory.kt` / `ScadaVariableAlarm.kt` 的常量）。 */
const ARCHIVE_MAX_DEADBAND = 1e12
const ARCHIVE_MAX_INTERVAL_SECONDS = 86_400
const ARCHIVE_MAX_RETENTION_DAYS = 3650
const ENGINEERING_MAX_UNIT = 24
const ENGINEERING_MAX_DESCRIPTION = 200
const ENGINEERING_MAX_ABSOLUTE = 1e12
const ALARM_MAX_ABSOLUTE = 1e12

/** 换算默认值：显式写 1/0 与不写等价（`SCADA_SCALING_DEFAULT_*`）。 */
const SCALING_DEFAULT_SCALE = 1
const SCALING_DEFAULT_OFFSET = 0

/** `history` 块允许的键（`SCADA_ARCHIVE_KEYS`）。 */
const ARCHIVE_KEYS = new Set(['enabled', 'deadband', 'intervalSeconds', 'retentionDays'])
/** `engineering` 块允许的键（`SCADA_ENGINEERING_KEYS`）。 */
const ENGINEERING_KEYS = new Set(['description', 'unit', 'decimals', 'rangeMin', 'rangeMax', 'scale', 'offset'])
/** `alarm` 块允许的键（`SCADA_ALARM_KEYS`）。 */
const ALARM_KEYS = new Set(['level', 'hihi', 'hi', 'lo', 'lolo', 'deadband'])
/** 告警等级的三种取值（`SCADA_ALARM_LEVELS`）。 */
const ALARM_LEVELS = new Set(['WARN', 'ALARM', 'CRITICAL'])
/** 函数参数类型只允许三基本类型（`FUNCTION_PARAMETER_TYPES`）。 */
const FUNCTION_PARAMETER_TYPES = new Set(['number', 'string', 'boolean'])

/**
 * 变量内容（Kotlin `validateResource("VARIABLE", …)`，`ScadaAssetValidation.kt:42`）。
 *
 * 六步，次序即语义：
 *
 * | 步 | 判据 | 为什么在这个位置 |
 * | --- | --- | --- |
 * | 1 | `type` ∈ {number,string,boolean} | 后面每一条都按它分支 |
 * | 2 | 四种来源各自的必填（值 / 设备+点位 / 表达式 / 接口+路径） | 来源决定「什么算填全」 |
 * | 3 | `history` 块 | 死区只对数值有意义，而「是不是数值」由第 1 步定 |
 * | 4 | `engineering` 块（含量程与换算） | 换算只对设备点位/接口取值有意义 |
 * | 5 | `alarm` 块 | 限值要与第 4 步的量程相容 |
 * | 6 | 内部数值初值 vs 量程 | 只有前五步都过了，「初值在量程内」才可判 |
 *
 * 第 6 步藏在 `validateVariableEngineering()` 里（Kotlin 同一个函数），所以这里
 * 也放在 `validateEngineering` 的尾部 —— 它是「量程」这条判据的最后一句。
 */
export function validateVariableContent(content: Record<string, unknown>): void {
  const type = typeof content.type === 'string' ? content.type : null
  if (type === null || !VALUE_TYPES.has(type)) {
    throw platformError('validation', '变量类型应为 number、string 或 boolean')
  }
  const source = content.source
  if (source === 'INTERNAL') {
    if (!internalValueMatches(content.value, type)) {
      throw platformError('validation', '内部变量的值与声明类型不一致')
    }
  } else if (source === 'DEVICE') {
    requireText(content, 'deviceId', 19)
    requireText(content, 'key', 255)
    const maxAge = maxAgeOf(content)
    if (maxAge < 1000 || maxAge > 3_600_000) {
      throw platformError('validation', '设备变量的有效时间应为 1 秒至 1 小时')
    }
  } else if (source === 'EXPRESSION') {
    requireText(content, 'expression', 16384)
  } else if (source === 'API') {
    const api = typeof content.api === 'string' ? content.api : null
    const path = typeof content.path === 'string' ? content.path.trim() : ''
    const maxAge = maxAgeOf(content)
    if (api === null || !DRAWING_API_CODE.test(api)) {
      throw platformError('validation', '接口变量需要选择接口资产')
    }
    if (path.length === 0 || path.length > 200 || !DRAWING_API_PATH.test(path)) {
      throw platformError('validation', '接口变量的取值路径只支持 a.b 与 [0] 下标（可以下标开头，如 [0].name）')
    }
    if (maxAge < 1000 || maxAge > 3_600_000) {
      throw platformError('validation', '接口变量的有效期应为 1 秒至 1 小时')
    }
  } else {
    throw platformError('validation', '请选择内部、设备、计算或接口变量')
  }
  validateHistory(content, type)
  validateEngineering(content, type)
  validateAlarm(content, type)
}

/**
 * 函数内容（Kotlin `validateResource("FUNCTION", …)`，`ScadaAssetValidation.kt:90`）。
 *
 * 四条判据的次序照抄：函数体长度 → 参数个数与重名 → 每个参数是合法标识符
 * （复用 `validateHeader`，所以参数名与资产标识同一套规则、同一句文案）→
 * 参数类型声明 → 返回类型。
 *
 * `params` 的判据是 `content["params"] as? List<*> ?: throw`：**缺键与给 `null`
 * 都是「函数参数应为列表」**，不是「零个参数」。零参数的函数在点表里写成
 * `f,名称,,number,body` —— 那一行的 `参数` 列是空串，解析器给的是 `[]`（列表），
 * 所以两者不会混。
 */
export function validateFunctionContent(content: Record<string, unknown>): void {
  requireText(content, 'body', 16384)
  const params = content.params
  if (!Array.isArray(params)) {
    throw platformError('validation', '函数参数应为列表')
  }
  const seen = new Set<unknown>()
  for (const param of params) {
    seen.add(param)
  }
  if (params.length > 16 || seen.size !== params.length) {
    throw platformError('validation', '函数最多支持 16 个不重名的参数')
  }
  for (const param of params) {
    if (typeof param !== 'string') {
      throw platformError('validation', '函数参数需为标识符')
    }
    validateHeader(param, param, 'VARIABLE')
  }
  validateParameterTypes(content, params as string[])
  const returns = content.returns
  if (typeof returns !== 'string' || !VALUE_TYPES.has(returns)) {
    throw platformError('validation', '请指定函数返回类型')
  }
}

/** `(content[key] as? Number)?.toLong() ?: 30000`：缺键与给非数字都回默认 30 秒。 */
function maxAgeOf(content: Record<string, unknown>): number {
  const value = content.maxAgeMillis
  return typeof value === 'number' ? Math.trunc(value) : 30_000
}

/** `requireText(content, key, maximum)`：空白与超长同一句。 */
function requireText(content: Record<string, unknown>, key: string, maximum: number): void {
  const value = content[key]
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maximum) {
    throw platformError('validation', `${key} 缺失或超出长度限制`)
  }
}

/** 内部变量的值与声明类型是否一致（Kotlin `validateResource` 的四条 `valid`）。 */
function internalValueMatches(value: unknown, type: string): boolean {
  if (type === 'number') {
    return typeof value === 'number' && Number.isFinite(value)
  }
  if (type === 'string') {
    return typeof value === 'string' && value.length <= 16384
  }
  return typeof value === 'boolean'
}

/** `history` 块（Kotlin `validateVariableHistory()`）。 */
function validateHistory(content: Record<string, unknown>, type: string): void {
  const history = content.history
  if (history === undefined) {
    return
  }
  if (!isRecord(history)) {
    throw platformError('validation', '历史归档配置应为对象')
  }
  assertKnownKeys(history, ARCHIVE_KEYS, '历史归档配置只支持归档开关、死区与归档周期')
  const enabled = history.enabled
  if (enabled !== undefined && typeof enabled !== 'boolean') {
    throw platformError('validation', '历史归档开关应为布尔值')
  }
  const deadband = history.deadband
  if (deadband !== undefined) {
    const value = asNumber(deadband, '历史归档死区应为数值')
    if (!Number.isFinite(value) || value < 0 || value > ARCHIVE_MAX_DEADBAND) {
      throw platformError('validation', '历史归档死区应为 0 至 1e12 之间的数值')
    }
    if (type !== 'number') {
      throw platformError('validation', '只有数值变量可以配置历史归档死区')
    }
  }
  const seconds = history.intervalSeconds
  if (seconds !== undefined) {
    const value = asNumber(seconds, '归档周期应为整数秒')
    if (!Number.isFinite(value) || value !== Math.floor(value) || value < 1 || value > ARCHIVE_MAX_INTERVAL_SECONDS) {
      throw platformError('validation', '归档周期应为 1 至 86400 之间的整数秒')
    }
  }
  const days = history.retentionDays
  if (days !== undefined) {
    const value = asNumber(days, '归档保留天数应为整数')
    if (!Number.isFinite(value) || value !== Math.floor(value) || value < 1 || value > ARCHIVE_MAX_RETENTION_DAYS) {
      throw platformError('validation', '归档保留天数应为 1 至 3650 之间的整数')
    }
  }
}

/**
 * `engineering` 块（Kotlin `validateVariableEngineering()` + `validateVariableScaling()`）。
 *
 * 尾部的「内部数值初值必须落在量程内」是 Kotlin 同一个函数的最后一段：
 * 它要读**第 2 步已经校验过**的 `value` 与第 4 步刚读出的量程，放在别处就少一半信息。
 */
function validateEngineering(content: Record<string, unknown>, type: string): void {
  const block = content.engineering
  if (block === undefined) {
    // Kotlin `val engineering = content["engineering"] ?: return`：整块缺省时
    // 换算、量程、初值三条判据全部不跑（`scale`/`offset` 只可能出现在这块里）。
    return
  }
  if (!isRecord(block)) {
    throw platformError('validation', '位号工程属性应为对象')
  }
  assertKnownKeys(block, ENGINEERING_KEYS, '位号工程属性只支持说明、单位、小数位、量程上下限与设备换算')
  const unit = block.unit
  if (unit !== undefined) {
    if (typeof unit !== 'string') {
      throw platformError('validation', '位号单位应为文本')
    }
    if (unit.length > ENGINEERING_MAX_UNIT || hasLowCodePoint(unit)) {
      throw platformError('validation', `位号单位不得超过 ${ENGINEERING_MAX_UNIT} 个字符`)
    }
  }
  const description = block.description
  if (description !== undefined) {
    if (typeof description !== 'string') {
      throw platformError('validation', '位号说明应为文本')
    }
    if (description.length > ENGINEERING_MAX_DESCRIPTION || hasLowCodePoint(description)) {
      throw platformError('validation', `位号说明不得超过 ${ENGINEERING_MAX_DESCRIPTION} 个字符`)
    }
  }
  const decimals = block.decimals
  if (decimals !== undefined) {
    const value = asNumber(decimals, '位号小数位应为整数')
    if (value !== Math.floor(value) || value < 0 || value > 6) {
      throw platformError('validation', '位号小数位应为 0 至 6 之间的整数')
    }
  }
  const rangeMin = hasOwn(block, 'rangeMin') ? engineeringBound(block.rangeMin, '量程下限') : null
  const rangeMax = hasOwn(block, 'rangeMax') ? engineeringBound(block.rangeMax, '量程上限') : null
  if (rangeMin !== null && rangeMax !== null && rangeMin > rangeMax) {
    throw platformError('validation', '位号量程上限不能小于下限')
  }
  const hasRange = hasOwn(block, 'rangeMin') || hasOwn(block, 'rangeMax')
  if (hasRange && type !== 'number') {
    throw platformError('validation', '只有数值变量可以配置量程')
  }
  validateScaling(content, block, type)
  // 内部数值变量的初值必须在量程内，避免点表里写出无法自洽的位号。
  if (type === 'number' && content.source === 'INTERNAL' && hasRange) {
    const value = content.value
    if (typeof value === 'number' && Number.isFinite(value)) {
      if (rangeMin !== null && value < rangeMin) {
        throw platformError('validation', '内部变量初值低于量程下限')
      }
      if (rangeMax !== null && value > rangeMax) {
        throw platformError('validation', '内部变量初值高于量程上限')
      }
    }
  }
}

/**
 * 原始量换算（Kotlin `validateVariableScaling()`）。
 *
 * 判据是「**键在**」而不是「值非默认」：Kotlin 用 `engineering.containsKey`，所以
 * 写 `scale: 1` 也要过这一关 —— 它同样要求「数值型设备点位或接口变量」。
 * 放宽成 `scale !== 1` 会让一个内部变量的 `{scale: 1}` 静默通过，而 JVM 上 400。
 */
function validateScaling(
  content: Record<string, unknown>,
  block: Record<string, unknown>,
  type: string,
): void {
  if (!hasOwn(block, 'scale') && !hasOwn(block, 'offset')) {
    return
  }
  if ((content.source !== 'DEVICE' && content.source !== 'API') || type !== 'number') {
    throw platformError('validation', '只有数值型设备点位或接口变量可以配置换算系数与偏移')
  }
  const scale = hasOwn(block, 'scale') ? scalingOf(block.scale, '换算系数') : null
  if (hasOwn(block, 'offset')) {
    scalingOf(block.offset, '换算偏移')
  }
  if (scale === 0) {
    throw platformError('validation', '位号换算系数不能为 0')
  }
}

/** `alarm` 块（Kotlin `validateVariableAlarm()`）。 */
function validateAlarm(content: Record<string, unknown>, type: string): void {
  const alarm = content.alarm
  if (alarm === undefined) {
    return
  }
  if (!isRecord(alarm)) {
    throw platformError('validation', '位号告警配置应为对象')
  }
  assertKnownKeys(alarm, ALARM_KEYS, '位号告警配置只支持告警等级、告警死区与四个限值')
  if (type !== 'number') {
    throw platformError('validation', '只有数值变量可以配置告警限')
  }
  const level = alarm.level
  if (level !== undefined) {
    if (typeof level !== 'string') {
      throw platformError('validation', '告警等级应为文本')
    }
    if (!ALARM_LEVELS.has(level)) {
      throw platformError('validation', '告警等级应为 WARN、ALARM 或 CRITICAL')
    }
  }
  const deadband = alarm.deadband
  if (deadband !== undefined) {
    const value = asNumber(deadband, '告警死区应为数值')
    if (!Number.isFinite(value) || value < 0 || value > ALARM_MAX_ABSOLUTE) {
      throw platformError('validation', '告警死区应为 0 至 1e12 之间的数值')
    }
  }
  // 四个限值按 低低限 → 低限 → 高限 → 高高限 读取；**留空的键不参与**顺序与量程比较。
  const limits: ReadonlyArray<readonly [string, number | null]> = [
    ['lolo', hasOwn(alarm, 'lolo') ? alarmBound(alarm.lolo, 'lolo') : null],
    ['lo', hasOwn(alarm, 'lo') ? alarmBound(alarm.lo, 'lo') : null],
    ['hi', hasOwn(alarm, 'hi') ? alarmBound(alarm.hi, 'hi') : null],
    ['hihi', hasOwn(alarm, 'hihi') ? alarmBound(alarm.hihi, 'hihi') : null],
  ]
  // 顺序按 低低限 ≤ 低限 ≤ 高限 ≤ 高高限 逐对比较；中间留空的限值跳过，与下一个有值的比。
  for (let index = 0; index < limits.length - 1; index += 1) {
    const left = limits[index]?.[1] ?? null
    if (left === null) {
      continue
    }
    const right = limits.slice(index + 1).find((entry) => entry[1] !== null)?.[1] ?? null
    if (right === null) {
      continue
    }
    if (left > right) {
      throw platformError('validation', '告警限顺序应为低低限 ≤ 低限 ≤ 高限 ≤ 高高限')
    }
  }
  // 限值必须落在量程内，否则画面上的量程与告警永远对不上。
  // 读的是**已通过校验**的 `engineering` 块（`engineering()` 会忽略未知键与默认换算）。
  const range = engineering(content)
  for (const [key, value] of limits) {
    if (value === null) {
      continue
    }
    if (range.rangeMin !== null && value < range.rangeMin) {
      throw platformError('validation', `告警限值低于量程下限：${key}`)
    }
    if (range.rangeMax !== null && value > range.rangeMax) {
      throw platformError('validation', `告警限值高于量程上限：${key}`)
    }
  }
}

/** 函数参数类型声明（Kotlin `validateFunctionParameterTypes()`）。 */
function validateParameterTypes(content: Record<string, unknown>, parameters: readonly string[]): void {
  const declared = content.paramTypes
  if (declared === undefined) {
    return
  }
  if (!isRecord(declared)) {
    throw platformError('validation', '函数参数类型应为对象')
  }
  const names = new Set(parameters)
  for (const [key, value] of Object.entries(declared)) {
    if (!names.has(key)) {
      throw platformError('validation', `参数类型 ${key} 没有同名参数`)
    }
    if (typeof value !== 'string' || !FUNCTION_PARAMETER_TYPES.has(value)) {
      throw platformError('validation', '函数参数类型只支持 number、string 或 boolean')
    }
  }
}

/** `block.keys` 里有不认识的键（或键不是字符串）→ 一句「只支持…」。 */
function assertKnownKeys(block: Record<string, unknown>, allowed: ReadonlySet<string>, message: string): void {
  for (const key of Object.keys(block)) {
    if (!allowed.has(key)) {
      throw platformError('validation', message)
    }
  }
}

/** 位号工程属性的数值（Kotlin 同名的 private `bound`，文案带一个空格）。 */
function engineeringBound(value: unknown, label: string): number {
  const number = asNumber(value, `位号${label} 应为数值`)
  if (!Number.isFinite(number) || Math.abs(number) > ENGINEERING_MAX_ABSOLUTE) {
    throw platformError('validation', `位号${label} 超出允许范围`)
  }
  return number
}

/** 换算系数 / 偏移（Kotlin 的 private `scaling`，同样带一个空格）。 */
function scalingOf(value: unknown, label: string): number {
  const number = asNumber(value, `位号${label} 应为数值`)
  if (!Number.isFinite(number) || Math.abs(number) > ENGINEERING_MAX_ABSOLUTE) {
    throw platformError('validation', `位号${label} 应为有限数值`)
  }
  return number
}

/** 告警限值（Kotlin 的 private `bound`）。 */
function alarmBound(value: unknown, label: string): number {
  const number = asNumber(value, `告警限值 ${label} 应为数值`)
  if (!Number.isFinite(number) || Math.abs(number) > ALARM_MAX_ABSOLUTE) {
    throw platformError('validation', `告警限值 ${label} 超出允许范围`)
  }
  return number
}

/** `(value as? Number)?.toDouble() ?: throw`。 */
function asNumber(value: unknown, message: string): number {
  if (typeof value !== 'number') {
    throw platformError('validation', message)
  }
  return value
}

/** `block.containsKey(key)` 的等价物：`{x: undefined}` 也算「键在」。 */
function hasOwn(block: Record<string, unknown>, key: string): boolean {
  return Object.hasOwn(block, key)
}

/** Kotlin `string.any { char -> char.code < 32 }`：单位与说明里不许有控制字符。 */
function hasLowCodePoint(value: string): boolean {
  for (const char of value) {
    if (char.codePointAt(0)! < 32) {
      return true
    }
  }
  return false
}
