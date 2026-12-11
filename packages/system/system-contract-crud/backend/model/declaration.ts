/**
 * **静态声明**：契约里那几个「关联目标表」与两张中间表的列集合，加上它们的
 * 读侧归一口径。
 *
 * ## 为什么本包要自己声明一遍表，而不是 import 别处的实体
 *
 * 18 个契约模型的关联目标只有八张表（`iot_device` / `iot_thing_model` /
 * `system_users` / `system_mail_account` / `system_mail_template` /
 * `iot_push_recipient` / `iot_scene_rule` / `iot_device_category`），它们**已经**
 * 在 `@zjarlin/iot-device-ui` 与 `@zjarlin/entity-model` 里声明过了。但那两份
 * 声明属于各自的功能包，本包去 import 会造出两条不该有的依赖：
 *
 * | 不 import 的理由 | 具体后果 |
 * | --- | --- |
 * | `biz` 不许被 `system` 依赖 | 本仓的分层是 `system → biz` 单向，反过来就是环 |
 * | 列集合会漂移 | 那两份声明服务各自的读侧，缺列是常态（`iot_device` 里没有 `product_id`）；关联投影要的正是「这一列在不在」 |
 * | 名字会撞 | `defineEntity` 撞名会静默覆盖（`model()` 的同名会抛），而静态实体是按进程级 `ALL_MODEL_MAP` 登记的 |
 *
 * 所以这里写的是**只读投影用的最小列集合**，而且每张表的列名都是对着
 * `information_schema` 抄的（不是按属性名推的）—— 这一层不追求「建出完整模型」，
 * 追求的是「关联对象长什么样」。
 *
 * ## 两层结构
 *
 * ```
 * associationDescriptors()   → 登记进 tgm-ext 的 ModelDescriptor[]（描述符名带 ContractView 前缀）
 * <target>ViewOf(row, …)     → 库里一行 → 响应里的嵌套对象（键序 + 有值才出）
 * ```
 *
 * 两者分开是因为**读侧键序与列序无关**：JVM 的 `ResponseFetcher` 按 DTO 的字段
 * 声明序输出，而列序由迁移给。实测 `iotFaultAlarm` 的 `device` 对象里
 * `updater` / `creator` **有列但没有键** —— 光有列集合推不出这个。
 */

import type { DescriptorColumn, ModelDescriptor } from '@zjarlin/tgm-ext/backend'
import type { TableColumn } from '../service/contract-schema.ts'
import { legacyDateText } from '@zjarlin/system-api/backend'
import { jsonTokenText, parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import { columnNameOf } from './contract-spec.ts'

/** 一列的声明：`bigint` / `varchar` / `integer` / `boolean` / `double precision`。 */
type ColumnKind = DescriptorColumn['type']

/**
 * 一列的声明值：类型，或「类型 + 若干标记」。
 *
 * 标记是**并列**的（`['varchar', 'nullable', 'text']`），不是「一个修饰位」：
 * 可空列同时要按文本读的场合真实存在（`iot_device.config`）。
 */
type ColumnMark = 'nullable' | 'primary' | 'text'

/** 单列声明：类型，或类型加标记。 */
type ColumnSpecValue = ColumnKind | readonly [ColumnKind, ...ColumnMark[]]

/**
 * `属性名 → 列类型` 的小 DSL。
 *
 * 列名一律由 {@link columnNameOf} 推（驼峰转蛇形）。这 8 张关联目标表逐列对过
 * 真库，**没有例外**（例外只出现在 `SystemConfig.key → config_key` 那种「属性名
 * 本身是关键字」的场合，这一批里没有）。所以省掉一份手抄列名，也就省掉了
 * 「属性名改了、列名忘了改」这种只在真库上炸的漂移。
 *
 * 时间列声明成 `varchar`：描述符没有时间类型（见 `contract-catalog.ts` 的
 * `descriptorTypeOf`），`varchar` 让两种方言都交回原文，读侧再格式化。
 */
function columnsOf(
  spec: Readonly<Record<string, ColumnSpecValue>>,
): Readonly<Record<string, DescriptorColumn>> {
  const columns: Record<string, DescriptorColumn> = {}
  for (const [property, value] of Object.entries(spec)) {
    const kind: ColumnKind = Array.isArray(value) ? value[0] : value
    const marks = Array.isArray(value) ? value.slice(1) : []
    columns[property] = {
      type: kind,
      name: columnNameOf(property),
      ...(marks.includes('nullable') ? { nullable: true } : {}),
      ...(marks.includes('primary') ? { primary: true } : {}),
      // `text` 不是「列类型」，是**读侧取法**：投影拼 `cast(列 as text)`。
      // PG 的 `jsonb` 列必须走它 —— 驱动会先 `JSON.parse`，19 位整数在那一刻
      // 就舍了（`2121000000000000009` → `…000`），而 JVM（Jackson 的 `Long` /
      // `Object` 通道）给的是原文。这条与 `runtime-crud` 的 `datetime` / `json`
      // 是同一件事（见 `database-runtime.ts` 的 `descriptorOf()`），判据只有一条。
      ...(marks.includes('text') ? { readAs: 'text' as const } : {}),
    }
  }
  return columns
}

/** 关联目标表的描述符名。**带 `ContractView` 前缀**：与静态实体（若同名）并存不覆盖。 */
export const ASSOCIATION_MODELS = {
  iotDevice: 'ContractViewIotDevice',
  iotDeviceCategory: 'ContractViewIotDeviceCategory',
  iotThingModel: 'ContractViewIotThingModel',
  systemUser: 'ContractViewSystemUser',
  mailAccount: 'ContractViewMailAccount',
  mailTemplate: 'ContractViewMailTemplate',
  iotPushRecipient: 'ContractViewIotPushRecipient',
  iotSceneRule: 'ContractViewIotSceneRule',
  /** 设备 ↔ 分类（复合主键，只读）。 */
  deviceCategoryMapping: 'ContractViewDeviceCategoryMapping',
  /** 告警配置 ↔ 场景规则（复合主键，读 + 写）。 */
  alertConfigSceneRule: 'ContractViewAlertConfigSceneRule',
  /** 告警配置 ↔ 推送对象（复合主键，读 + 写）。 */
  alertConfigPushRecipient: 'ContractViewAlertConfigPushRecipient',
} as const

/**
 * 关联目标表的**读侧列集合**（投影清单）。
 *
 * 只有出现在这里的列才会被 `db.selects()` 选出来 —— 少一列的症状是响应里整键
 * 缺席（而不是报错），所以清单按实测的响应键逐条给。
 *
 * 与 DTO 的差别（刻意的）：
 *
 * - `iot_device` **不选** `updater` / `creator`：实测 `device-event` 的 `device`
 *   对象里从来没有这两个键，尽管库里两列都有值；
 * - `iot_device` **不选** `deleted` / `productId`：`product_id` 在 PG 上全是 NULL
 *   （真实边在视图 `iot_device_product_link` 里），`deleted` 不进响应；
 * - `system_users` **选** `password`：实测 `processor` 对象里**有**它（JVM 没做脱敏），
 *   照抄而不是「顺手修掉」—— 改了就是前端契约变更，得单独一轮。
 */
export const ASSOCIATION_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  [ASSOCIATION_MODELS.iotDevice]: [
    'id', 'name', 'namespace', 'nodeType', 'createTime', 'updateTime', 'status', 'tenantId',
    'activeTime', 'address', 'deviceKey', 'deviceStatus', 'image', 'industryType', 'installDate',
    'keepaliveTime', 'latitude', 'longitude', 'offlineTime', 'onlineTime', 'ratedCurrent',
    'rulePlanId', 'serialNumber', 'topologyLimitCurrent', 'videoUrl', 'config', 'displayConfig',
  ],
  [ASSOCIATION_MODELS.iotDeviceCategory]: ['id', 'name', 'namespace', 'nodeType'],
  [ASSOCIATION_MODELS.iotThingModel]: [
    'id', 'createTime', 'updateTime', 'accessMode', 'dataType', 'description', 'identifier',
    'name', 'type', 'unit', 'protocolSpec', 'eventSpec', 'serviceSpec', 'propertySpec',
  ],
  // `system_users`：键集与键序都是实测的 —— `processor` 在 JVM 上是整份用户 DTO，
  // 23 个出现过的键（`deptId` / `currentAreaId` / `creator` / `updater` 不在其中），
  // 顺序照抄 `/iot/fault-alarm/get` 的响应原文。
  [ASSOCIATION_MODELS.systemUser]: [
    'id', 'createTime', 'updateTime', 'avatar', 'detailAddress', 'email', 'entryDate',
    'idCard', 'loginDate', 'loginIp', 'mobile', 'nation', 'nativePlace', 'nickname',
    'password', 'realname', 'remark', 'sex', 'status', 'tenantId', 'userType', 'username',
    'workNo',
  ],
  [ASSOCIATION_MODELS.mailAccount]: [
    'id', 'createTime', 'updateTime', 'host', 'mail', 'port', 'sslEnable', 'starttlsEnable',
    'username',
  ],
  [ASSOCIATION_MODELS.mailTemplate]: [
    'id', 'createTime', 'updateTime', 'code', 'content', 'name', 'nickname', 'remark', 'status',
    'title', 'params', 'accountId',
  ],
  [ASSOCIATION_MODELS.iotPushRecipient]: [
    'id', 'createTime', 'updateTime', 'tenantId', 'status', 'name', 'email', 'mobile',
  ],
  [ASSOCIATION_MODELS.iotSceneRule]: [
    'id', 'createTime', 'updateTime', 'tenantId', 'status', 'name', 'triggers', 'actions',
  ],
  [ASSOCIATION_MODELS.deviceCategoryMapping]: ['deviceId', 'categoryId'],
  [ASSOCIATION_MODELS.alertConfigSceneRule]: ['alertConfigId', 'sceneRuleId'],
  [ASSOCIATION_MODELS.alertConfigPushRecipient]: ['alertConfigId', 'pushRecipientId'],
}

