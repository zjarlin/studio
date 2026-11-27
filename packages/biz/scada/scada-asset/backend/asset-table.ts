/**
 * 点表导出 —— 变量与函数两张表的**写出**半边。
 *
 * 冻结语义来自 Kotlin 三个文件（`git show f90601df:<path>`）：
 *
 * | Kotlin | 行数 | 这里 |
 * | --- | --- | --- |
 * | `ScadaVariableTable.kt` 的 `exportVariableTable()`（`:386`） | 42 | {@link exportVariableTable} |
 * | `ScadaFunctionTable.kt` 的 `exportFunctionTable()`（`:172`） | 23 | {@link exportFunctionTable} |
 * | `ScadaTableSupport.kt` 的 `escapeCell()` / `tableNumber()`（`:82`/`:86`） | 6 | {@link escapeCell}、{@link tableNumber} |
 *
 * 另有四个「配置块解析」来自 `ScadaVariableHistory.kt` 的 `archiveConfig()`、
 * `ScadaEngineering.kt` 的 `engineering()`、`ScadaVariableAlarm.kt` 的
 * `alarmConfig()` —— 它们只被导出用到的那一半搬过来（`archiveConfig` 的
 * `suppressArchive` 一侧不搬，那是采样入库的事）。
 *
 * ## 为什么「导出」能单独先落
 *
 * `GET /variable-table` 与 `GET /function-table` 是纯读：`readState()` 之后把资产
 * 拼成一段 TSV。导入那半边（`PUT` 两条、`POST` 两条）要跑整份行解析与「同标识
 * 更新还是新建」的判定，那是另一件事；而导出与导入**共用表头与列序**，
 * 这一轮先把列序钉死，导入落地时它就不用再动。
 *
 * ## 「可再次导入」是这条的唯一目标
 *
 * 列顺序不是排版偏好：`VARIABLE_TABLE_HEADER` 的 26 列与 `parseVariableTable()`
 * 的 `cells[0]`…`cells[25]` 是同一份契约。改列序等于改协议，会让已经导出的
 * 文件在导入时报「列数超出点表格式」或（更糟）静默写错字段。
 *
 * ## 与 Kotlin 的**有意**偏离
 *
 * 1. **`Double.toString()` 的形态**：Kotlin 的 `tableNumber()` 对非整数用
 *    `value.toString()`，JS 的 `String(value)` 在 `1e21`、`1e-7` 上与它不同
 *    （Kotlin 给 `1.0E21` / `1.0E-7`，JS 给 `1e+21` / `1e-7`）。落进这条差异的
 *    只有「量程/死区/换算系数恰好是那种量级」的构造值；常用量级（`0.5`、`1.25`、
 *    `100`）两边一致。台账已记。
 * 2. **`content["x"]?.toString()`**：Kotlin 的 `Any?.toString()` 对
 *    `Map`/`List` 给 `{a=1}` / `[1, 2]`（Kotlin 的集合字面量），而 JS 的
 *    `String(obj)` 给 `[object Object]`。变量内容里这些字段（`type`、`source`、
 *    `deviceId`、`key`、`api`、`path`、`expression`、`value`）在前端都写成字符串，
 *    真的塞进对象时 Kotlin 那边导出的也不是可再导入的文本 —— 这一条只在
 *    「库里的 JSON 被人手工改坏」时才走到。
 */
import type { ScadaAssetView } from '../shared/index.ts'
import { isRecord } from './asset-validation.ts'

/** 变量点表的列数（Kotlin `VARIABLE_TABLE_COLUMNS`）。 */
export const VARIABLE_TABLE_COLUMNS = 26

/**
 * 变量点表的表头，同时也是列序契约。
 *
 * 末尾十二列是归档配置、位号工程属性、告警限、换算与接口取值 ——
 * 导入侧按同一组下标读，所以这里**不能**重排、不能插队。
 */
