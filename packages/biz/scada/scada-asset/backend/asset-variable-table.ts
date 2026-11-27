/**
 * 变量点表的**读入**半边：解析（逐格 → content）与计划（新增 / 修改 / 未变化 / 删除）。
 *
 * 冻结语义来自 `ScadaVariableTable.kt`（450 行，`cd studio && git show f90601df:<path>`）：
 *
 * | Kotlin | 行 | 这里 |
 * | --- | --- | --- |
 * | `parseVariableTable()` / `variableRow()` | 150 | {@link parseVariableTable} |
 * | `engineeringRow()` / `alarmRow()` / `internalValue()` | 130 | 私有 `variableEngineering` / `variableAlarm` / `internalValue` |
 * | `planVariableTable()` | 55 | {@link planVariableTable} |
 * | `missingRows()` | 40 | 私有 `missingRows` |
 * | `sameVariable()` / `effectiveContent()` | 12 | 私有 `sameVariable` / `effectiveContent` |
 *
 * 写出的那一半（`exportVariableTable()`）在 `asset-table.ts`；两边共用列序与
 * `escapeCell` / `tableNumber`，**共用表头常量**是「导出即可再导入」的唯一保证。
 *
 * ## 三次解析，一次比一次窄
 *
 * Kotlin 的 `saveTable()` 对同一份文本解析三遍，各有各的用途，缺一不可：
 *
 * | 次 | 位置 | 用途 |
 * | --- | --- | --- |
 * | 1 | `planTable()` 里 | 逐行校验 + 与库里的现状比对，产出 `CREATE/UPDATE/UNCHANGED/DELETE` |
 * | 2 | `parseTable()` 里 | 提交时**再解析一次**拿 content（计划里的行只有身份，没有内容） |
 * | 3 | 引用完整性守卫 | 用新内容拼候选集合 |
 *
 * 这里不合并成一次：计划是**只读**端点（`POST /variable-table`）也要跑的那一遍，
 * 而它的返回里一个 `content` 字节都不出现（前端只要 `action` 与 `issues`）。
 * 把 content 塞进计划会让「校验一份 1000 行的点表」变成回传几 MB 的响应。
 *
 * ## 为什么「未变化」这一档这么重要
 *
 * `UNCHANGED` 的行**不落库、不记历史、不推进聚合修订**。少了这一档，用户
 * 「导出 → 什么都没改 → 再导入」就会给 1000 个位号各加一版历史，并把
 * `iot_scada_state.revision` 推高 1 —— 于是所有正在编辑的画布都收到
 * 「资产已被其他成员修改，请保留草稿并重新加载」。这个假冲突比丢数据更难查。
 */
import type { ScadaAssetView } from '../shared/index.ts'
import { references } from './asset-references.ts'
import {
  alarmConfig,
  archiveConfig,
  eachTableRow,
  emptyTableIssues,
  engineering,
  sameAsset,
  tableError,
  type ScadaTableIssue,
  type ScadaTableIssues,
  type ScadaTablePlan,
  type ScadaTableRow,
  type ScadaTableRowPlan,
} from './asset-table.ts'
import { validateHeader } from './asset-validation.ts'
import { validateVariableContent } from './asset-variable.ts'

/** 变量点表的列数（`VARIABLE_TABLE_COLUMNS`）；超过两倍即判「列数超出」（防粘连的整段粘贴）。 */
const VARIABLE_TABLE_COLUMNS = 26

/** 类型列的别名（`VARIABLE_TABLE_TYPE_ALIASES`）：中英文都认，空串按 `number`。 */
const TYPE_ALIASES: ReadonlyMap<string, string> = new Map([
  ['', 'number'], ['number', 'number'], ['数值', 'number'], ['数字', 'number'],
  ['string', 'string'], ['文本', 'string'], ['字符串', 'string'],
  ['boolean', 'boolean'], ['布尔', 'boolean'], ['开关', 'boolean'],
])