/**
 * 关联目标表 → 它按哪一列做**逻辑删除过滤**（`deleted`）、按哪一列做租户过滤。
 *
 * ## 为什么关联也要过滤
 *
 * 实测（`/tmp` 的探针，见 `docs/features/ts-backend-migration/migration-ledger.md`）：
 *
 * | 表 | 边 | `/get` 回什么 |
 * | --- | --- | --- |
 * | `iot_alert_config_scene_rule` | 3 条（存在 / `deleted=1` / `tenant=3000`） | 只回**存在**那条 |
 * | `iot_alert_config_push_recipient` | 4 条（存在 / 同租户 / 别的租户 / `deleted=1`） | 只回**存在 + 同租户** |
 *
 * 也就是说关联走的是**完整可见性**（逻辑删 + 租户），不是「按外键直取」。
 * 少了这一层，`/get` 会把别的租户的接收人一起返回 —— 那是一条越权读。
 *
 * `null` = 这张表没有那一列（`iot_device_category` 两列都没有，`system_users`
 * 没有 `deleted`）。**不按列名推**：多一条 `deleted <> 1` 会让「手工插入的
 * `deleted=2` 行」在 TS 上被藏起来、在 JVM 上可见。
 *
 * ## `systemUser` 的租户列是 `null`，**不是** `'tenantId'`
 *
 * 这条与上面那两行不是同一批证据，它是被**真库对拍推翻**的一格（2026-12-02）：
 * `iot_fault_alarm` 里有 3 行告警属于租户 2002、`processor_id` 指向租户 3000 的用户，
 * **JVM 照样把那个用户投影出来**（`/get` 与 `/page` 一致），而 TS 因为这里写了
 * `'tenantId'` 把它们全滤掉。证据是导出的 `负责人` 列：JVM 45 行非空、TS 42 行，
 * 差的正是那三行。
 *
 * 为什么当初会写 `'tenantId'`：那一批 `ASSOCIATION_SCOPE` 是一起加的，而
 * `system_users` 是唯一「有 `tenant_id` 列、却在 JVM 上**不**按它过滤」的关联目标。
 * 加过滤的动机（防越权读）在别处成立，在这一位不成立 —— 因为**外键本身**就是
 * 服务端写的：`processor_id` 由 `/iot/fault-alarm/process` 从令牌里取，不来自请求体。
 * 所以「按外键直取」不构成越权；`tenant_id` 与告警行不一致只说明那个人事后搬过租户，
 * 而 JVM 的语义是「负责人是谁就显示谁」。
 *
 * 判据一律是「同一请求两端同结果」，不是「哪种更安全」。真要收紧，得先改 JVM。
 */