export const VARIABLE_TABLE_HEADER: readonly string[] = [
  '标识', '名称', '类型', '来源', '值/表达式', '设备', '点位', '有效秒数',
  '归档', '死区', '归档周期(秒)', '保留天数', '单位', '小数位', '量程下限', '量程上限', '说明',
  '低低限', '低限', '高限', '高高限', '告警等级', '换算系数', '换算偏移', '接口', '取值路径',
]

/** 函数点表的表头（Kotlin `FUNCTION_TABLE_HEADER`，六列）。 */
export const FUNCTION_TABLE_HEADER: readonly string[] = ['标识', '名称', '参数', '返回类型', '函数体', '参数类型']

/** 归档周期的上界（秒），Kotlin `SCADA_ARCHIVE_MAX_INTERVAL_SECONDS`。 */
const ARCHIVE_MAX_INTERVAL_SECONDS = 86_400
/** 保留天数的上界，Kotlin `SCADA_ARCHIVE_MAX_RETENTION_DAYS`。 */
const ARCHIVE_MAX_RETENTION_DAYS = 3650
/** 换算系数的默认值：写 1 与不写等价（Kotlin `SCADA_SCALING_DEFAULT_SCALE`）。 */
const SCALING_DEFAULT_SCALE = 1
/** 换算偏移的默认值：写 0 与不写等价（Kotlin `SCADA_SCALING_DEFAULT_OFFSET`）。 */
const SCALING_DEFAULT_OFFSET = 0
/** 合法的告警等级（Kotlin `SCADA_ALARM_LEVELS`）。 */
const ALARM_LEVELS = new Set(['WARN', 'ALARM', 'CRITICAL'])

/**
 * 变量点表的文本（`GET /variable-table` 的 `text`）。
 *
 * 按 `code` 升序 —— 不是 `name`：点表是给运维对表的，标识才是主键，而
 * `readState()` 的 `assets` 是 `kind,name,id` 序（`name` 是给人看的目录顺序）。
 *
 * 三处「空值写什么」都是契约：
 *
 * | 情形 | 写什么 |
 * | --- | --- |
 * | `source` 缺键 | `INTERNAL`（不是空） |
 * | `source` 是 `DEVICE`/`API` 的「值」 | **空**：那是外部实时量，写进去再导入会变成常量 |
 * | `source` 是 `EXPRESSION` 的「值」 | `expression` 字段 |
 * | `maxAgeMillis` 缺键且来源是 `DEVICE`/`API` | `30`（导入的默认值就是这个数） |
 *
 * 最后一条尤其不能省：设备点位与接口取值的有效秒数是**外部实时量**的属性，
 * 导出时不写回去，再导入就退回默认 30 秒 —— 用户调过的 5 秒会静默变回 30 秒。
 *
 * 换行直接拒绝（`变量 <code> 的文本含换行…`）：一行一条记录是点表的格式前提，
 * 静默把换行改成空格会让「导入回来变了内容」变成不可见的错。
 */