/** 来源列的别名（`VARIABLE_TABLE_SOURCE_ALIASES`）：空串按内部变量。 */
const SOURCE_ALIASES: ReadonlyMap<string, string> = new Map([
  ['', 'INTERNAL'], ['internal', 'INTERNAL'], ['内部', 'INTERNAL'], ['内部变量', 'INTERNAL'],
  ['device', 'DEVICE'], ['设备', 'DEVICE'], ['设备变量', 'DEVICE'], ['点位', 'DEVICE'],
  ['api', 'API'], ['接口', 'API'], ['接口变量', 'API'], ['接口取值', 'API'],
  ['expression', 'EXPRESSION'], ['expr', 'EXPRESSION'], ['计算', 'EXPRESSION'], ['计算变量', 'EXPRESSION'],
])

/** 归档开关列的别名（`VARIABLE_TABLE_ARCHIVE_ALIASES`）；空串与缺列都按「归档」。 */
const ARCHIVE_ALIASES: ReadonlyMap<string, boolean> = new Map([
  ['', true], ['true', true], ['1', true], ['是', true], ['开启', true], ['归档', true],
  ['false', false], ['0', false], ['否', false], ['关闭', false], ['不归档', false],
])

/** 换算默认值：写 1/0 与留空等价（`SCADA_SCALING_DEFAULT_*`）。 */
const SCALING_DEFAULT_SCALE = 1
const SCALING_DEFAULT_OFFSET = 0

/** 告警等级（`SCADA_ALARM_LEVELS`）。 */
const ALARM_LEVELS = new Set(['WARN', 'ALARM', 'CRITICAL'])

/** 一个租户最多保存的变量与函数条数（`planVariableTable()` 里的 1000）。 */
const VARIABLE_CAPACITY = 1000

/**
 * 解析变量点表（Kotlin `parseVariableTable()`）。
 *
 * `allowEmpty` 只在「删除缺失项」时打开：空点表意味着「把当前所有位号交给删除
 * 计划判断」，而**不是**「用户什么都没填」。关着的时候，一份只有注释与表头的
 * 文本会直接 400 `点表没有可识别的变量行` —— 那句话是「你粘错了东西」的信号，
 * 不是「保存成功」。
 */
export function parseVariableTable(text: string, allowEmpty = false): ScadaTableIssues {
  const issues = emptyTableIssues()
  eachTableRow(text, issues, (line, cells) => {
    variableRow(line, cells, issues)
  })
  if (issues.rows.length === 0 && issues.list.length === 0 && !allowEmpty) {
    throw tableError('点表没有可识别的变量行')
  }
  return issues
}

/**
 * 生成变量点表计划（Kotlin `planVariableTable()`）。
 *
 * 只读：不写资产、不推进修订。提交时用**同一份规则**在同一事务内重新计算，
 * 所以「预览通过、提交失败」不会出现 —— 除非两次之间别人改了库（那时是乐观锁
 * 或重名的正常冲突）。
 *
 * 四个判据的**次序**照抄，因为它们决定用户看到哪一句：
 *
 * | 次序 | 判据 | 文案 |
 * | --- | --- | --- |
 * | 1 | 同一份点表里标识重复 | `标识在点表中重复` |
 * | 2 | 与当前租户的函数/大屏重名 | `标识与当前租户的函数或大屏重名` |
 * | 3 | 设备不属于当前租户或未装配 | `设备不属于当前租户或尚未装配` |
 * | 4 | 与库里的现状比 | 决定 `CREATE` / `UNCHANGED` / `UPDATE` |
 *
 * 1 在 2 之前：一份点表里自己重复了，先说「重复」比说「和函数重名」更有用。
 * 画面不在第 2 条里（画面与变量各用一套命名空间，与单项保存一致）。
 */
