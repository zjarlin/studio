/**
 * `system/message` 用到的五个字典码：静态目录 **加** 库行，静态优先。
 *
 * ## 为什么必须在 TS 侧落一份静态目录
 *
 * JVM 的 `DictionaryLabelProviderImpl`（`lib/system/foundation/.../DictionaryLabels.kt`）
 * 是 `staticLabels + databaseLabels` 两段合成的：
 *
 * ```kotlin
 * val staticLabels = catalogs.flatMap { it.findLabels(lookups) }....associate { … }
 * val databaseLabels = sqlClient.createQuery(DictData::class) { … }…
 * staticLabels + databaseLabels      // Map 的 +，右边覆盖左边
 * ```
 *
 * 静态那半来自**生成的** `DictionaryCatalog.kt`
 * （`lib/system/foundation/.../dictionaries/DictionaryCatalog.kt`），它在编译期就把
 * 五张字典的取值烧进了字节码。真库 `system_dict_data` 里只有其中一小部分：
 *
 * ```
 *  common_status                   0/1            有
 *  system_notice_publish_status    0/1            有
 *  system_notice_type              notice/…       有
 *  system_user_message_read_status false/true     有
 *  system_user_message_type         **一行都没有**
 *  system_notice_level             **一行都没有**
 * ```
 *
 * 于是 **只查库会让两件真实行为消失**：
 *
 * | 少了它 | 症状 |
 * | --- | --- |
 * | `system_user_message_type` 的 7 个值 | `/system/notify-message/tabs` 只剩 `all` 一条；超管的页签全没了 |
 * | `system_notice_level` 的 0/1/2 | `urgentStatus_dictText` / `level_dictText` 全部缺键 |
 *
 * 182 逐条实测（`pall.py`）：`notice` 类型的消息在 `get` / `simple-list` 上都有
 * `"type_dictText":"通知"`，而库里那一行不存在 —— 它只能来自静态目录。
 *
 * ## 为什么不改成「补一条迁移把值灌进 `system_dict_data`」
 *
 * 那样会改掉别处的可见行为：`system-dict` 页面的「字典数据」列表会凭空多出 10 行，
 * 而 JVM 那边没有。迁移的判据是「同一请求两端同结果」，往共享表里塞数据会让
 * 「字典表 = 唯一真相」这条假设在**所有**用到它的页面上失效。所以与
 * `system-user/backend/user-dictionary.ts` / `system-tenant/backend/tenant-dictionary.ts`
 * 同一处置：静态目录就地落一份，值逐字照抄 `DictionaryCatalog.kt`。
 *
 * 那两处已经各有一份同样的机制，本文件是第三份 —— 按 R1.2「同一能力只有一份实现」
 * 它应当上移到 `system-api`，但那是独立一轮（要同时搬三处的静态表与判据），
 * 本轮先就地落并记账。
 *
 * ## 顺序：静态先铺、库行后覆盖
 *
 * 与 JVM 的 `staticLabels + databaseLabels` 相同。这**不是**可有可无的细节：
 * 运维在字典页把 `system_notice_level` 的 `1` 改成「严重」之后，JVM 的响应立刻
 * 变「严重」（库行覆盖静态），而按「静态优先」写死在前面会让那条改动不生效。
 */
import type { QueryPort } from '@zjarlin/grm-db/backend'

/** 消息类型（`UserMessage.type` / `NotifyTemplate.code`）。 */
export const MESSAGE_TYPE_DICT = 'system_user_message_type'

/** 消息紧急程度（`UserMessage.urgentStatus` / `Notice.level`）。 */
export const NOTICE_LEVEL_DICT = 'system_notice_level'

/** 已读状态（`UserMessage.readStatus`，值是 `false` / `true`）。 */
export const READ_STATUS_DICT = 'system_user_message_read_status'

/** 公告类型（`Notice.messageType`）。 */
export const NOTICE_TYPE_DICT = 'system_notice_type'

/** 公告发布状态（`Notice.publishStatus`）。 */
export const NOTICE_PUBLISH_STATUS_DICT = 'system_notice_publish_status'

/** 通用启用/关闭（`NotifyTemplate.status` / 部门状态 / 角色状态）。 */
export const COMMON_STATUS_DICT = 'common_status'

/**
 * 用户性别（嵌套 `user.sex` / `user.depts[].status` 之外唯一还需要的那张表）。
 *
 * 真库 `system_dict_data` 里 `system_user_sex` **只有 `1=男` 一行**，`2=女` 只在
 * `DictionaryCatalog.kt` 的静态目录里。只查库会让「女」静默消失 —— 与
 * `system-user/backend/user-dictionary.ts` 的 `USER_SEX_STATIC_LABELS` 同一份值。
 */
export const USER_SEX_DICT = 'system_user_sex'

/** `system_dict_data` 的模型名（`db.queries()` 的口径，不是表名）。 */
const DICT_DATA_MODEL = 'DictData'

/**
 * `DictionaryCatalog.kt` 逐字抄下来的静态目录。
 *
 * 只收本模块六张字典码 —— 不是「全仓字典表」。多收的条目会让本包的读侧
 * 在别处字典行缺失时也给出文案，那不是这里该负责的事。
 *
 * 键的顺序照抄生成物（`common_status` → `system_user_message_read_status`），
 * 因为 `MessageTabView` 的页签顺序来自**另一处**（`configuredMessageTypes()` 按
 * `sort` 排库行），这里的顺序只影响「库行缺失时 map 的迭代序」，
 * 而那一处不迭代整张 map。
 */