export function exportVariableTable(assets: readonly ScadaAssetView[]): string {
  const rows = assets.filter((asset) => asset.kind === 'VARIABLE').sort(compareCode)
  const lines = [VARIABLE_TABLE_HEADER.map((cell) => escapeCell(cell, '\t')).join('\t')]
  for (const asset of rows) {
    const content = asset.content
    const source = textOr(content.source, 'INTERNAL')
    const value = source === 'DEVICE' || source === 'API'
      ? ''
      : source === 'EXPRESSION'
        ? textOr(content.expression, '')
        : textOr(content.value, '')
    // 外部实时量的有效秒数必须写回去，否则再导入会退回默认值。
    const millis = numberOrNull(content.maxAgeMillis)
    const seconds = millis === null
      ? (source === 'DEVICE' || source === 'API' ? '30' : '')
      : String(Math.trunc(millis / 1000))
    const archive = archiveConfig(content)
    const engineeringBlock = engineering(content)
    const alarm = alarmConfig(content)
    const cells = [
      asset.code,
      asset.name,
      textOr(content.type, ''),
      source,
      value,
      textOr(content.deviceId, ''),
      textOr(content.key, ''),
      seconds,
      archive.enabled ? '是' : '否',
      archive.deadband > 0 ? tableNumber(archive.deadband) : '',
      archive.intervalMillis > 0 ? String(Math.trunc(archive.intervalMillis / 1000)) : '',
      archive.retentionDays > 0 ? String(archive.retentionDays) : '',
      engineeringBlock.unit ?? '',
      engineeringBlock.decimals === null ? '' : String(engineeringBlock.decimals),
      engineeringBlock.rangeMin === null ? '' : tableNumber(engineeringBlock.rangeMin),
      engineeringBlock.rangeMax === null ? '' : tableNumber(engineeringBlock.rangeMax),
      engineeringBlock.description ?? '',
      alarm.lolo === null ? '' : tableNumber(alarm.lolo),
      alarm.lo === null ? '' : tableNumber(alarm.lo),
      alarm.hi === null ? '' : tableNumber(alarm.hi),
      alarm.hihi === null ? '' : tableNumber(alarm.hihi),
      alarm.level ?? '',
      engineeringBlock.scale === null ? '' : tableNumber(engineeringBlock.scale),
      engineeringBlock.offset === null ? '' : tableNumber(engineeringBlock.offset),
      source === 'API' ? textOr(content.api, '') : '',
      source === 'API' ? textOr(content.path, '') : '',
    ]
    // 行内换行会破坏「一行一条记录」，宁可明确拒绝也不静默改写用户文本。
    if (cells.some((cell) => cell.includes('\n') || cell.includes('\r'))) {
      throw tableError(`变量 ${asset.code} 的文本含换行，无法导出为点表，请在变量编辑器中处理`)
    }
    lines.push(cells.map((cell) => escapeCell(cell, '\t')).join('\t'))
  }
  // 末尾一个换行：与 Kotlin `lines.joinToString("\n") + "\n"` 一致。
  return `${lines.join('\n')}\n`
}

/**
 * 函数点表的文本（`GET /function-table` 的 `text`）。
 *
 * 按 `code` 升序（同变量表）。六列，`参数` 用 `, ` 连接、`参数类型` 用
 * `k:v` 再 `, ` 连接 —— 两种分隔符都是导入侧 `parseFunctionTable()` 认的。
 *
 * 只有一处拒绝：函数体含换行（`函数 <code> 的函数体含换行…`）。参数、类型、
 * 返回值里出现换行不单独判 —— 它们会被 `split(',')` 之后的 `trim()` 吃掉，
 * 而函数体是要原样保留的源码，改写它就等于改用户的函数。
 */
export function exportFunctionTable(assets: readonly ScadaAssetView[]): string {
  const rows = assets.filter((asset) => asset.kind === 'FUNCTION').sort(compareCode)
  const lines = [FUNCTION_TABLE_HEADER.map((cell) => escapeCell(cell, '\t')).join('\t')]
  for (const asset of rows) {
    const content = asset.content
    const params = Array.isArray(content.params)
      ? content.params.map((param) => stringOf(param)).join(', ')
      : ''
    const body = textOr(content.body, '')
    // `paramTypes` 是 `Map<String,String>`：键序在 JSON 里保留，这里照原序输出
    // （Kotlin `entries.joinToString` 也走插入序）。
    const types = isRecord(content.paramTypes)
      ? Object.entries(content.paramTypes).map(([key, value]) => `${key}:${stringOf(value)}`).join(', ')
      : ''
    if (body.includes('\n') || body.includes('\r')) {
      throw tableError(`函数 ${asset.code} 的函数体含换行，无法导出为点表，请在函数编辑器中处理`)
    }
    const cells = [asset.code, asset.name, params, textOr(content.returns, ''), body, types]
    lines.push(cells.map((cell) => escapeCell(cell, '\t')).join('\t'))
  }
  return `${lines.join('\n')}\n`
}