export const ASSOCIATION_SCOPE: Readonly<Record<string, {
  readonly deleted: string | null
  readonly tenant: string | null
}>> = {
  [ASSOCIATION_MODELS.iotDevice]: { deleted: 'deleted', tenant: 'tenantId' },
  [ASSOCIATION_MODELS.iotDeviceCategory]: { deleted: null, tenant: null },
  [ASSOCIATION_MODELS.iotThingModel]: { deleted: 'deleted', tenant: null },
  [ASSOCIATION_MODELS.systemUser]: { deleted: null, tenant: null },
  [ASSOCIATION_MODELS.mailAccount]: { deleted: null, tenant: null },
  [ASSOCIATION_MODELS.mailTemplate]: { deleted: null, tenant: null },
  [ASSOCIATION_MODELS.iotPushRecipient]: { deleted: 'deleted', tenant: 'tenantId' },
  [ASSOCIATION_MODELS.iotSceneRule]: { deleted: 'deleted', tenant: 'tenantId' },
  [ASSOCIATION_MODELS.deviceCategoryMapping]: { deleted: null, tenant: null },
  [ASSOCIATION_MODELS.alertConfigSceneRule]: { deleted: null, tenant: null },
  [ASSOCIATION_MODELS.alertConfigPushRecipient]: { deleted: null, tenant: null },
}

/**
 * 关联目标表的静态描述符（纯数据，登记进 `tgm-ext`）。
 *
 * 十一个都**不建模型**：它们要么是复合主键（两张中间表 + 设备分类映射），要么
 * 与本包的主表一样走「按描述符读」（`db.selects()`）。登记描述符而不是建模型，
 * 还有一个直接好处：`db.selects()` / `db.inserts()` / `db.deletes()` 那族端口
 * 只读描述符，于是「运行期才知道表名」这件事在这里根本不构成阻塞。
 */
export function associationDescriptors(): readonly ModelDescriptor[] {
  return [
    {
      name: ASSOCIATION_MODELS.iotDevice,
      tableName: 'iot_device',
      columns: columnsOf({
        id: ['bigint', 'primary'],
        createTime: 'varchar',
        updateTime: ['varchar', 'nullable'],
        name: ['varchar', 'nullable'],
        namespace: ['varchar', 'nullable'],
        nodeType: 'varchar',
        status: 'integer',
        tenantId: ['bigint', 'nullable'],
        activeTime: ['varchar', 'nullable'],
        address: ['varchar', 'nullable'],
        deviceKey: ['varchar', 'nullable'],
        deviceStatus: ['varchar', 'nullable'],
        image: ['varchar', 'nullable'],
        industryType: ['varchar', 'nullable'],
        installDate: ['varchar', 'nullable'],
        keepaliveTime: ['integer', 'nullable'],
        latitude: ['double precision', 'nullable'],
        longitude: ['double precision', 'nullable'],
        offlineTime: ['varchar', 'nullable'],
        onlineTime: ['varchar', 'nullable'],
        ratedCurrent: ['double precision', 'nullable'],
        rulePlanId: ['bigint', 'nullable'],
        serialNumber: ['varchar', 'nullable'],
        topologyLimitCurrent: ['double precision', 'nullable'],
        videoUrl: ['varchar', 'nullable'],
        // 两列在 PG 上是 `jsonb`：`readAs: 'text'` 让投影拼 `cast(… as text)`，
        // 19 位整数才不会在驱动 `JSON.parse` 那一步被舍（见 {@link columnsOf}）。
        config: ['varchar', 'nullable', 'text'],
        displayConfig: ['varchar', 'nullable', 'text'],
        // 逻辑删除列在**描述符里必须有**：关联过滤要用它拼条件，而 `selects()` 的
        // 条件只能写描述符声明过的属性（未声明的属性是显式拒绝，不是「当没给」）。
        deleted: 'integer',
      }),
    },
    {
      name: ASSOCIATION_MODELS.iotDeviceCategory,
      tableName: 'iot_device_category',
      columns: columnsOf({
        id: ['bigint', 'primary'],
        name: ['varchar', 'nullable'],
        namespace: 'varchar',
        nodeType: 'varchar',
      }),
    },
    {
      name: ASSOCIATION_MODELS.iotThingModel,
      tableName: 'iot_thing_model',
      columns: columnsOf({
        id: ['bigint', 'primary'],
        createTime: 'varchar',
        updateTime: ['varchar', 'nullable'],
        deleted: 'integer',
        accessMode: ['varchar', 'nullable'],
        dataType: ['varchar', 'nullable'],
        description: ['varchar', 'nullable'],
        identifier: 'varchar',
        name: ['varchar', 'nullable'],
        type: 'varchar',
        unit: ['varchar', 'nullable'],
        // 四个同为 PG `jsonb`，理由同 `iot_device.config`。
        protocolSpec: ['varchar', 'nullable', 'text'],
        eventSpec: ['varchar', 'nullable', 'text'],
        serviceSpec: ['varchar', 'nullable', 'text'],
        propertySpec: ['varchar', 'nullable', 'text'],
      }),
    },
    {
      name: ASSOCIATION_MODELS.systemUser,
      tableName: 'system_users',
      // 列集合 = `processorViewOf()` 会读的那些 ∪ 租户过滤要用的 `tenant_id`
      // ∪ 逻辑删除判定（本表没有 `deleted`，见 `ASSOCIATION_SCOPE`）。
      //
      // 23 列而不是 10 列：`processor` 嵌套对象在 JVM 上是**整份用户 DTO**
      // （实测 `/iot/fault-alarm/get?id=2126836808793411584` 回 23 个键），
      // 少列的症状是那一位静默缺席 —— 与「这一列本来就是空」长得一模一样。
      columns: columnsOf({
        id: ['bigint', 'primary'],
        createTime: 'varchar',
        updateTime: ['varchar', 'nullable'],
        avatar: ['varchar', 'nullable'],
        detailAddress: ['varchar', 'nullable'],
        email: ['varchar', 'nullable'],
        entryDate: ['varchar', 'nullable'],
        idCard: ['varchar', 'nullable'],
        loginDate: ['varchar', 'nullable'],
        loginIp: ['varchar', 'nullable'],
        mobile: ['varchar', 'nullable'],
        nation: ['varchar', 'nullable'],
        nativePlace: ['varchar', 'nullable'],
        nickname: ['varchar', 'nullable'],
        password: ['varchar', 'nullable'],
        realname: ['varchar', 'nullable'],
        remark: ['varchar', 'nullable'],
        sex: ['varchar', 'nullable'],
        status: 'integer',
        tenantId: ['bigint', 'nullable'],
        userType: 'integer',
        username: 'varchar',
        workNo: ['varchar', 'nullable'],
      }),
    },
    {
      name: ASSOCIATION_MODELS.mailAccount,
      tableName: 'system_mail_account',
      columns: columnsOf({
        id: ['bigint', 'primary'],
        createTime: 'varchar',
        updateTime: ['varchar', 'nullable'],
        host: 'varchar',
        mail: 'varchar',
        port: 'integer',
        sslEnable: ['boolean', 'nullable'],
        starttlsEnable: ['boolean', 'nullable'],
        username: ['varchar', 'nullable'],
      }),
    },
    {
      name: ASSOCIATION_MODELS.mailTemplate,
      tableName: 'system_mail_template',
      columns: columnsOf({
        id: ['bigint', 'primary'],
        createTime: 'varchar',
        updateTime: ['varchar', 'nullable'],
        code: 'varchar',
        content: 'varchar',
        name: 'varchar',
        nickname: ['varchar', 'nullable'],
        remark: ['varchar', 'nullable'],
        status: 'integer',
        title: 'varchar',
        params: ['varchar', 'nullable'],
        accountId: ['bigint', 'nullable'],
      }),
    },
    {
      name: ASSOCIATION_MODELS.iotPushRecipient,
      tableName: 'iot_push_recipient',
      columns: columnsOf({
        id: ['bigint', 'primary'],
        createTime: 'varchar',
        updateTime: ['varchar', 'nullable'],
        tenantId: ['bigint', 'nullable'],
        deleted: 'integer',
        status: 'integer',
        name: 'varchar',
        email: ['varchar', 'nullable'],
        mobile: ['varchar', 'nullable'],
      }),
    },
    {
      name: ASSOCIATION_MODELS.iotSceneRule,
      tableName: 'iot_scene_rule',
      columns: columnsOf({
        id: ['bigint', 'primary'],
        createTime: 'varchar',
        updateTime: ['varchar', 'nullable'],
        tenantId: ['bigint', 'nullable'],
        deleted: 'integer',
        status: 'integer',
        name: 'varchar',
        triggers: 'varchar',
        actions: 'varchar',
      }),
    },
    // 三张复合主键表：只读 + （两张告警关联表）写。属性名刻意与库列名同形
    // （`deviceId → device_id`），于是 `columnNameOf` 就能给出正确列名。
    {
      name: ASSOCIATION_MODELS.deviceCategoryMapping,
      tableName: 'device_category_mapping',
      columns: {
        deviceId: { type: 'bigint', name: 'device_id' },
        // 这一列的列名**推不出来**（`categoryId → category_id` 是错的），所以显式写。
        categoryId: { type: 'bigint', name: 'iot_device_category_do_id' },
      },
    },
    {
      name: ASSOCIATION_MODELS.alertConfigSceneRule,
      tableName: 'iot_alert_config_scene_rule',
      columns: {
        alertConfigId: { type: 'bigint', name: 'alert_config_id' },
        sceneRuleId: { type: 'bigint', name: 'scene_rule_id' },
      },
    },
    {
      name: ASSOCIATION_MODELS.alertConfigPushRecipient,
      tableName: 'iot_alert_config_push_recipient',
      columns: {
        alertConfigId: { type: 'bigint', name: 'alert_config_id' },
        pushRecipientId: { type: 'bigint', name: 'push_recipient_id' },
      },
    },
  ]
}

