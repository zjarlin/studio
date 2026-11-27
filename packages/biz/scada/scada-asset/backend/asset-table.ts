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
import type {
  ScadaAssetView,
  ScadaTableIssue,
  ScadaTablePlan,
  ScadaTableRowPlan,
} from '../shared/index.ts'

// 计划与问题三个类型定义在 `shared`（它们是 `POST /variable-table` 的响应体），
// 这里只**转出**：同包的点表模块从任一路径拿到的是同一个类型。
export type { ScadaTableIssue, ScadaTablePlan, ScadaTableRowPlan }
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
  /**
   * 是否配了死区或归档周期（Kotlin `ScadaArchiveConfig.gated`）。
   *
   * **不含** `retentionDays`：保留天数是清理策略，不是「这一轮采到的值要不要入库」
   * 的闸门。`effectiveContent()` 靠它决定「显式写出的默认归档块能不能抹掉」，
   * 把这个字段算进去会让 `{enabled: true, retentionDays: 30}` 与「没写」判成不同，
   * 于是每次导入都凭空多一版历史。
   */
  readonly gated: boolean
} {
  const history = content.history
  if (!isRecord(history)) {
    return { enabled: true, deadband: 0, intervalMillis: 0, retentionDays: 0, gated: false }
  }
  const enabled = typeof history.enabled === 'boolean' ? history.enabled : true
  const rawDeadband = numberOr(history.deadband, 0)
  const seconds = intOr(history.intervalSeconds, 0)
  const days = intOr(history.retentionDays, 0)
  const deadband = Number.isFinite(rawDeadband) && rawDeadband > 0 ? rawDeadband : 0
  const intervalMillis = seconds >= 1 && seconds <= ARCHIVE_MAX_INTERVAL_SECONDS ? seconds * 1000 : 0
  return {
    enabled,
    deadband,
    intervalMillis,
    retentionDays: days >= 1 && days <= ARCHIVE_MAX_RETENTION_DAYS ? days : 0,
    gated: deadband > 0 || intervalMillis > 0,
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
  /**
   * 七个字段是否全都没配（Kotlin `ScadaEngineering.empty`）。
   *
   * `effectiveContent()` 用它决定「空的工程属性块能不能抹掉」：缺块与 `{unit: ''}`
   * 在位号语义上是同一件事，而在 JSON 里是两份不同的字节。
   */
  readonly empty: boolean
} {
  const block = content.engineering
  if (!isRecord(block)) {
    return {
      description: null, unit: null, decimals: null, rangeMin: null, rangeMax: null, scale: null, offset: null,
      empty: true,
    }
  }
  const description = nonBlankText(block.description)
  const unit = nonBlankText(block.unit)
  const decimals = intOrNull(block.decimals)
  const rangeMin = numberOrNull(block.rangeMin)
  const rangeMax = numberOrNull(block.rangeMax)
  const scale = numberOrNull(block.scale)
  const offset = numberOrNull(block.offset)
  // 默认换算与未配置等价（Kotlin 的 `takeIf { it != DEFAULT }`）。
  const configuredScale = scale !== null && scale !== SCALING_DEFAULT_SCALE ? scale : null
  const configuredOffset = offset !== null && offset !== SCALING_DEFAULT_OFFSET ? offset : null
  return {
    description,
    unit,
    decimals,
    rangeMin,
    rangeMax,
    scale: configuredScale,
    offset: configuredOffset,
    empty: description === null && unit === null && decimals === null
      && rangeMin === null && rangeMax === null && configuredScale === null && configuredOffset === null,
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
  /**
   * 有没有配过任何一条告警（Kotlin `ScadaAlarmConfig.configured`）。
   *
   * **只看等级与四个限值**，不含 `deadband`：一个只写了死区、没有限值的位号
   * 不会产生任何告警，它那一块与「没配」等价（`effectiveContent()` 靠这一条
   * 抹掉空告警块）。
   */
  readonly configured: boolean
} {
  const block = content.alarm
  if (!isRecord(block)) {
    return { level: null, hihi: null, hi: null, lo: null, lolo: null, deadband: 0, configured: false }
  }
  const level = textOr(block.level, '')
  const configuredLevel = ALARM_LEVELS.has(level) ? level : null
  const hihi = numberOrNull(block.hihi)
  const hi = numberOrNull(block.hi)
  const lo = numberOrNull(block.lo)
  const lolo = numberOrNull(block.lolo)
  return {
    level: configuredLevel,
    hihi,
    hi,
    lo,
    lolo,
    deadband: Math.max(numberOr(block.deadband, 0), 0),
    configured: configuredLevel !== null || hihi !== null || hi !== null || lo !== null || lolo !== null,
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
export function tableError(message: string): Error {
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

// ---------------------------------------------------------------------------
// 点表文本的公共书写规则（Kotlin `ScadaTableSupport.kt`，133 行）
// ---------------------------------------------------------------------------

/**
 * 一份点表文本的上限：256 KiB。
 *
 * 卡的是**原文**而不是「解析后的行数」：5000 行 × 26 列的正常点表在 1 MB 上下，
 * 而 256 KiB 定的是一次粘贴的合理规模。超限直接 400，不进入逐行解析 ——
 * 否则一次 20 MB 的粘贴会先把整份文本切成几十万格再报「列数超出」。
 */
export const TABLE_MAX_BYTES = 256 * 1024

/** 一次最多维护的记录数（`TABLE_MAX_ROWS`）。注释行与空行不计数。 */
export const TABLE_MAX_ROWS = 5000

/**
 * 表头别名（`TABLE_HEADER_ALIASES`）。
 *
 * 首行写表头就跳过：用户从 Excel 复制时总会带上表头，而导出的文本本身就有表头。
 * 只认「第一列是这几个字」—— 认第二列会把一行真数据（名称恰好叫「标识」）吞掉。
 */
export const TABLE_HEADER_ALIASES: ReadonlySet<string> = new Set(['标识', '变量标识', '函数标识', 'code'])

/** 一行解析出来的内容；仍可能在计划阶段因重名、归属或类型被判定为无效。 */
export interface ScadaTableRow {
  /** 1 起的**原文行号**（跳过注释之后仍按原始下标算，报错要能对回编辑器行号）。 */
  readonly line: number
  readonly code: string
  readonly name: string
  readonly content: Record<string, unknown>
}

/** 逐行解析的中间结果：已解析的行 + 已发现的问题（问题不抛，交给计划阶段汇总）。 */
export interface ScadaTableIssues {
  readonly rows: ScadaTableRow[]
  readonly list: ScadaTableIssue[]
}

/** 新建一个空的解析结果。 */
export function emptyTableIssues(): ScadaTableIssues {
  return { rows: [], list: [] }
}

/**
 * 校验整体输入并切行（Kotlin `tableLines()`）。
 *
 * 三条整体判据的**次序**是语义：空表 → 超长 → 超行数。反过来的话，一份 20 MB
 * 的点表会先被切成几十万行再把行数报出来，而用户真正该看到的是「不得超过 256 KiB」。
 *
 * 换行归一（`\r\n` 与裸 `\r` 都变成 `\n`）在切行**之前**：从 Windows 上复制的
 * 文本带 `\r\n`，不归一会让每一格的末尾多一个 `\r`，于是「数字 30」变成
 * `"30\r"`、`toDoubleOrNull()` 给 `null`、整表报「有效秒数应为 1 至 3600 的整数」。
 */
export function tableLines(text: string): readonly string[] {
  if (text.trim().length === 0) {
    throw tableError('点表内容为空')
  }
  // 字节数按 UTF-8：一列中文名 3 字节，按字符数判会让「刚好 256 KiB」的中文点表在库侧超限。
  if (new TextEncoder().encode(text).length > TABLE_MAX_BYTES) {
    throw tableError('点表内容不得超过 256 KiB')
  }
  const lines = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n')
  if (lines.filter((line) => !isComment(line)).length > TABLE_MAX_ROWS) {
    throw tableError('点表一次最多维护 5000 条记录')
  }
  return lines
}

/** 空行、`#` 与 `//` 开头的行都是注释（`isComment()`）。 */
export function isComment(line: string): boolean {
  const trimmed = line.trim()
  return trimmed.length === 0 || trimmed.startsWith('#') || trimmed.startsWith('//')
}

/** 首行表头的判定：第一格 trim + 小写之后落在别名表里（`isTableHeader()`）。 */
export function isTableHeader(cells: readonly string[]): boolean {
  const first = cells[0]
  return first !== undefined && TABLE_HEADER_ALIASES.has(first.trim().toLowerCase())
}

/**
 * 行切分（Kotlin `splitRow()`）。
 *
 * 双引号**只在一格的开头**才有包裹语义（RFC 4180 的基本规则）：单元格内部的引号
 * 是普通字符。这一条不是实现偷懒 —— 粘贴自 Excel 的函数体或文本里常有 `"`，
 * 把它们当引号会静默改写用户内容（`a"b` 变成 `ab`），而用户看不到任何提示。
 *
 * `""` 在包裹段内表示一个字面双引号（`escapeCell()` 的反函数）。
 */
export function splitRow(line: string, delimiter: string): readonly string[] {
  const cells: string[] = []
  let current = ''
  let quoted = false
  let cellStart = true
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index] as string
    if (quoted && char === '"' && line[index + 1] === '"') {
      current += '"'
      index += 1
    } else if (quoted && char === '"') {
      quoted = false
    } else if (quoted) {
      current += char
    } else if (char === '"' && cellStart) {
      quoted = true
      cellStart = false
    } else if (char === delimiter) {
      cells.push(current)
      current = ''
      cellStart = true
    } else {
      current += char
      cellStart = false
    }
  }
  cells.push(current)
  return cells
}

/**
 * 逐行读取点表（Kotlin `eachTableRow()`）：跳过注释与首行表头，把**行号与单元格**
 * 交给各表的字段解析。
 *
 * 分隔符按行决定：这一行含制表符就是 TSV，否则按逗号切。逐行判而不是全局判，
 * 是因为「从网页表格复制一行、从 Excel 复制另一行」拼出来的点表真实存在，
 * 而两种分隔符在单元格里不会同时出现（真同时出现时，含 `\t` 优先 —— 与 Kotlin 同）。
 *
 * 行号是**原文下标**（1 起），不是「第几条数据」：报错要能对回编辑器里那一行。
 */
export function eachTableRow(
  text: string,
  issues: ScadaTableIssues,
  handle: (line: number, cells: readonly string[]) => void,
): void {
  let headerPending = true
  tableLines(text).forEach((raw, index) => {
    if (isComment(raw)) {
      return
    }
    const cells = splitRow(raw, raw.includes('\t') ? '\t' : ',')
    if (headerPending) {
      headerPending = false
      if (isTableHeader(cells)) {
        return
      }
    }
    handle(index + 1, cells)
  })
}

/**
 * 数值跨 JSON 往返可能是 `1`、`1.0` 或 `1.0000000000000002` 的兄弟：整数形态统一按整数比。
 *
 * `Math.abs(double) < 1e15` 那一条与 Kotlin 一致：超过之后 `toLong()` 会溢出，
 * 而这种量级的配置值本来就是错的（校验阶段会按 1e12 上限拦掉）。
 */
export function normalizedNumber(value: unknown): unknown {
  if (typeof value !== 'number') {
    return value
  }
  if (!Number.isFinite(value)) {
    return value
  }
  return value === Math.floor(value) && Math.abs(value) < 1e15 ? Math.trunc(value) : value
}

/**
 * 内容逐项比较：嵌套对象逐键递归，数组逐位递归，数值按整数形态归一
 * （`sameContentValue()`）。
 *
 * 数组那一支不能省：Kotlin 里 `left == right` 对 `List` 是**结构相等**
 * （`AbstractList.equals()` 逐元素比），而 JS 的 `===` 比的是引用。少了这一支，
 * 函数的 `params: ["a"]` 每次读入都是新数组，于是「导出再导入」把每个函数
 * 都判成 `UPDATE`，凭空多一版历史 —— 正是 `UNCHANGED` 这一档要防的事。
 */
export function sameContentValue(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => sameContentValue(item, right[index]))
  }
  if (isRecord(left) && isRecord(right)) {
    const leftKeys = Object.keys(left)
    const rightKeys = Object.keys(right)
    if (leftKeys.length !== rightKeys.length) {
      return false
    }
    return leftKeys.every((key) => Object.hasOwn(right, key) && sameContentValue(left[key], right[key]))
  }
  return normalizedNumber(left) === normalizedNumber(right)
}

/**
 * 资产是否与点表一行语义相同（Kotlin `sameAsset()`）：名称与内容都一致才算未变化。
 *
 * `effective` 用来忽略写入方显式写出的默认块（变量归档的默认值、空工程属性块、
 * 未配置的告警块）—— 少了它，一份「导出再导入」的点表会把每个位号都判成 `UPDATE`，
 * 于是每次导入都凭空多出一版历史与一次聚合修订推进。
 *
 * 键集合相等是**双向**的：只有 `left.keys == right.keys` 才算相同。少了这一条，
 * 「点表里少写了一个字段」会被判成未变化，而少了 `deadband` 与 `deadband: 0`
 * 在位号语义上并不总是等价（死区 0 与「没配」在归档闸门上是同一件事，但那由
 * `effective` 负责抹平，不该由比较函数来猜）。
 */
export function sameAsset(
  name: string,
  current: ScadaAssetView,
  row: ScadaTableRow,
  effective: (content: Record<string, unknown>) => Record<string, unknown> = (content) => content,
): boolean {
  if (current.name !== name) {
    return false
  }
  const left = effective(current.content)
  const right = effective(row.content)
  const leftKeys = Object.keys(left)
  if (leftKeys.length !== Object.keys(right).length) {
    return false
  }
  return leftKeys.every((key) => Object.hasOwn(right, key) && sameContentValue(left[key], right[key]))
}