export function planVariableTable(
  text: string,
  existing: readonly ScadaAssetView[],
  deviceIds: ReadonlySet<string>,
  revision: string,
  deleteMissing = false,
): ScadaTablePlan {
  const parsed = parseVariableTable(text, deleteMissing)
  const issues: ScadaTableIssue[] = [...parsed.list]
  const variables = new Map<string, ScadaAssetView>()
  for (const asset of existing) {
    if (asset.kind === 'VARIABLE') {
      variables.set(asset.code, asset)
    }
  }
  // 画面标识与变量各用一套命名空间（与单项保存一致），函数和大屏则与变量共用标识。
  const others = new Set(
    existing.filter((asset) => asset.kind !== 'VARIABLE' && asset.kind !== 'SCREEN').map((asset) => asset.code),
  )
  const seen = new Set<string>()
  const rows: ScadaTableRowPlan[] = []
  let creates = 0
  let updates = 0
  let unchanged = 0
  let invalid = 0
  for (const item of parsed.rows) {
    let action = 'INVALID'
    const duplicated = seen.has(item.code)
    seen.add(item.code)
    const deviceId = textOf(item.content.deviceId)
    const missingDevice = deviceId !== null && !deviceIds.has(deviceId)
    if (duplicated) {
      issues.push({ line: item.line, code: item.code, message: '标识在点表中重复' })
    } else if (others.has(item.code)) {
      issues.push({ line: item.line, code: item.code, message: '标识与当前租户的函数或大屏重名' })
    } else if (missingDevice) {
      issues.push({ line: item.line, code: item.code, message: '设备不属于当前租户或尚未装配' })
    } else {
      const current = variables.get(item.code)
      if (current === undefined) {
        creates += 1
        action = 'CREATE'
      } else if (sameVariable(current, item)) {
        unchanged += 1
        action = 'UNCHANGED'
      } else {
        updates += 1
        action = 'UPDATE'
      }
    }
    if (action === 'INVALID') {
      invalid += 1
    }
    rows.push({ line: item.line, code: item.code, name: item.name, action })
  }
  // 容量按「变量 + 函数」合计判：两张点表共用 1000 条名额，只数变量会让
  // 「999 个函数 + 2 个变量」的两张表各自通过。
  const capacity = existing.filter((asset) => asset.kind === 'VARIABLE' || asset.kind === 'FUNCTION').length + creates
  if (capacity > VARIABLE_CAPACITY) {
    issues.push({ line: 0, code: null, message: `一个租户最多保存 ${VARIABLE_CAPACITY} 个变量与函数` })
  }
  const deleted = missingRows(parsed, existing, rows, issues, deleteMissing)
  return {
    revision,
    rows,
    issues,
    creates,
    updates,
    unchanged,
    deleted,
    invalid,
    canSave: issues.length === 0 && rows.length > 0,
  }
}

/**
 * 点表的删除语义（Kotlin `missingRows()`）：只有显式勾选删除时，才把点表中缺失的
 * 现有位号列为 `DELETE`。
 *
 * 三条边界：
 *
 * 1. **仍被引用的不删**：画面、函数、大屏、脚本按 id/code 指着它的，进 `issues`
 *    并给出可读原因（`位号仍被引用，未列入删除：<名字们>`），绝不静默级联删除。
 * 2. **保留行按本次的新内容参与判断**：同一次导入里改过的表达式同样能阻止删除
 *    （`survivors` 用本次点表里的内容构造 draft，而不是库里的旧内容）。
 * 3. **顺序按 code 排**：删除计划是给人看的，乱序会让「哪几个被拦下了」难以对读。
 */
function missingRows(
  parsed: ScadaTableIssues,
  existing: readonly ScadaAssetView[],
  rows: ScadaTableRowPlan[],
  issues: ScadaTableIssue[],
  deleteMissing: boolean,
): number {
  if (!deleteMissing) {
    return 0
  }
  const kept = new Set(parsed.rows.map((row) => row.code))
  const missing = existing.filter((asset) => asset.kind === 'VARIABLE' && !kept.has(asset.code))
  if (missing.length === 0) {
    return 0
  }
  const survivors = parsed.rows.map((row) => draftAsset('draft:', row.code, row.name, 'VARIABLE', row.content))
  const others = existing.filter((asset) => asset.kind !== 'VARIABLE')
  let deleted = 0
  for (const asset of [...missing].sort((left, right) => compareCode(left.code, right.code))) {
    const users = [...others, ...survivors].filter((user) => references(user, asset))
    if (users.length > 0) {
      issues.push({
        line: 0,
        code: asset.code,
        message: `位号仍被引用，未列入删除：${users.map((user) => user.name).join('、').slice(0, 120)}`,
      })
      continue
    }
    rows.push({ line: 0, code: asset.code, name: asset.name, action: 'DELETE' })
    deleted += 1
  }
  return deleted
}