// ------------------------------------------------------------------ 归一：库行 → 嵌套对象

/** 一行库值（属性名 → 值）。 */
type Row = Readonly<Record<string, unknown>>

/** `null` / `undefined` → 键缺席；有值 → 十进制文本（保留空串）。 */
function text(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  // 保真标记（`JSON.rawJSON`）的 `String()` 会抛 `TypeError: No default value`
  // —— 它的原型是 `null`。而数字 token 读进 `String` 字段时 Jackson 给的是原文，
  // 所以这一档本来就该取 token。
  return jsonTokenText(value) ?? String(value)
}

/**
 * 可空标量 → 可空字符串（`502` → `"502"`，`null` / 缺席 → `null`）。
 *
 * 与 {@link text} 的差别就是「没值」的表示：`text` 回 `undefined`（调用方据此
 * **省略整个键**），这个回 `null`（键在、值 `null`）—— 强类型 DTO 槽位（见
 * {@link deviceConfigOf}）走的是后者。
 */
function nullableText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return jsonTokenText(value) ?? String(value)
}

/** 数字（`numeric` 交字符串、`double precision` 交 number，两种都收）。 */
function numberOf(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined
  // 标记上 `String()` / `Number()` 都会抛（理由同上）。这一档在 JVM 上是 `Double`，
  // 取原文再转数值正是要对齐的形状。
  const token = jsonTokenText(value)
  const parsed = token !== undefined
    ? Number(token)
    : typeof value === 'number' ? value : Number(String(value).trim())
  return Number.isFinite(parsed) ? parsed : undefined
}

/**
 * `double precision` 列的数字：非有限数保留成**字符串**（`iot_device` 的
 * `rated_current` / `topology_limit_current` 两列）。
 *
 * 上一版这里只有 {@link numberOf}，于是 `rated_current = 'Infinity'` 被折成
 * 「没有值」、整个键从 `device` 嵌套视图里消失。实测（`:48099`）：
 * `{"ratedCurrent":"Infinity"}` —— 带引号，因为 JSON 没有 `Infinity` 字面量，
 * 而 Jackson 的 `Double` 序列化出来就是这个形状。
 *
 * 与 `iot-device` 的 `doubleOf()` 是**同一条判据的两份实现**：这两处分别在
 * 「产品/设备四组端点」与「契约端点（告警、事件）的 `device` 嵌套」上，跨包
 * import 会把 `iot-device` 的业务模型拖进 `system-contract-crud`（依赖方向相反）。
 * 两份必须逐字同步 —— `tests/contract-device-non-finite.test.ts` 钉住本包这一份，
 * `iot-device` 的 `tests/numeric-non-finite.test.ts` 钉住那一份，任一侧被改动都会红。
 *
 * 只管 `double precision` 两列：`latitude` / `longitude` 是 `numeric`（`BigDecimal`），
 * 那一档 `'Infinity'` 写不进 PG、`'NaN'` 让 JVM 读该行 500 —— 所以继续用
 * {@link numberOf}，不要把这里套上去（那会让库里 `NaN` 的一行从「500」变成
 * 「键缺席」，而更糟的是让真正的 `double precision` 判据在两处漂移）。
 */
