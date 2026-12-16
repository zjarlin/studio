/**
 * `<prop>_dictText` —— 契约驱动 CRUD 的**字典翻译**，只服务两个属性。
 *
 * ## 为什么是白名单而不是「按契约 `dictionaryCode` 推」
 *
 * 这是本轮最反直觉的一处，逐条实测（JVM `:48095`，每个模型插一行再读回）：
 *
 * | 模型.属性 | 契约 `dictionaryCode` | 响应里有 `_dictText` |
 * | --- | --- | --- |
 * | `protocol.protocolType` | `iot_protocol_type` | **没有** |
 * | `faultAlarm.{alarmLevel,alarmStatus,processStatus,triggerSource}` | 四个都有 | **没有** |
 * | `thingModel.{accessMode,dataType,type,unit}` | 四个都有 | **没有** |
 * | `iotRule.status` | `common_status` | **没有** |
 * | `mailTemplate.status` | `common_status` | **有** |
 *
 * 差别不在契约里，在**读侧的 Fetcher**：JVM 只对 `ResponseFetcher` 里被显式
 * 翻译过的属性补 `_dictText`。照 `dictionaryCode` 推会让上表前四行多出四个键，
 * 而「响应里多一个键」在前端是 `'x_dictText' in row` 从 `false` 变 `true`。
 *
 * 白名单是 `contract-spec.ts` 的 `DICT_TEXT_PROPERTIES`（实测结果，不是推导结果）。
 *
 * ## 读侧与写侧的**两种**「查不到」
 *
 * | 场景 | JVM | 本包 |
 * | --- | --- | --- |
 * | 读侧（`page` / `get` / 别名 / `list-by-condition`） | 翻译过的属性是非空 `String`，查不到给**空串** | `''` |
 * | 写侧（`create` / `upsert` 的 `modifiedEntity`） | 走另一套 DTO，查不到**整键缺席** | 不产出该键 |
 *
 * 实测：`POST /system/mail-template/create {"status":99}`（字典里只有 `0/1`）的响应
 * 里**没有** `status_dictText`，而 `GET /system/mail-template/get` 同一行给
 * `status_dictText: ''`。同一份数据、两种形状 —— 这是 JVM 的两条 DTO 路径，
 * 不是缺陷，照抄。
 */

import type { Db, OrmSession, QueryPort } from '@zjarlin/tgm-ext/backend'
import { DICT_TEXT_DICTIONARY } from '../model/contract-spec.ts'
import type { ContractCrudSpec } from '../model/contract-spec.ts'

/** 字典数据表的模型名（`db.modelNamed()` 的口径，与 `system-post` 同一份）。 */
const DICT_DATA_MODEL = 'DictData'

/** 读侧需要的那一位。 */
export type DictionaryDb = Pick<Db, 'queries'>

/** 事务内的字典查询。 */
export type DictionaryDbIn = Pick<Db, 'queriesIn'>

/**
 * 一批行 → 每行的 `_dictText` 后缀（键是 `<prop>_dictText`）。
 *
 * 一趟请求只查**一次**字典：`dictType = 'common_status'` 的 `value → label`。
 * 逐行查会让 20 行的列表变成 20 条 `select`，而 JVM 用 `@BatchSize` 一趟取回。
 *
 * `deleted = 0`（**精确等于**，不是 `<> 1`）：照抄 Kotlin 侧既有条件，与岗位、
 * 角色、部门读侧同一写法。
 */
export async function dictionaryOf(
  db: DictionaryDb,
  spec: ContractCrudSpec,
  rows: readonly Readonly<Record<string, unknown>>[],
): Promise<readonly Readonly<Record<string, unknown>>[]> {
  if (spec.dictProperties.length === 0 || rows.length === 0) {
    return rows.map(() => ({}))
  }
  const labels = await statusLabels(db)
  return rows.map((row) => {
    const extras: Record<string, unknown> = {}
    for (const property of spec.dictProperties) {
      // 读侧的「查不到」是**空串**而不是缺键（见文件头那张表）。
      extras[`${property}_dictText`] = labels.get(String(row[property])) ?? ''
    }
    return extras
  })
}