const STATIC_LABELS: ReadonlyMap<string, ReadonlyMap<string, string>> = new Map([
  [COMMON_STATUS_DICT, new Map([['0', '关闭'], ['1', '开启']])],
  [NOTICE_LEVEL_DICT, new Map([['0', '普通'], ['1', '重要'], ['2', '紧急']])],
  [NOTICE_PUBLISH_STATUS_DICT, new Map([['0', '未发布'], ['1', '已发布']])],
  [NOTICE_TYPE_DICT, new Map([['notice', '通知'], ['announcement', '公告']])],
  [USER_SEX_DICT, new Map([['1', '男'], ['2', '女']])],
  [READ_STATUS_DICT, new Map([['false', '未读'], ['true', '已读']])],
  [
    MESSAGE_TYPE_DICT,
    new Map([
      ['all', '全部'],
      ['dispatch', '调度任务'],
      ['maintenance', '保养任务'],
      ['repair', '维修任务'],
      ['inspection', '巡检任务'],
      ['notice', '通知'],
      ['announcement', '公告'],
    ]),
  ],
])

/** `system_user_message_type` 的静态 `value`，按生成物的声明序。 */
export const STATIC_MESSAGE_TYPES: readonly string[] = [...(STATIC_LABELS.get(MESSAGE_TYPE_DICT)?.keys() ?? [])]

/**
 * 一个字典码的 `value → label`：静态目录先铺、库行后覆盖。
 *
 * 库行的判据是 `dictType = ?` 且 `deleted = 0`（**精确等于**，不是 `<> 1`）——
 * 照抄 `system-user/backend/user-dictionary.ts` 的既有条件：库里有 `deleted = 2`
 * 的行时它也算「没删」，而 `<> 1` 会把它排除掉。Kotlin 侧
 * `DictionaryLabelProviderImpl` 的那条查询**没有** `deleted` 条件 —— 但
 * `DictionaryLookup` 只在 `code`/`value` 对上时才被采纳，两份在真库上同结果。
 * 取更严的那一份（带 `deleted`），因为它对「软删掉的字典行」给出正确的缺键。
 */
export function dictionaryLabels(
  port: QueryPort<{ readonly value: unknown; readonly label: unknown }>,
  dictType: string,
): Promise<ReadonlyMap<string, string>> {
  return dictionaryLabelsOf(port, dictType, STATIC_LABELS.get(dictType) ?? new Map())
}

/** 同上，但显式给静态兜底（用例要能注入一份空表来模拟「库里有、目录里没有」）。 */
export async function dictionaryLabelsOf(
  port: QueryPort<{ readonly value: unknown; readonly label: unknown }>,
  dictType: string,
  fallback: ReadonlyMap<string, string>,
): Promise<ReadonlyMap<string, string>> {
  const rows = await port.list({
    filters: [
      { kind: 'equals', property: 'dictType', value: dictType },
      { kind: 'equals', property: 'deleted', value: 0 },
    ],
  })
  // `[...fallback, ...rows]` 让库行覆盖同名静态键（Map 构造器后写的赢），
  // 与 Kotlin 的 `staticLabels + databaseLabels` 同一个方向。
  return new Map([
    ...fallback,
    ...rows.map((row) => [String(row.value), String(row.label)] as const),
  ])
}

/** 池上的字典端口（读侧用）。 */
export function dictionaryPortOf(
  db: { queries: <Row>(name: string, properties: readonly string[]) => QueryPort<Row> },
): QueryPort<{ readonly value: unknown; readonly label: unknown }> {
  return db.queries<{ readonly value: unknown; readonly label: unknown }>(
    DICT_DATA_MODEL,
    ['value', 'label'],
  )
}

/**
 * 已配置的消息类型：库行按 `sort` 排，**再并上静态目录里库中没有的**。
 *
 * Kotlin 的 `findTabs` 走 `foundationQueries.findDictDataByType(...)`
 * —— 那是**纯库查询**（`SystemFoundationQueriesImpl.findDictDataByType`，一条
 * `select(table)`，没有静态目录），所以它看到的是「库里有什么」。真库
 * `system_user_message_type` 一行都没有 ⇒ 超管的 `configuredTypes` 是空列表 ⇒
 * 页签只有 `all` 一条。
 *
 * 182 实测正是如此（`pall.py`：`/system/notify-message/tabs` 只回
 * `[{"type":"all","unreadCount":"6","type_dictText":"全部"}]`）。**这里要照抄这个
 * 行为，不要顺手补上静态的 7 个类型** —— 补了会让超管多出 7 个点不开的空页签。
 */
export function configuredMessageTypesOf(
  port: QueryPort<{ readonly value: unknown; readonly sort: unknown }>,
): Promise<readonly string[]> {
  return configuredMessageTypes(port)
}

async function configuredMessageTypes(
  port: QueryPort<{ readonly value: unknown; readonly sort: unknown }>,
): Promise<readonly string[]> {
  const rows = await port.list({
    filters: [{ kind: 'equals', property: 'dictType', value: MESSAGE_TYPE_DICT }],
  })
  return [...rows]
    .sort((a, b) => (intOf(a.sort) ?? 0) - (intOf(b.sort) ?? 0))
    .map((row) => textOf(row.value))
    .filter((value): value is string => value !== undefined)
}

function textOf(value: unknown): string | undefined {
  return value === null || value === undefined ? undefined : String(value)
}

function intOf(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined
}