/**
 * 变量行与已保存变量的比较（Kotlin `sameVariable()`）：归档配置只比**生效值**。
 *
 * 三处「写默认值等于没写」的抹平都在 {@link effectiveContent} 里：
 * 归档开且无闸门、空工程属性块、未配置的告警块。少抹一处，用户每次导入
 * 都会看到一批「变了但看不出哪里变了」的 `UPDATE`。
 */
function sameVariable(current: ScadaAssetView, row: ScadaTableRow): boolean {
  return sameAsset(row.name, current, row, effectiveContent)
}

/**
 * 抹平三处默认块（Kotlin `effectiveContent()`）。
 *
 * | 情形 | 处理 |
 * | --- | --- |
 * | `history.enabled` 为真且没有死区/周期/保留 | 剔掉整个 `history` 块 |
 * | `engineering` 全字段为空/默认 | 剔掉整个 `engineering` 块 |
 * | `alarm` 四个限值与等级都没配 | 剔掉整个 `alarm` 块 |
 */
function effectiveContent(content: Record<string, unknown>): Record<string, unknown> {
  const archive = archiveConfig(content)
  const withoutHistory = archive.enabled && !archive.gated ? without(content, 'history') : content
  // 未配置工程属性或告警限的位号与省略等价，避免写入空块造成虚假修订。
  const withoutEngineering = engineering(withoutHistory).empty ? without(withoutHistory, 'engineering') : withoutHistory
  return alarmConfig(withoutEngineering).configured ? withoutEngineering : without(withoutEngineering, 'alarm')
}

/** `map - "key"`：不改原对象（`content` 是解析器交出来、还要落库的那一份）。 */
function without(content: Record<string, unknown>, key: string): Record<string, unknown> {
  const next = { ...content }
  delete next[key]
  return next
}

/**
 * 一行变量的解析（Kotlin `variableRow()`）。
 *
 * 逐格读、逐条判、**第一条不过就 return**：一份 5000 行的点表如果每行都报五个
 * 问题，响应会变成一份读不完的清单。Kotlin 的取舍是「一行一条」，这里照抄。
 *
 * 列下标是协议的一部分（与 `VARIABLE_TABLE_HEADER` 一一对应）：0 标识、1 名称、
 * 2 类型、3 来源、4 值/表达式、5 设备、6 点位、7 有效秒数、8 归档、9 死区、
 * 10 归档周期、11 保留天数、12 单位、13 小数位、14 量程下限、15 量程上限、
 * 16 说明、17 低低限、18 低限、19 高限、20 高高限、21 告警等级、22 换算系数、
 * 23 换算偏移、24 接口、25 取值路径。
 */