/**
 * 写侧的一行 `_dictText`：查不到时**整键缺席**。
 *
 * 与 {@link dictionaryOf} 的唯一差别就是这个「缺席 vs 空串」，理由见文件头。
 * 返回 `undefined` = 这一位不该出现在 `modifiedEntity` 里。
 */
export async function writeDictTextOf(
  db: DictionaryDb,
  spec: ContractCrudSpec,
  property: string,
  value: unknown,
): Promise<string | undefined> {
  if (!spec.dictProperties.includes(property)) return undefined
  if (value === null || value === undefined) return undefined
  const labels = await statusLabels(db)
  return labels.get(String(value))
}

/** `common_status` 的 `value → label`（一趟，池上）。 */
export async function statusLabels(db: DictionaryDb): Promise<ReadonlyMap<string, string>> {
  return await commonStatusLabelsOf(
    db.queries<{ value: unknown; label: unknown }>(DICT_DATA_MODEL, ['value', 'label']),
  )
}

/**
 * `common_status` 在**指定事务**里的 `value → label`。
 *
 * 写侧的响应依赖它：读必须与主行写入落在同一事务里，依赖失败时一起回滚，
 * 不能等 COMMIT 之后才查、再让客户端收到一个「实际已落库」的失败。
 */
export async function statusLabelsIn(
  db: DictionaryDbIn,
  session: OrmSession,
): Promise<ReadonlyMap<string, string>> {
  return await commonStatusLabelsOf(
    db.queriesIn<{ value: unknown; label: unknown }>(session, DICT_DATA_MODEL, ['value', 'label']),
  )
}

async function commonStatusLabelsOf(
  port: QueryPort<{ value: unknown; label: unknown }>,
): Promise<ReadonlyMap<string, string>> {
  const rows = await port.list({
    filters: [
      { kind: 'equals', property: 'dictType', value: DICT_TEXT_DICTIONARY },
      { kind: 'equals', property: 'deleted', value: 0 },
    ],
  })
  return new Map(rows.map((row) => [String(row.value), String(row.label)]))
}

/**
 * 任意字典码 → `value → label`（**一趟查完所有要的码**）。
 *
 * 与 {@link statusLabels} 的差别只有「查哪几个码」。分开两个函数而不是给
 * `statusLabels` 加参数：那一位是**读侧白名单**专用的（`_dictText` 只认
 * `common_status`），而这里是 **Excel** 专用的（契约 `excel` 段里点名了四个
 * `iot_fault_alarm_*` 字典）。合并会让「Excel 多查了一个码」变成「读侧多了一个
 * 字典依赖」，而读侧那条路径被 18 个模型的每一次 `page` 都走一遍。
 *
 * 条件与 Kotlin `CrudExcelDictionaryImpl` 逐字一致：
 * `dictType in (codes) AND status = 1 ORDER BY dictType asc, sort asc, id asc`。
 * ★ 注意**不过滤 `deleted`** —— 那是 Kotlin 侧的现状（与读侧的
 * `deleted = 0` 不同，两处各自成立，照抄）。
 *
 * 返回的 Map 里每个码都有一项（没有行时是空数组）：调用方要按「码存在但没值」
 * 与「码根本没查」区分，缺键会让那个区分消失。
 */
export async function dictionaryOptionsOf(
  db: DictionaryDb,
  codes: readonly string[],
): Promise<ReadonlyMap<string, readonly { readonly value: string; readonly label: string }[]>> {
  const unique = [...new Set(codes)].filter((code) => code.length > 0)
  const result = new Map<string, { value: string; label: string }[]>()
  for (const code of unique) {
    result.set(code, [])
  }
  if (unique.length === 0) return result
  const rows = await db
    .queries<{ dictType: unknown; value: unknown; label: unknown }>(
      DICT_DATA_MODEL,
      ['dictType', 'value', 'label'],
    )
    .list({
      filters: [
        { kind: 'oneOf', property: 'dictType', value: unique },
        { kind: 'equals', property: 'status', value: 1 },
      ],
      orders: [
        { property: 'dictType', direction: 'asc' },
        { property: 'sort', direction: 'asc' },
        { property: 'id', direction: 'asc' },
      ],
    })
  for (const row of rows) {
    const code = String(row.dictType)
    const list = result.get(code)
    if (list === undefined) continue
    list.push({ value: String(row.value), label: String(row.label) })
  }
  return result
}