/**
 * 单元格转义（Kotlin `escapeCell`）：含分隔符或双引号时用双引号包裹，内部双引号写两遍。
 *
 * 只判 `delimiter` 与 `"`，**不判换行** —— 换行由调用方在拼 `cells` 之后统一拒绝。
 * 这一条照抄：Kotlin 那边 `escapeCell` 也不处理换行，靠导出的 `any { contains('\n') }` 拦。
 */
export function escapeCell(value: string, delimiter: string): string {
  return value.includes(delimiter) || value.includes('"')
    ? `"${value.split('"').join('""')}"`
    : value
}

/**
 * 数值写法（Kotlin `tableNumber`）：整数不带小数点。
 *
 * `Math.abs(value) < 1e15` 那一条是为了「大到 `toLong()` 会丢精度的值改用浮点原样输出」。
 * 非有限值（`NaN` / `±Infinity`）在 Kotlin 那边 `value == floor(value)` 为假、
 * `abs(value) < 1e15` 也为假，落到 `toString()`；这里同样落到 `String(value)`。
 */
export function tableNumber(value: number): string {
  return Number.isInteger(value) && Math.abs(value) < 1e15
    ? String(Math.trunc(value))
    : String(value)
}

/**
 * 归档配置（Kotlin `archiveConfig`，`ScadaVariableHistory.kt:73`）。
 *
 * 四个字段的默认值不是「零」而是「未配置」：
 *
 * | 字段 | 缺键时 | 越界时 |
 * | --- | --- | --- |
 * | `enabled` | `true`（归档默认开） | 非布尔也给 `true` |
 * | `deadband` | `0`（无死区） | 非有限或 ≤0 给 `0` |
 * | `intervalSeconds` | `0`（不限制） | 不在 1…86400 给 `0` |
 * | `retentionDays` | `0`（永久） | 不在 1…3650 给 `0` |
 *
 * 越界给 `0` 而不是「夹到边界」：夹边界会把一个明显写错的配置静默变成一个
 * 合法的配置，导出再导入之后用户再也看不到自己原来写的是什么。
 */
export function archiveConfig(content: Record<string, unknown>): {
  readonly enabled: boolean
  readonly deadband: number
  readonly intervalMillis: number
  readonly retentionDays: number
} {
  const history = content.history
  if (!isRecord(history)) {
    return { enabled: true, deadband: 0, intervalMillis: 0, retentionDays: 0 }
  }
  const enabled = typeof history.enabled === 'boolean' ? history.enabled : true
  const rawDeadband = numberOr(history.deadband, 0)
  const seconds = intOr(history.intervalSeconds, 0)
  const days = intOr(history.retentionDays, 0)
  return {
    enabled,
    deadband: Number.isFinite(rawDeadband) && rawDeadband > 0 ? rawDeadband : 0,
    intervalMillis: seconds >= 1 && seconds <= ARCHIVE_MAX_INTERVAL_SECONDS ? seconds * 1000 : 0,
    retentionDays: days >= 1 && days <= ARCHIVE_MAX_RETENTION_DAYS ? days : 0,
  }
}

/**
 * 位号工程属性（Kotlin `engineering`，`ScadaEngineering.kt:109`）。
 *
 * 两个 `takeIf { it != 默认值 }` 是关键：**写 `scale: 1` 与不写等价**。
 * 不这么归一，一个「界面上没填换算、但 JSON 里被写了 1/0」的位号导出后会带上
 * `1` 与 `0`，再导入就成了「显式配置过的换算」，于是「改换算」这类比较
 * （`effectiveContent()`）会把同一份配置判成两份。
 *
 * 空串的 `description` / `unit` 也当未配置（`takeIf { it.isNotBlank() }`）：
 * 空串与缺键在界面上都是「没填」。
 */