function variableRow(line: number, cells: readonly string[], issues: ScadaTableIssues): void {
  if (cells.length > VARIABLE_TABLE_COLUMNS * 2) {
    issues.list.push({ line, code: null, message: `列数超出点表格式，最多 ${VARIABLE_TABLE_COLUMNS} 列` })
    return
  }
  const code = cellAt(cells, 0)
  const name = cellAt(cells, 1)
  if (code.length === 0) {
    issues.list.push({ line, code: null, message: '缺少变量标识' })
    return
  }
  if (name.length === 0) {
    issues.list.push({ line, code, message: '缺少变量名称' })
    return
  }
  const expectedType = cellAt(cells, 2)
  const type = TYPE_ALIASES.get(expectedType.toLowerCase())
  if (type === undefined) {
    issues.list.push({ line, code, message: '类型应为 number、string 或 boolean' })
    return
  }
  const expectedSource = cellAt(cells, 3)
  const source = SOURCE_ALIASES.get(expectedSource.toLowerCase())
  if (source === undefined) {
    issues.list.push({ line, code, message: '来源应为内部、设备、计算或接口' })
    return
  }
  const value = cellAt(cells, 4)
  const content: Record<string, unknown> = { type, source }
  if (source === 'INTERNAL') {
    const parsed = internalValue(type, value)
    if (parsed === null) {
      issues.list.push({ line, code, message: '内部变量的值需与声明类型一致' })
      return
    }
    content.value = parsed
  } else if (source === 'DEVICE') {
    const deviceId = cellAt(cells, 5)
    const key = cellAt(cells, 6)
    if (deviceId.length === 0 || key.length === 0) {
      issues.list.push({ line, code, message: '设备变量需同时填写设备标识与点位标识' })
      return
    }
    const maxAgeMillis = maxAgeMillisOf(cellAt(cells, 7))
    if (maxAgeMillis === null) {
      issues.list.push({ line, code, message: '有效秒数应为 1 至 3600 的整数' })
      return
    }
    content.deviceId = deviceId
    content.key = key
    content.maxAgeMillis = maxAgeMillis
  } else if (source === 'API') {
    const api = cellAt(cells, 24)
    const path = cellAt(cells, 25)
    if (api.length === 0 || path.length === 0) {
      issues.list.push({ line, code, message: '接口变量需同时填写接口标识与取值路径' })
      return
    }
    const maxAgeMillis = maxAgeMillisOf(cellAt(cells, 7))
    if (maxAgeMillis === null) {
      issues.list.push({ line, code, message: '有效秒数应为 1 至 3600 的整数' })
      return
    }
    content.api = api
    content.path = path
    content.maxAgeMillis = maxAgeMillis
  } else {
    if (value.length === 0) {
      issues.list.push({ line, code, message: '计算变量需填写表达式' })
      return
    }
    content.expression = value
  }
  const archiveCell = cells[8]?.trim()
  // 旧格式没有归档四列：缺列与留空都按「归档」处理，保持向后兼容。
  const archived = archiveCell === undefined || archiveCell.length === 0
    ? true
    : ARCHIVE_ALIASES.get(archiveCell.toLowerCase())
  if (archived === undefined) {
    issues.list.push({ line, code, message: '归档开关应为 是 或 否' })
    return
  }
  const deadbandCell = cellAt(cells, 9)
  const deadband = deadbandCell.length === 0 ? null : toDoubleOrNull(deadbandCell)
  if (deadbandCell.length > 0 && deadband === null) {
    issues.list.push({ line, code, message: '归档死区应为数值' })
    return
  }
  const intervalCell = cellAt(cells, 10)
  const interval = intervalCell.length === 0 ? null : toDoubleOrNull(intervalCell)
  if (intervalCell.length > 0 && interval === null) {
    issues.list.push({ line, code, message: '归档周期应为整数秒' })
    return
  }
  const retentionCell = cellAt(cells, 11)
  const retention = retentionCell.length === 0 ? null : toDoubleOrNull(retentionCell)
  if (retentionCell.length > 0 && retention === null) {
    issues.list.push({ line, code, message: '保留天数应为整数' })
    return
  }
  // 只在非默认配置时写入 `history` 块；填了的列交给同一份校验判定范围与变量类型。
  if (!archived || deadband !== null || interval !== null || retention !== null) {
    content.history = {
      enabled: archived,
      ...(deadband === null ? {} : { deadband }),
      // 整数保持整数形态，避免与后台保存的数值产生无意义的类型差异。
      ...(interval === null ? {} : { intervalSeconds: integral(interval) }),
      ...(retention === null ? {} : { retentionDays: integral(retention) }),
    }
  }
  if (!variableEngineering(line, cells, code, content, issues)) {
    return
  }
  if (!variableAlarm(line, cells, code, content, issues)) {
    return
  }
  try {
    validateHeader(code, name, 'VARIABLE')
    validateVariableContent(content)
  } catch (error) {
    issues.list.push({ line, code, message: messageOf(error, '变量定义不合法') })
    return
  }
  issues.rows.push({ line, code, name, content })
}

/**
 * 告警限列（低低限、低限、高限、高高限、告警等级）；全部留空表示不配置告警。
 *
 * 返回 `false` 表示该行已被判定为无效并记录了问题。
 */