function doubleOf(value: unknown): number | 'Infinity' | '-Infinity' | 'NaN' | undefined {
  if (value === null || value === undefined) return undefined
  const token = jsonTokenText(value)
  const text = token ?? (typeof value === 'number' ? String(value) : String(value).trim())
  const parsed = Number(text)
  if (Number.isNaN(parsed) && text !== 'NaN') return undefined
  if (!Number.isFinite(parsed)) {
    return parsed === Infinity ? 'Infinity' : parsed === -Infinity ? '-Infinity' : 'NaN'
  }
  return parsed
}

/** 整数（`int` 列）。 */
function intOf(value: unknown): number | undefined {
  const parsed = numberOf(value)
  return parsed === undefined ? undefined : Math.trunc(parsed)
}

/** PostgreSQL 给布尔、sql.js 给 0/1；`null` → 键缺席。 */
function boolOf(value: unknown): boolean | undefined {
  if (value === null || value === undefined) return undefined
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (value === 't' || value === 'true' || value === '1') return true
  if (value === 'f' || value === 'false' || value === '0') return false
  return undefined
}

/** 时间列 → `yyyy-MM-dd HH:mm:ss`（本地墙钟，截到秒）。 */
function dateTimeOf(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return undefined
    const pad = (part: number, width = 2): string => String(part).padStart(width, '0')
    return `${pad(value.getFullYear(), 4)}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
      + ` ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
  }
  const raw = String(value).trim()
  if (raw.length === 0) return undefined
  // 已经是 `yyyy-MM-dd HH:mm:ss[.fff]`：截掉小数（契约格式不带小数）。
  const flat = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(raw)
  if (flat !== null) return `${flat[1]} ${flat[2]}`
  return raw
}

/** `date` 列 → `yyyy-MM-dd`（不换算儒略历：关联对象里没有历史日期）。 */
/**
 * `date` 列 → `yyyy-MM-dd`，**复用 `system-api` 的混合历换算**。
 *
 * 自己写一遍 `getFullYear()/getMonth()/getDate()` 会让 `processor.entryDate`
 * 在 1582-10-15 之前与 JVM 差 4~10 天（真库实测：`1148-08-18` 在 JVM 上回
 * `1148-08-25`）。根因在 JDBC 层（`LocalDate` 只有公历、而 PostgreSQL 的 `date`
 * 在 1582 之前用儒略历解释），复刻方式与逐格证据都在
 * `system-api/backend/legacy-rows.ts` 的 `legacyDateText()` 上。
 *
 * 这一位**不该**是本包的第二份实现 —— 读取 `date` 列的判据只有一份。
 */
function dateOf(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  if (typeof value === 'string' && value.trim().length === 0) return undefined
  return legacyDateText(value)
}

/**
 * JSON 列 → 结构化值。`null` / 空串 / `"null"` / 解析失败 → `undefined`（键缺席）。
 *
 * 与主表的 `structuredOf()` 有一处**刻意不同**：那里解析失败回原值（`config` 是
 * `text` 列，原文就是它该交出去的东西），这里回 `undefined`。因为这张表上的
 * JSON 列在两种方言里都是 `jsonb` / `TEXT` 二选一，解析失败只可能是脏数据，
 * 而脏数据在嵌套对象里会变成 `"{\"a\":1"` 这种半个 JSON 字符串 —— 不如整键缺席。
 */
function jsonOf(value: unknown): unknown {
  if (value === null || value === undefined) return undefined
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed === 'null') return undefined
  try {
    // **不能**用 `JSON.parse`：本包的关联目标里那几列在 PG 上是 `jsonb`，
    // `readAs: 'text'` 之后交回的是库渲染的原文，19 位整数一过 `JSON.parse`
    // 就舍成附近另一个数，而 JVM 的 `Object` / `String` 通道给的是原文。
    // 保真解析只标记「两种写法不同」的 token，普通 `1` 仍是 `number`，
    // 下面 `numberOf()` / `intOf()` 的数值判据不受影响。
    return parseJsonPreservingNumbers(trimmed)
  } catch {
    return undefined
  }
}

/** `undefined` → 不产生键（映射类型，避免十几个展开点撞 TS2590）。 */
function present<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]: V })
}

/**
 * `config` 归一（`IotDeviceConfig` DTO）。
 *
 * 只留 `modbus` / `s7`，未知键丢；两个子对象**键恒在**（缺席 = `null`），
 * 子字段的数值一律转**字符串**（`502` → `"502"`）。与 JVM 的 DTO 逐字一致 ——
 * 这一条在 `iot-device` 包里已经实现过一份，这里照抄而**不 import**（见文件头）。
 *
 * **子字段的两个层级要分开读**：
 *
 * | 层 | 库里缺席 / `null` | JVM 响应 |
 * | --- | --- | --- |
 * | `modbus` / `s7` 本身 | 缺席或 `null` | **键在，值 `null`** |
 * | 子对象里的 `host` / `ip` / `plcType` | 缺席或 `null` | **键在，值 `null`** |
 * | 子对象里的 `port` / `unitId` / `baseAddress` | 缺席或 `null` | **键在，值 `null`** |
 *
 * 三层是同一条「DTO 字段恒序列化」判据，所以子字段一律用
 * {@link nullableText}（给 `null`）而不是 {@link text}（给 `undefined` ⇒ 键消失）。
 * 252 实测：库里 `{"modbus":{"host":"h"}}` 时 JVM 回
 * `{"modbus":{"host":"h","port":null,"unitId":null,"baseAddress":null},"s7":null}`
 * （`GET /iot/device-event/page` 的 `device.config`），上一版只回
 * `{"modbus":{"host":"h"},"s7":null}` —— 三个子键静默消失，前端
 * `config.modbus.port ?? 502` 会拿到默认值而不是「没配」。
 *
 * `iot-device` 包的 `normalizeDeviceConfig()` 用的是同一个函数
 * （那边叫 `scalarText`），两份实现必须同形。
 */
function deviceConfigOf(value: unknown): Readonly<Record<string, unknown>> | undefined {
  const parsed = jsonOf(value)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  const source = parsed as Row
  const child = (name: string): Row | undefined => {
    const item = source[name]
    return item !== null && typeof item === 'object' && !Array.isArray(item) ? item as Row : undefined
  }
  const modbus = child('modbus')
  const s7 = child('s7')
  return {
    modbus: modbus === undefined ? null : {
      host: nullableText(modbus.host),
      port: nullableText(modbus.port),
      unitId: nullableText(modbus.unitId),
      baseAddress: nullableText(modbus.baseAddress),
    },
    s7: s7 === undefined ? null : {
      ip: nullableText(s7.ip),
      port: nullableText(s7.port),
      plcType: nullableText(s7.plcType),
    },
  }
}