export function engineering(content: Record<string, unknown>): {
  readonly description: string | null
  readonly unit: string | null
  readonly decimals: number | null
  readonly rangeMin: number | null
  readonly rangeMax: number | null
  readonly scale: number | null
  readonly offset: number | null
} {
  const block = content.engineering
  if (!isRecord(block)) {
    return { description: null, unit: null, decimals: null, rangeMin: null, rangeMax: null, scale: null, offset: null }
  }
  const description = nonBlankText(block.description)
  const unit = nonBlankText(block.unit)
  const decimals = intOrNull(block.decimals)
  const rangeMin = numberOrNull(block.rangeMin)
  const rangeMax = numberOrNull(block.rangeMax)
  const scale = numberOrNull(block.scale)
  const offset = numberOrNull(block.offset)
  return {
    description,
    unit,
    decimals,
    rangeMin,
    rangeMax,
    // 默认换算与未配置等价（Kotlin 的 `takeIf { it != DEFAULT }`）。
    scale: scale !== null && scale !== SCALING_DEFAULT_SCALE ? scale : null,
    offset: offset !== null && offset !== SCALING_DEFAULT_OFFSET ? offset : null,
  }
}

/**
 * 告警配置（Kotlin `alarmConfig`，`ScadaVariableAlarm.kt:79`）。
 *
 * `level` 只认 `WARN` / `ALARM` / `CRITICAL` —— 别的字符串当未配置而不是原样带出：
 * 一个拼错的等级如果被导出再导入，会变成一条永远不触发的告警规则。
 *
 * `deadband` 夹到 ≥0（`coerceAtLeast(0.0)`）：负死区在判定里与 0 等价，
 * 所以这里也归成 0，而不是让它出现在导出的文本里。
 */
export function alarmConfig(content: Record<string, unknown>): {
  readonly level: string | null
  readonly hihi: number | null
  readonly hi: number | null
  readonly lo: number | null
  readonly lolo: number | null
  readonly deadband: number
} {
  const block = content.alarm
  if (!isRecord(block)) {
    return { level: null, hihi: null, hi: null, lo: null, lolo: null, deadband: 0 }
  }
  const level = textOr(block.level, '')
  return {
    level: ALARM_LEVELS.has(level) ? level : null,
    hihi: numberOrNull(block.hihi),
    hi: numberOrNull(block.hi),
    lo: numberOrNull(block.lo),
    lolo: numberOrNull(block.lolo),
    deadband: Math.max(numberOr(block.deadband, 0), 0),
  }
}

/**
 * 点表导出里的业务错误。
 *
 * 与 `asset-validation.ts` 的 `platformError('validation', …)` 同一形状（`kind` +
 * `status: 400`），但这里不 import 它：`asset-validation.ts` 有 2600 行，而点表
 * 只用到 `isRecord()` 一个助手 —— 为了一个断言把整份校验模块拉进这条依赖链，
 * 会让「点表」与「资产协议」看起来是同一件事。协议适配层按 `isPlatformError()`
 * 判形状，不看具体类。
 */
function tableError(message: string): Error {
  const error = new Error(message) as Error & { kind: string; status: number }
  error.kind = 'validation'
  error.status = 400
  return error
}

/** `assets.sortedBy { it.code }`：同一份 key 的比较，不做本地化。 */
function compareCode(left: ScadaAssetView, right: ScadaAssetView): number {
  return left.code < right.code ? -1 : left.code > right.code ? 1 : 0
}

/** `(value as? String) ?: fallback`。 */
function textOr(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

/** `(block[key] as? String)?.takeIf { it.isNotBlank() }`。 */
function nonBlankText(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null
}

/** `(value as? Number)?.toDouble() ?: fallback`。 */
function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' ? value : fallback
}

/** `(value as? Number)?.toDouble()`。 */
function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' ? value : null
}

/** `(value as? Number)?.toInt() ?: null`（Kotlin 的 `toInt()` 是截断）。 */
function intOrNull(value: unknown): number | null {
  return typeof value === 'number' ? Math.trunc(value) : null
}

/** `(value as? Number)?.toLong() ?: fallback`（同样截断）。 */
function intOr(value: unknown, fallback: number): number {
  return typeof value === 'number' ? Math.trunc(value) : fallback
}

/** `Any?.toString()`：非字符串的标量也按 JS 的字面量形态输出。 */
function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : String(value)
}