function variableAlarm(
  line: number,
  cells: readonly string[],
  code: string,
  content: Record<string, unknown>,
  issues: ScadaTableIssues,
): boolean {
  const loloCell = cellAt(cells, 17)
  const loCell = cellAt(cells, 18)
  const hiCell = cellAt(cells, 19)
  const hihiCell = cellAt(cells, 20)
  const levelCell = cellAt(cells, 21)
  const read = (cell: string, label: string): number | null => {
    if (cell.length === 0) {
      return null
    }
    const value = toDoubleOrNull(cell)
    if (value === null) {
      issues.list.push({ line, code, message: `${label} 应为数值` })
    }
    return value
  }
  const lolo = read(loloCell, '低低限')
  if (loloCell.length > 0 && lolo === null) {
    return false
  }
  const lo = read(loCell, '低限')
  if (loCell.length > 0 && lo === null) {
    return false
  }
  const hi = read(hiCell, '高限')
  if (hiCell.length > 0 && hi === null) {
    return false
  }
  const hihi = read(hihiCell, '高高限')
  if (hihiCell.length > 0 && hihi === null) {
    return false
  }
  const level = levelCell.length === 0 ? null : levelCell.toUpperCase()
  if (level !== null && !ALARM_LEVELS.has(level)) {
    issues.list.push({ line, code, message: '告警等级应为 WARN、ALARM 或 CRITICAL' })
    return false
  }
  if (lolo !== null || lo !== null || hi !== null || hihi !== null || level !== null) {
    content.alarm = {
      ...(level === null ? {} : { level }),
      // 限值保持整数形态，避免文本写 0 存成 0.0 造成无意义的往返差异。
      ...(lolo === null ? {} : { lolo: integral(lolo) }),
      ...(lo === null ? {} : { lo: integral(lo) }),
      ...(hi === null ? {} : { hi: integral(hi) }),
      ...(hihi === null ? {} : { hihi: integral(hihi) }),
    }
  }
  return true
}

/**
 * 位号工程属性列（单位、小数位、量程上下限、说明；换算系数与偏移）。
 * 空列不写入，保持未配置状态。返回 `false` 表示该行已被判定为无效。
 */
function variableEngineering(
  line: number,
  cells: readonly string[],
  code: string,
  content: Record<string, unknown>,
  issues: ScadaTableIssues,
): boolean {
  const unitCell = cellAt(cells, 12)
  const decimalsCell = cellAt(cells, 13)
  const minCell = cellAt(cells, 14)
  const maxCell = cellAt(cells, 15)
  const descriptionCell = cellAt(cells, 16)
  const scaleCell = cellAt(cells, 22)
  const offsetCell = cellAt(cells, 23)
  const decimals = decimalsCell.length === 0 ? null : toDoubleOrNull(decimalsCell)
  if (decimalsCell.length > 0 && decimals === null) {
    issues.list.push({ line, code, message: '小数位应为整数' })
    return false
  }
  const rangeMin = minCell.length === 0 ? null : toDoubleOrNull(minCell)
  if (minCell.length > 0 && rangeMin === null) {
    issues.list.push({ line, code, message: '量程下限应为数值' })
    return false
  }
  const rangeMax = maxCell.length === 0 ? null : toDoubleOrNull(maxCell)
  if (maxCell.length > 0 && rangeMax === null) {
    issues.list.push({ line, code, message: '量程上限应为数值' })
    return false
  }
  // 换算列接受数值；写默认值（系数 1、偏移 0）与留空等价，避免点表里写出无意义差异。
  const scale = scaleCell.length === 0 ? null : toDoubleOrNull(scaleCell)
  if (scaleCell.length > 0 && scale === null) {
    issues.list.push({ line, code, message: '换算系数应为数值' })
    return false
  }
  const offset = offsetCell.length === 0 ? null : toDoubleOrNull(offsetCell)
  if (offsetCell.length > 0 && offset === null) {
    issues.list.push({ line, code, message: '换算偏移应为数值' })
    return false
  }
  const configuredScale = scale !== null && scale !== SCALING_DEFAULT_SCALE ? scale : null
  const configuredOffset = offset !== null && offset !== SCALING_DEFAULT_OFFSET ? offset : null
  if (unitCell.length > 0 || decimals !== null || rangeMin !== null || rangeMax !== null
    || descriptionCell.length > 0 || configuredScale !== null || configuredOffset !== null) {
    content.engineering = {
      ...(descriptionCell.length === 0 ? {} : { description: descriptionCell }),
      ...(unitCell.length === 0 ? {} : { unit: unitCell }),
      ...(decimals === null ? {} : { decimals: integral(decimals) }),
      // 量程与换算的整数保持整数形态：文本写 0 就存 0，不产生 0.0 这类无意义差异。
      ...(rangeMin === null ? {} : { rangeMin: integral(rangeMin) }),
      ...(rangeMax === null ? {} : { rangeMax: integral(rangeMax) }),
      ...(configuredScale === null ? {} : { scale: integral(configuredScale) }),
      ...(configuredOffset === null ? {} : { offset: integral(configuredOffset) }),
    }
  }
  return true
}