/**
 * `displayConfig` 归一（`IotDeviceDisplayConfig` DTO）。
 *
 * 与 `config` 的两处差别：未知顶层键**保留**（排在两个已知键之后），
 * 子对象的数值是 **float**（不是字符串）。
 */
function deviceDisplayConfigOf(value: unknown): Readonly<Record<string, unknown>> | undefined {
  const parsed = jsonOf(value)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  const source = parsed as Row
  const child = (name: string): Row | undefined => {
    const item = source[name]
    return item !== null && typeof item === 'object' && !Array.isArray(item) ? item as Row : undefined
  }
  const two = child('twoDimensional')
  const three = child('threeDimensional')
  const extra: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(source)) {
    if (key === 'twoDimensional' || key === 'threeDimensional') continue
    extra[key] = item
  }
  return {
    twoDimensional: two === undefined ? null : {
      x: numberOf(two.x) ?? null,
      y: numberOf(two.y) ?? null,
      height: numberOf(two.height) ?? null,
      width: numberOf(two.width) ?? null,
    },
    threeDimensional: three === undefined ? null : {
      x: numberOf(three.x) ?? null,
      y: numberOf(three.y) ?? null,
      z: numberOf(three.z) ?? null,
      angle: numberOf(three.angle) ?? null,
      moduleName: text(three.moduleName) ?? null,
    },
    ...extra,
  }
}

/**
 * `iot_device` 的一行 → 设备嵌套对象（**27 键上限，有值才出**）。
 *
 * 键序照抄实测（`/iot/fault-alarm/get` 与 `/iot/device-event/page` 两处互相印证）：
 * `id, name?, namespace?, nodeType?, createTime?, updateTime?, status?, tenantId?,
 * activeTime?, address?, deviceKey?, deviceStatus?, image?, industryType?, installDate?,
 * keepaliveTime?, latitude?, longitude?, offlineTime?, onlineTime?, ratedCurrent?,
 * rulePlanId?, serialNumber?, topologyLimitCurrent?, videoUrl?, config?, displayConfig?`
 *
 * `config` / `displayConfig` 出现在**最后**（归一后的对象），且只在能解析成对象时才出。
 */
export function deviceViewOf(row: Row): Record<string, unknown> {
  return {
    id: String(row.id),
    ...present('name', text(row.name)),
    ...present('namespace', text(row.namespace)),
    ...present('nodeType', text(row.nodeType)),
    ...present('createTime', dateTimeOf(row.createTime)),
    ...present('updateTime', dateTimeOf(row.updateTime)),
    ...present('status', intOf(row.status)),
    ...present('tenantId', text(row.tenantId)),
    ...present('activeTime', dateTimeOf(row.activeTime)),
    ...present('address', text(row.address)),
    ...present('deviceKey', text(row.deviceKey)),
    ...present('deviceStatus', text(row.deviceStatus)),
    ...present('image', text(row.image)),
    ...present('industryType', text(row.industryType)),
    ...present('installDate', dateOf(row.installDate)),
    ...present('keepaliveTime', intOf(row.keepaliveTime)),
    ...present('latitude', numberOf(row.latitude)),
    ...present('longitude', numberOf(row.longitude)),
    ...present('offlineTime', dateTimeOf(row.offlineTime)),
    ...present('onlineTime', dateTimeOf(row.onlineTime)),
    ...present('ratedCurrent', doubleOf(row.ratedCurrent)),
    ...present('rulePlanId', text(row.rulePlanId)),
    ...present('serialNumber', text(row.serialNumber)),
    ...present('topologyLimitCurrent', doubleOf(row.topologyLimitCurrent)),
    ...present('videoUrl', text(row.videoUrl)),
    ...present('config', deviceConfigOf(row.config)),
    ...present('displayConfig', deviceDisplayConfigOf(row.displayConfig)),
  }
}

/**
 * `fault-alarm` 的 `device` 比别处**多两个键**：`categories` / `categoryIds`。
 *
 * 实测（`/iot/fault-alarm/get`）它们排在 `displayConfig` **之后**，而且
 * **恒在**（没有分类时是 `[]`）—— 与主表行里「null 整键缺席」是两套口径，
 * 因为它们在 DTO 里被声明成非空集合。
 */
export function faultAlarmDeviceViewOf(
  row: Row,
  categories: readonly Record<string, unknown>[],
): Record<string, unknown> {
  return {
    ...deviceViewOf(row),
    categories: [...categories],
    categoryIds: categories.map((category) => String(category.id)),
  }
}

/** `iot_device_category` 的一行 → 分类嵌套对象（4 键，`id` 恒在）。 */
export function categoryViewOf(row: Row): Record<string, unknown> {
  return {
    id: String(row.id),
    ...present('name', text(row.name)),
    ...present('namespace', text(row.namespace)),
    ...present('nodeType', text(row.nodeType)),
  }
}

/**
 * `iot_thing_model` 的一行 → 物模型嵌套对象。
 *
 * 键序：`id, createTime?, updateTime?, description?, identifier?, name?, type?,
 * protocolSpec?, eventSpec?, serviceSpec?, propertySpec?`（实测两处：`device-command-log`
 * 与 `thing-binding`）。
 *
 * ## 四个 `*Spec` 各有各的归一，不能「统一处理」
 *
 * 以前这里是**原样透传**（`jsonOf`），理由是「JVM 那边写坏 JSON 会让整页 500，
 * 复刻它没收益」。那个理由只覆盖了**坏数据**那一半，漏了**好数据**这一半：
 *
 * | 库里 | JVM 响应 | 原样透传 |
 * | --- | --- | --- |
 * | `{"s7":{"byteOffset":0}}` | `{"modbus":null,"s7":{"area":null,"areaNumber":null,"byteOffset":0,"bitOffset":null}}` | `{"s7":{"byteOffset":0}}` ← **差三个键** |
 * | `{"modbus":{"offset":1},"s7":{...},"top":5}` | 只留 `modbus`/`s7`，`s7` 四键 | 连 `top` 一起带出 ← **多一个键** |
 *
 * 那三个键在前端不是「多出来的噪音」：`row.protocolSpec.s7.bitOffset` 从
 * `undefined` 变 `null`，而代码里 `?? null` 与直接读的行为不同。所以这一格
 * 必须照 JVM 归一。
 *
 * JVM 的四条判据（逐个实测，`/iot/thing-model/get?id=` 三次）：
 *
 * | 列 | 响应 |
 * | --- | --- |
 * | `protocolSpec` | `{modbus, s7}` 两键**恒在**（缺席 = `null`）；`modbus` 只留 `offset`、`s7` 只留四键，未知键丢 |
 * | `serviceSpec` | 只留 `value`（缺席 = `null`） |
 * | `eventSpec` / `propertySpec` | DTO 没有可序列化字段 → 恒 `{}`（列非空时出键） |
 *
 * 与 `grm-asset-read.ts` 的 `thingModelViewOf()` 是**同一份判据的两处实现**
 * （那一处服务 `iot-device` 手写的 `/iot/thing-model/*`，这一处服务 runtime CRUD
 * 的 `/iot/thing-model/page`）。照抄而不 import，理由见文件头。
 *
 * ## 仍然保留的一处有意偏离
 *
 * 写坏的 JSON（比如 `{"modbus": 1}`，`1` 不是对象）在 JVM 上让**整页 500**；
 * 这里按「该子对象缺席」处理成 `{"modbus":null,"s7":null}`。复刻 500 没有收益，
 * 台账已记。
 */