/**
 * 内部值按声明类型解析（Kotlin `internalValue()`）；整数保持整数形态。
 *
 * `null` 表示「与声明类型不一致」—— 注意**空串对 `string` 是合法的**（一个初值为
 * 空串的文本位号），而空串对 `number`/`boolean` 都不是。
 */
function internalValue(type: string, value: string): unknown {
  if (type === 'boolean') {
    const text = value.toLowerCase()
    if (text === 'true' || text === '1' || text === '是' || text === '开') {
      return true
    }
    if (text === 'false' || text === '0' || text === '否' || text === '关') {
      return false
    }
    return null
  }
  if (type === 'string') {
    return value.length > 16384 ? null : value
  }
  const number = toDoubleOrNull(value)
  if (number === null || !Number.isFinite(number)) {
    return null
  }
  return integral(number)
}

/** 有效秒数 → 毫秒（缺列/空串回 30 秒）；非法或越界回 `null`。 */
function maxAgeMillisOf(cell: string): number | null {
  if (cell.length === 0) {
    return 30_000
  }
  const seconds = toLongOrNull(cell)
  if (seconds === null) {
    return null
  }
  const millis = seconds * 1000
  return millis >= 1000 && millis <= 3_600_000 ? millis : null
}

/**
 * `String.toDoubleOrNull()` 的等价物。
 *
 * 用 `Number()` 而不是 `Number.parseFloat()`：`parseFloat('12abc')` 给 `12`，
 * 而 Kotlin 的 `toDoubleOrNull('12abc')` 给 `null` —— 放过它等于把「12abc」
 * 静默存成 12。
 *
 * 三处对齐 Java `Double.parseDouble` 的细节（否则会造出「JVM 通过、TS 400」）：
 *
 * 1. `1d` / `1f` 后缀：Java 接受，这里先剥掉；
 * 2. `0x10` 这类十六进制：Java 的 `parseDouble` **不**接受（`Number()` 接受），
 *    所以显式拒绝；
 * 3. `NaN` / `Infinity`：两边都接受，交给调用方用 `Number.isFinite()` 决定
 *    （`internalValue()` 拒绝非有限，`variableEngineering` 的量程会由后续校验拒绝）。
 */
function toDoubleOrNull(text: string): number | null {
  const trimmed = text.trim()
  if (trimmed.length === 0) {
    return null
  }
  const body = /[dDfF]$/.test(trimmed) ? trimmed.slice(0, -1) : trimmed
  if (/^[-+]?0[xXbBoO]/.test(body)) {
    return null
  }
  const value = Number(body)
  return Number.isNaN(value) ? null : value
}

/** `String.toLongOrNull()`：只认可选的符号位与十进制数字（没有小数点、没有指数）。 */
function toLongOrNull(text: string): number | null {
  const trimmed = text.trim()
  if (!/^[+-]?\d+$/.test(trimmed)) {
    return null
  }
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}

/** Kotlin `if (it == Math.floor(it)) it.toLong() else it`：整数形态落成整数。 */
function integral(value: number): number {
  return value === Math.floor(value) ? Math.trunc(value) : value
}

/** 第 `index` 格（不存在的列按空串 —— 与 Kotlin `getOrNull()?.trim().orEmpty()` 一致）。 */
function cellAt(cells: readonly string[], index: number): string {
  return cells[index]?.trim() ?? ''
}

/** `content[key]?.toString()`：`null`/缺键回 `null`，其余按字面量。 */
function textOf(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null
  }
  return typeof value === 'string' ? value : String(value)
}

/** 一份「草稿资产」：引用判定只读 `id/code/name/kind/content`。 */
function draftAsset(
  prefix: string,
  code: string,
  name: string,
  kind: string,
  content: Record<string, unknown>,
): ScadaAssetView {
  return { id: `${prefix}${code}`, code, name, kind, revision: '0', content }
}

/** 与 `asset-table.ts` 的 `compareCode` 同一份比较（不本地化、按 UTF-16 码元）。 */
function compareCode(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

/** 异常消息（Kotlin `failure.message ?: "<兜底>"`）。 */
function messageOf(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message
  }
  return fallback
}