export function thingModelViewOf(row: Row): Record<string, unknown> {
  return {
    id: String(row.id),
    ...present('createTime', dateTimeOf(row.createTime)),
    ...present('updateTime', dateTimeOf(row.updateTime)),
    ...present('accessMode', text(row.accessMode)),
    ...present('dataType', text(row.dataType)),
    ...present('description', text(row.description)),
    ...present('identifier', text(row.identifier)),
    ...present('name', text(row.name)),
    ...present('type', text(row.type)),
    ...present('unit', text(row.unit)),
    ...present('protocolSpec', thingProtocolSpecOf(row.protocolSpec)),
    // 两份 DTO 一个可序列化字段都没有，所以列非空就出 `{}`、列空就不出键。
    ...(isBlankJsonColumn(row.eventSpec) ? {} : { eventSpec: {} }),
    ...present('serviceSpec', thingServiceSpecOf(row.serviceSpec)),
    ...(isBlankJsonColumn(row.propertySpec) ? {} : { propertySpec: {} }),
  }
}

/**
 * `protocolSpec` 归一：`{modbus, s7}` 两键**恒在**（缺席 = `null`），未知键丢。
 *
 * `modbus` 只有 `offset`、`s7` 只有 `area` / `areaNumber` / `byteOffset` /
 * `bitOffset`；**子对象内部的键也恒在**（缺席 = `null`）。后者是原样透传时
 * 漏掉的那一半：库里 `{"s7":{"byteOffset":0}}` 少三个键，JVM 会补成 `null`。
 */
function thingProtocolSpecOf(value: unknown): Readonly<Record<string, unknown>> | undefined {
  const parsed = jsonOf(value)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  const source = parsed as Row
  const child = (name: string): Row | undefined => {
    const item = source[name]
    return item !== null && typeof item === 'object' && !Array.isArray(item) ? item as Row : undefined
  }
  const modbus = child('modbus')
  const s7 = child('s7')
  return {
    modbus: modbus === undefined ? null : { offset: numberOf(modbus.offset) ?? null },
    s7: s7 === undefined ? null : {
      area: text(s7.area) ?? null,
      areaNumber: numberOf(s7.areaNumber) ?? null,
      byteOffset: numberOf(s7.byteOffset) ?? null,
      bitOffset: numberOf(s7.bitOffset) ?? null,
    },
  }
}

/** `serviceSpec` 归一：DTO 只有一个 `value`，其余丢掉。 */
function thingServiceSpecOf(value: unknown): Readonly<Record<string, unknown>> | undefined {
  const parsed = jsonOf(value)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  return { value: (parsed as Row).value ?? null }
}

/**
 * 这一列是否「没有 JSON 值」（`null` / 空串 / 字面量 `"null"`）。
 *
 * `eventSpec` 与 `propertySpec` 的响应恒空对象，但**列非空**才出键。关键在于
 * 库里存**空对象**的那一列算**非空**：实测 `property_spec` 就是 `{}`，
 * JVM 回 `"propertySpec":{}`。所以判据只能是「`jsonOf()` 拿不到值」，
 * 不能是「键数为 0」—— 后者会把这半张表的那两个键凭空删掉。
 */
function isBlankJsonColumn(value: unknown): boolean {
  return jsonOf(value) === undefined
}

/**
 * `system_users` 的一行 → `processor` 嵌套对象。
 *
 * 键序：`id`、`createTime?`、`updateTime?`，其后按**列名字母序**——`avatar?`、
 * `detailAddress?`、`email?`、`entryDate?`、`idCard?`、`loginDate?`、`loginIp?`、
 * `mobile?`、`nation?`、`nativePlace?`、`nickname?`、`password?`、`realname?`、
 * `remark?`、`sex?`、`status?`、`tenantId?`、`userType?`、`username?`、`workNo?`。
 *
 * **含 `password`**：JVM 没脱敏，照抄（见 {@link ASSOCIATION_PROPERTIES} 的说明）。
 *
 * 23 个键是实测的整份用户 DTO，不是「用得上那几个」。早先这里只给 10 个键
 * （`nickname` / `password` / `sex` / `status` / `tenantId` / `userType` /
 * `username` 那一组），症状有两处、都在**下游**而不在本函数：
 *
 * | 症状 | 位置 |
 * | --- | --- |
 * | `/iot/fault-alarm/get` 的 `processor` 少 13 个键 | 本函数 + 描述符 + 投影清单三处一起缺 |
 * | 导出的 `负责人` 列空——`realname` 不在清单里，三级回退只能落到 `nickname` | 同上 |
 *
 * 第二处尤其要记住：`faultAlarmExportRowOf()` 的三级回退写的是
 * `realname ?: nickname ?: username`，而 `realname` 当时**根本没被选出来** ——
 * 于是「回退链」在真实数据上永远从第二级开始，而单测用合成行喂 `realname`
 * 时是绿的（教训 2：判据被测 ≠ 判据被用）。
 */
export function processorViewOf(row: Row): Record<string, unknown> {
  return {
    id: String(row.id),
    ...present('createTime', dateTimeOf(row.createTime)),
    ...present('updateTime', dateTimeOf(row.updateTime)),
    ...present('avatar', text(row.avatar)),
    ...present('detailAddress', text(row.detailAddress)),
    ...present('email', text(row.email)),
    ...present('entryDate', dateOf(row.entryDate)),
    ...present('idCard', text(row.idCard)),
    ...present('loginDate', dateTimeOf(row.loginDate)),
    ...present('loginIp', text(row.loginIp)),
    ...present('mobile', text(row.mobile)),
    ...present('nation', text(row.nation)),
    ...present('nativePlace', text(row.nativePlace)),
    ...present('nickname', text(row.nickname)),
    ...present('password', text(row.password)),
    ...present('realname', text(row.realname)),
    ...present('remark', text(row.remark)),
    ...present('sex', text(row.sex)),
    ...present('status', intOf(row.status)),
    ...present('tenantId', text(row.tenantId)),
    ...present('userType', intOf(row.userType)),
    ...present('username', text(row.username)),
    ...present('workNo', text(row.workNo)),
  }
}

/** `system_mail_account` 的一行 → 邮件账户嵌套对象（**无 `password`**，实测）。 */
export function mailAccountViewOf(row: Row): Record<string, unknown> {
  return {
    id: String(row.id),
    ...present('createTime', dateTimeOf(row.createTime)),
    ...present('updateTime', dateTimeOf(row.updateTime)),
    ...present('host', text(row.host)),
    ...present('mail', text(row.mail)),
    ...present('port', intOf(row.port)),
    ...present('sslEnable', boolOf(row.sslEnable)),
    ...present('starttlsEnable', boolOf(row.starttlsEnable)),
    ...present('username', text(row.username)),
  }
}

/**
 * `system_mail_template` 的一行 → 邮件模板嵌套对象。
 *
 * 键序：`id, createTime?, updateTime?, code?, content?, name?, nickname?, remark?,
 * status?, title?, params?, account?, accountId`。
 *
 * ## `accountId` 是 **id 视图**：键恒在，值可以是 `null`
 *
 * 这一位与主表读侧 `rowOf()` 的 id 视图语义**必须一致**（那一头已经写对了，
 * 见 `contract-rows.ts` 的 `rowOf()`）。实测（`:48095`，
 * `GET /system/mail-log/page`，模板 `2126898481453551616` 的 `account_id` 是 NULL）：
 *
 * ```json
 * "template": { …, "params": ["name"], "accountId": null }
 * ```
 *
 * 键在、值是 `null`。此前这里写的是 `present('accountId', text(row.accountId))`，
 * 于是 NULL 那一列让整键消失 —— 症状是嵌套 `template` 对象比 JVM 少一个键，
 * 而顶层的 `GET /system/mail-template/page` 反而对（它走 `rowOf()`）。
 *
 * `account` 与它相反：**真缺席**（null 时不出键）。实测同一响应里没有
 * `"account"` 键，尽管契约 `fetchPaths` 里写着 `template.account.*` ——
 * 外键为空时 Jimmer 连对象都不给。
 */
export function mailTemplateViewOf(
  row: Row,
  account?: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    id: String(row.id),
    ...present('createTime', dateTimeOf(row.createTime)),
    ...present('updateTime', dateTimeOf(row.updateTime)),
    ...present('code', text(row.code)),
    ...present('content', text(row.content)),
    ...present('name', text(row.name)),
    ...present('nickname', text(row.nickname)),
    ...present('remark', text(row.remark)),
    ...present('status', intOf(row.status)),
    ...present('title', text(row.title)),
    ...present('params', jsonOf(row.params)),
    // 顺序照抄实测：`account` 对象在 `accountId` 之前（与 `fault-alarm` 里
    // 「关联对象先、id 视图后」同一条规律）。
    ...(account === undefined ? {} : { account }),
    // id 视图：**键恒在**，`null` 也出键（见本函数的注释）。
    accountId: row.accountId === null || row.accountId === undefined
      ? null
      : String(row.accountId),
  }
}

/** `iot_push_recipient` 的一行 → 推送对象（`alert-config.pushRecipients[]` 的元素）。 */
export function pushRecipientViewOf(row: Row): Record<string, unknown> {
  return {
    id: String(row.id),
    ...present('createTime', dateTimeOf(row.createTime)),
    ...present('updateTime', dateTimeOf(row.updateTime)),
    ...present('tenantId', text(row.tenantId)),
    ...present('status', intOf(row.status)),
    ...present('name', text(row.name)),
    ...present('email', text(row.email)),
    ...present('mobile', text(row.mobile)),
  }
}

/** `iot_scene_rule` 的一行 → 场景策略（`alert-config.sceneRules[]` 的元素）。 */
export function sceneRuleViewOf(row: Row): Record<string, unknown> {
  return {
    id: String(row.id),
    ...present('createTime', dateTimeOf(row.createTime)),
    ...present('updateTime', dateTimeOf(row.updateTime)),
    ...present('tenantId', text(row.tenantId)),
    ...present('status', intOf(row.status)),
    ...present('name', text(row.name)),
    ...present('triggers', jsonOf(row.triggers)),
    ...present('actions', jsonOf(row.actions)),
  }
}

/**
 * 契约的属性名 → 它是**谁**的 id 视图。
 *
 * 判据来自契约本身：`deviceId` 上写着 `referenceTargetModelCode: 'iotDevice'` +
 * `referencePropertyName: 'device'` —— 于是 `deviceId` 是 `device` 的 id 视图。
 * 这一条同时解释了读侧键序为什么是「关联对象先、id 视图后」：Jimmer 的
 * `@IdView` 属性在序列化时排在它的基属性之后、且被 `ResponseFetcher` 统一追加。
 *
 * `xxxIds`（`pushRecipientIds` / `sceneRuleIds`）同理：契约里挂在
 * `referencePropertyName: 'pushRecipients'` 上。
 */
export interface IdViewOf {
  /** id 视图的属性名（`deviceId` / `pushRecipientIds`）。 */
  readonly name: string
  /** 它对应的**集合或单值**关联属性名（`device` / `pushRecipients`）。 */
  readonly of: string
}

/** 从契约属性清单里挑出全部 id 视图（顺序 = 契约声明序）。 */
export function idViewsOf(
  properties: readonly { readonly name: string; readonly referenceProperty: string | null }[],
): readonly IdViewOf[] {
  return properties.flatMap((property) => property.referenceProperty === null
    ? []
    : [{ name: property.name, of: property.referenceProperty }])
}

/** 一张表的内省列集合（用例与 `contract-catalog.ts` 共用这个形状）。 */
export type { TableColumn }
