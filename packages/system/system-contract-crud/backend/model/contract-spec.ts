/**
 * 契约驱动 CRUD 的**规格层**：把 `lowcode_runtime_contract.route_config` 的一次
 * 读取结果，投影成「这张表要注册哪些端点、每个端点认哪些参数」的纯数据。
 *
 * ## 这一层为什么必须存在
 *
 * 「不写一行代码就把十几个模块的 RESTful 全集补齐」只有一条可行路径：让**契约**
 * 而不是某个人决定端点表。契约里已经写着 `path` / `enabledOperations` /
 * `queryFields` / `defaultOrders` / `excel` / `properties`，而 JVM 侧的
 * `CrudController` 就是照这几个字段注册端点的。抄一遍那份判据，等价于把
 * 十几个 Controller 的 `installEndpoints()` 折叠成一次循环。
 *
 * 所以本文件**只做投影，不做判断**：真正的语义（必填文案、分页边界、
 * `modifiedEntity` 的形状）在 `contract-read.ts` / `contract-write.ts`。
 *
 * ## 表名：契约里没有这个字段，只能硬编码
 *
 * `route_config` 有 `path`（`/iot/protocol`）与 `className`（`IotProtocol`），
 * **没有**表名。绝大多数表名可以由 `path` 推出来（去前导 `/`、`/` 与 `-` 换 `_`），
 * 但有**两张**推不出来，都在 `information_schema` 里实测确认过：
 *
 * | 契约 path | 推出的名字 | 真实表名 |
 * | --- | --- | --- |
 * | `/iot/device-command-log` | `iot_device_command_log` | **`iot_device_command`** |
 * | `/iot/rule-engine` | `iot_rule_engine` | **`iot_rule_engine_rule`** |
 *
 * 这两条不能指望「按 path 猜」：猜错的症状是启动时 `no such table`，而那时
 * 人已经在怀疑 ORM 了。所以它们写成显式覆盖表，并且有用例逐条钉住
 * （`tests/contract-spec.test.ts` 对着真库的 `information_schema` 断言）。
 *
 * ## 列名：驼峰 → 蛇形，**没有**例外
 *
 * 本轮（OAuth2 退役后 18 个模型）逐列对过 `information_schema`，驼峰转蛇形以后全部命中。
 * 反过来说，**判断某属性有没有列，不能看契约的 `type`**：
 *
 * - 契约 `type: object` / `array` 的属性有一半**确实是真列**
 *   （`jsonb` / `bigint`）—— `updater` / `creator` 是 `bigint` 列，
 *   `receiveTypes` / `triggers` / `actions` / `toMails` / `scopes` 是 `jsonb` 列；
 * - 另一半是**关联或计算值**，库里根本没有那一列 —— `device` / `processor` /
 *   `account` / `template` / `thingModel` / `protocol` / `pushRecipients` /
 *   `pushRecipientIds` / `categories` / `storedFile.url`。
 *
 * 两条都是 `type: object` 或 `array`，只靠契约分不开。所以规格里的
 * `columns` 必须由**运行期表结构内省**给出（见 `contract-schema.ts`），
 * 本文件只负责把「属性名 → 列名」的推导规则钉死。
 */

import { SIMPLE_LIST_ALIASES, type CrudOperation } from '@zjarlin/system-api/backend'
import type { TableColumn } from '../service/contract-schema.ts'

/** 契约 `route_config` 里本包真正会读的那几位（其余原样保留、不解释）。 */
export interface ContractRoute {
  readonly path?: unknown
  readonly modelCode?: unknown
  readonly className?: unknown
  readonly displayName?: unknown
  readonly description?: unknown
  readonly enabledOperations?: unknown
  readonly properties?: unknown
  readonly queryFields?: unknown
  readonly defaultOrders?: unknown
  readonly fetchPaths?: unknown
  readonly excel?: unknown
  readonly tree?: unknown
  readonly aliasPaths?: unknown
  readonly packageName?: unknown
}

/** 契约里的一个属性（19 个字段里本包会读的那些）。 */
export interface ContractProperty {
  /** 模型属性名（驼峰）。**同时是响应里的键名**。 */
  readonly name: string
  /** 契约类型（`string` / `integer` / `boolean` / `object` / `array`）。 */
  readonly type: string
  /** `int32` / `int64` / `date-time` / `null`。 */
  readonly format: string | null
  readonly required: boolean
  readonly identifier: boolean
  readonly createWritable: boolean
  readonly updateWritable: boolean
  /** 非空时这一个属性在响应里会多一个 `<name>_dictText`（见 `contract-read.ts`）。 */
  readonly dictionaryCode: string | null
  /**
   * 关联目标的模型码（契约 `referenceTargetModelCode`）与它挂在哪个属性名下
   * （契约 `referencePropertyName`）。
   *
   * 这两个字段是**成对**读的，而它们的落点反直觉：`deviceId` 上写着
   * `referenceTargetModelCode: 'iotDevice'` + `referencePropertyName: 'device'`，
   * 而 `device` 自己的两位都是 `null`。也就是说「`device` 这个对象去哪儿查」
   * 只能从 **`deviceId`** 上读出来 —— 按名字猜（`device` → `iotDevice`）在这
   * 18 个模型里恰好都对，但 `processor` → `systemUser`、`connectionBindingId`
   * → 无目标这两条猜不出来。
   */
  readonly referenceTarget: string | null
  readonly referenceProperty: string | null
  /**
   * `type: 'array'` 时元素的契约类型（`integer` / `string` / `object`）。
   *
   * 这一位决定 `POST list-by-condition` 上这个属性的判据（见 `contract-filters.ts`）：
   *
   * | `arrayItemType` | 库里有列时 | 库里无列时 |
   * | --- | --- | --- |
   * | `integer` | `jsonb` 有序等值（`receiveTypes`） | `longlist`：整体 `null` 是 400 |
   * | `string` | 同上（`toMails` / `scopes` / `redirectUris`…） | 同上（`null` 是 200 跳过） |
   * | `object` | 同上（`triggers` / `actions`） | `associationlist`：允许 `null` 与数组 |
   *
   * 没有这一位就只能「按有没有列」猜，而 `sceneRuleIds`（有列但实体未映射）与
   * `pushRecipientIds`（无列）在契约里长得**一模一样**（都是 `array` + `null`），
   * 猜错的症状是「整体 `null` 该 400 的变成了 200」。前者由
   * `contract-filters.ts` 的显式覆盖表兜住。
   */
  readonly arrayItemType: string | null
  /**
   * 表单与列表的展示元数据（契约 `label` / `orderNo` / `formVisible` /
   * `formControl` / `maxLength` / `enumValues`）。
   *
   * 这几位不影响 SQL，只决定「这在页面上长什么样」—— 所以它们只进
   * `contract-form.ts` 的投影，读侧与写侧都不读。放在这里而不是另建一张表：
   * 契约的 `properties` 本来就是「属性是什么」的唯一来源，抄第二份必然漂移。
   */
  readonly label: string | null
  readonly orderNo: number
  readonly formVisible: boolean
  readonly formControl: string | null
  readonly maxLength: number | null
  readonly enumValues: readonly string[]
}

/** `queryFields` 的一项：`?name=` 一族认哪个参数、走哪种比较。 */
export interface QueryField {
  /**
   * 模型属性名（驼峰）。★ 注意：`/iot/fault-alarm` 的 `queryFields` 里有
   * `device.name` / `device.deviceKey` 这种**嵌套路径**（参数名是 `deviceName` /
   * `deviceCode`），它们走的是关联表，本包不做（见 `carried` 的说明）。
   */
  readonly propertyName: string
  readonly parameterName: string
  readonly operator: string
  readonly endParameterName: string | null
  readonly type: string
  readonly format: string | null
}

/** 一条默认排序。 */
export interface DefaultOrder {
  readonly propertyName: string
  readonly direction: 'asc' | 'desc'
}

/**
 * 一张表要挂的**全部端点规格**。
 *
 * `operations` 是契约 `enabledOperations` 的子集，并且**决定哪些端点存在** ——
 * 这一点有硬证据：`/iot/protocol` 的契约里没有 `DELETE_LIST`，于是
 * `DELETE /iot/protocol/delete-list` 在 JVM 上**恒 404**（带 `?ids=` 也是 404），
 * 而同批的 `/iot/alert-config/delete-list` 是 200。所以「一律注册九个操作」
 * 会让匿名矩阵上多出四条 JVM 上不存在的端点（404 变 401）。
 */
export interface ContractCrudSpec {
  /** 契约 `modelCode`（`iotProtocol`）。 */
  readonly modelCode: string
  /** 契约 `path`（`/iot/protocol`）。**端点基址**，也是租户条件与路由前缀的判据。 */
  readonly path: string
  /** 真实表名（见文件头的例外表）。 */
  readonly table: string
  /** 契约 `className`，用于文档与错误文案。 */
  readonly className: string
  /** 契约 `displayName`（中文名），进 OpenAPI 的 `summary`。 */
  readonly displayName: string
  /** 契约 `description`。 */
  readonly description: string
  /** 启用且有实现的 CRUD 操作（顺序固定，见 {@link OPERATION_ORDER}）。 */
  readonly operations: readonly CrudOperation[]
  /** 契约 `properties`，**声明序**即响应键序。 */
  readonly properties: readonly ContractProperty[]
  /** 有列的那些属性（由运行期内省裁剪，见 `contract-schema.ts`）。 */
  readonly columns: readonly string[]
  /** 属性名 → 库侧 `data_type`（只含有列的那些）。读侧按它决定怎么序列化。 */
  readonly columnTypes: ReadonlyMap<string, string>
  /** 库侧有 `NOT NULL` 的列（属性名）。写侧「显式 null 折成未提交」的判据。 */
  readonly nonNullableColumns: ReadonlySet<string>
  /**
   * 库侧**有默认值**的属性（Kotlin `property.defaultValueRef != null`）。
   *
   * 两个用途，都在写侧：
   *
   * | 用途 | 行为 |
   * | --- | --- |
   * | 必填校验豁免 | `deleted` 这类 `required: true` + 库侧 `default 0` 的列，缺提交**不报** `字段 deleted 不能为空` |
   * | `modifiedEntity` 的键集合 | `create` 响应里「没提交却出现」的属性就是它 |
   */
  readonly defaultedColumns: ReadonlySet<string>
  /**
   * 属性名 → 库侧默认值**原文**（`0` / `true` / `CURRENT_TIMESTAMP` / `'[]'::jsonb`）。
   *
   * 只含有默认值的列。用途唯一：`create` 的响应里，「没提交却出现」的那些属性要
   * 有**值**，而这个值就是库会填的那一个。写入时不必显式给（库会填），但响应里
   * 要给 —— 否则前端拿到的是 `undefined`，而 JVM 给的是 `1`。
   */
  readonly columnDefaults: ReadonlyMap<string, string>
  /**
   * 属性名 → 关联的**目标模型码**（契约 `referenceTargetModelCode`）。
   *
   * 只在读侧用：`fetchPaths` 里的一级对象键要靠它找到「去查哪张表」。
   * 契约里 `device` 自己的 `referenceTargetModelCode` 是 `null`，指向它的是
   * `deviceId`（`referencePropertyName: 'device'`）—— 所以这张表由**后者**填。
   */
  readonly referenceTargets: ReadonlyMap<string, string>
  /** `queryFields`。 */
  readonly queryFields: readonly QueryField[]
  /** `defaultOrders`。空数组 = `page` 用 `id DESC` 兜底。 */
  readonly defaultOrders: readonly DefaultOrder[]
  /** `fetchPaths` 原文（关联投影用；本包只认 `contract-read.ts` 里那几个）。 */
  readonly fetchPaths: readonly string[]
  /** 哪些属性在响应里带 `_dictText`（见 `contract-read.ts` 的白名单）。 */
  readonly dictProperties: readonly string[]
  /**
   * 逻辑删除的**属性名**（`deleted`）；`null` = 这张表不做逻辑删除过滤。
   *
   * 判据来自 {@link TABLE_SCOPE}，不是「表上有没有这一列」（理由见那张表）。
   * 读侧渲染成 `deleted <> 1`。
   */
  readonly deletedProperty: string | null
  /**
   * 租户过滤的**属性名**（`tenantId`）；`null` = 这张表不按租户过滤。
   *
   * 名字是**属性名**而不是列名：条件的渲染层（`tgm-ext` 的 `TableFilter`）只认
   * 模型属性名，列名由描述符给。这也让「契约里没有 `tenantId` 属性」的
   * `iot_protocol` 无从落进这个位置 —— `specOf()` 会抛。
   */
  readonly tenantProperty: string | null
  /** 契约 `excel` 段原文；`null` = 这个模型没有 Excel 能力。 */
  readonly excel: Readonly<Record<string, unknown>> | null
}

/**
 * 九个 CRUD 操作的**固定顺序**。
 *
 * 顺序不是风格问题：`POST /upsert` 在 `enabledOperations` 里存在与否决定
 * 这条路径存不存在，而端点注册顺序决定 `app.routes` 里的先后 —— 多份用例对
 * 路由表做逐字断言。照抄 Kotlin `CrudController.registerCrudOperations` 的顺序。
 */
export const OPERATION_ORDER: readonly CrudOperation[] = [
  'CREATE',
  'UPSERT',
  'UPDATE',
  'DELETE',
  'DELETE_LIST',
  'GET',
  'PAGE',
  'SIMPLE_LIST',
  'LIST_BY_CONDITION',
]

/**
 * 生成端点的操作：`{@link OPERATION_ORDER}` 里**本包有实现**的那些。
 *
 * 全部九个都有实现 —— 这个常量存在是为了在 `operations` 里表达「契约声明了、
 * 但本包没有实现」时能响亮失败（见 {@link operationsOf}）。留空表示当前无缺口。
 */
const UNIMPLEMENTED: ReadonlySet<CrudOperation> = new Set()

/**
 * 「契约 `path` 推不出表名」的两张表（见文件头）。
 *
 * 键是 `path`，值是真实表名。**只放推不出来的**：把 18 张都写进来，等于让
 * 「推导规则」只在没人用的路径上生效，而它恰恰是这个文件最该被相信的部分。
 */
const TABLE_OVERRIDES: ReadonlyMap<string, string> = new Map([
  ['/iot/device-command-log', 'iot_device_command'],
  ['/iot/rule-engine', 'iot_rule_engine_rule'],
])

/**
 * 每张表的**数据可见性口径**：逻辑删除列与租户列，**逐表显式声明**。
 *
 * ## 为什么不能按「列名里有没有 `deleted`」推
 *
 * 两种推法都能得到本节表格里的同一个结果 —— 但它们的**错法**不同：
 *
 * | 推法 | 当一张新表加了 `deleted` 列 | 当本表少了一列 |
 * | --- | --- | --- |
 * | 按列名推 | 悄悄多一条 `deleted <> 1`，没人知道 | 悄悄少一条，删掉的行全冒出来 |
 * | 显式声明（本节） | 该表仍然全可见 —— 与 JVM 上**没有** `@LogicalDeleted` 的实体一致 | {@link specOf} 当场抛错 |
 *
 * 关键在「JVM 的过滤来自**实体注解**，不是列的存在」：`iot_device_data` /
 * `infra_file` / `system_mail_*` 这五张表确实没有 `deleted` 列，而
 * `iot_fault_alarm` 有 `alarm_status` / `firing_since` / `dedup_key` 等生命周期列
 * **不参与**可见性。按列名推今天恰好对，明天加一列就静默错 —— 而错的形态是
 * 「本该藏起来的行出现了」，不会有任何报错。
 *
 * ## 口径（JVM `:48095` 逐表实测，16 张表 × 3 种 SQL 计数对齐）
 *
 * - 逻辑删除：`deleted <> 1`。**不是** `= 0` —— 实测 `deleted = 2` 的行**可见**
 *   （`iot_protocol` 上有多行 `deleted=2` 且出现在 `page` 里）。
 * - 租户：`tenant_id = visitTenantId` **单等值**（不是 `in (…, null)`）。
 *   `visitTenantId` 为 `null` 时**整条条件不加**（实测
 *   `/iot/protocol?visit-tenant-id=none` 仍是 53 行）。
 *
 * 两条都**不参与写侧**：`update` / `delete` 的条件只有主键（JVM 的
 * `requireWriteAccess` 另做一次跨租户判定，见 `contract-write.ts`）。
 */
export const TABLE_SCOPE: Readonly<Record<string, {
  readonly deleted: string | null
  readonly tenant: string | null
}>> = {
  // 九张 IoT 表分三类：
  //   * 只有 `deleted`（`iot_protocol` / `iot_protocol_field` / `iot_thing_model`）——
  //     它们的契约里**没有** `tenantId` 属性，加租户条件会拼出不存在的列；
  //   * `deleted` + `tenant_id`（其余六张）；
  //   * 两个都没有（`iot_device_data`，纯时序数据）。
  iotAlertConfig: { deleted: 'deleted', tenant: 'tenantId' },
  powerFaultPrediction: { deleted: 'deleted', tenant: 'tenantId' },
  iotDeviceCommandLog: { deleted: 'deleted', tenant: 'tenantId' },
  iotDeviceData: { deleted: null, tenant: null },
  iotDeviceEvent: { deleted: 'deleted', tenant: 'tenantId' },
  iotDriverBinding: { deleted: 'deleted', tenant: 'tenantId' },
  iotFaultAlarm: { deleted: 'deleted', tenant: 'tenantId' },
  iotProtocol: { deleted: 'deleted', tenant: null },
  iotProtocolField: { deleted: 'deleted', tenant: null },
  iotPushRecipient: { deleted: 'deleted', tenant: 'tenantId' },
  iotRule: { deleted: 'deleted', tenant: 'tenantId' },
  iotSceneRule: { deleted: 'deleted', tenant: 'tenantId' },
  iotThingBinding: { deleted: 'deleted', tenant: 'tenantId' },
  iotThingModel: { deleted: 'deleted', tenant: null },
  // 邮件 / 文件：Kotlin 侧没有 `@LogicalDeleted`，也没有 `tenant_id` 列。
  // 删除是**物理删**（实测 `/system/mail-account/delete` 那一行从库里消失）。
  mailAccount: { deleted: null, tenant: null },
  mailLog: { deleted: null, tenant: null },
  mailTemplate: { deleted: null, tenant: null },
  storedFile: { deleted: null, tenant: null },
}

/**
 * 本包**接管**的契约 `modelCode`。
 *
 * ## 为什么是显式清单而不是「全部 MODEL:*」
 *
 * 库里有 86 个 `MODEL:*`，其中三十多个已经有手写的 Controller
 * （`/system/post`、`/iot/device`、`/system/tenant` …）。照单全收会让
 * `routeAppsOf()` 的端点冲突检测当场抛 —— 「同一个端点被两个 Controller 认领」。
 *
 * 所以清单的含义是：**这些模型没有手写实现，由本包按契约代劳**。
 * 加一个模型 = 加一行，删一个 = 删一行；不存在「自动发现」这一档，
 * 因为「是否已经有手写实现」是代码事实，运行期看不出来。
 *
 * ## 与手写包的分工（逐条实测确认）
 *
 * | 路径 | 手写 | 本包 |
 * | --- | --- | --- |
 * | `/iot/driver-binding` | `page` `create` `update` `delete`（`iot-assembly`） | `get` + 六个别名 + `upsert` |
 * | `/iot/thing-binding` | 同上 | 同上 |
 * | `/iot/product` `/iot/device` / 两个分类 | 全部 | **不接管** |
 * | `/system/tenant` `/system/tenant-package` | 全部 | **不接管** |
 * | `/infra/file` | `get` `create` `delete` 与上传下载八条 | 只差 `page` |
 *
 * 上表后两行的路径**不在**下面的清单里：`/iot/product` 那一族整族都有手写，
 * `/infra/file` 只差一条 `page` 但它的 12 个属性里有 4 个是关联/计算
 * （`updater` / `creator` / `url` / …），补齐它要单独处理 `url` 这种计算列，
 * 属于另一件事（台账记着）。
 *
 * `/iot/driver-binding` 与 `/iot/thing-binding` **在**清单里：本包只注册
 * 手写包没注册的那些端点，`routeAppsOf()` 的冲突检测会拦住任何重叠。
 */
export const CONTRACT_CRUD_MODELS: readonly string[] = [
  'iotAlertConfig',
  'powerFaultPrediction',
  'iotDeviceCommandLog',
  'iotDeviceData',
  'iotDeviceEvent',
  'iotDriverBinding',
  'iotFaultAlarm',
  'iotProtocol',
  'iotProtocolField',
  'iotPushRecipient',
  'iotRule',
  'iotSceneRule',
  'iotThingBinding',
  'iotThingModel',
  'mailAccount',
  'mailLog',
  'mailTemplate',
  // `/infra/file` 只有 `PAGE` 一条通用端点（其余八条是 `system-file` 手写的上传/下载）。
  // 它进这份清单是为了「让契约而不是人决定端点表」这条判据在文件模块上也成立 ——
  // 少这一行，`/infra/file/page` 就得再手写一遍分页边界。
  'storedFile',
]

/**
 * 本包**不注册**的端点（相对基址），按模型列出。
 *
 * 与 {@link CONTRACT_CRUD_MODELS} 是同一件事的另一半：上面说「接管这个模型」，
 * 这里说「但这几个端点已经有人实现了」。分开两个常量是因为它们的变更频率不同
 * —— 手写包补齐一个端点时只改这一张表。
 *
 * 判据是 `app.routes` 反查（见 `contract-controller.ts`）：本包注册时会先看
 * 这个集合，注册完再让 `routeAppsOf()` 兜底 —— 两处都错才会撞。
 */
/**
 * **契约没声明、但 JVM 上确实存在**的端点：逐模型白名单。
 *
 * ## 为什么需要这一层
 *
 * `mailTemplate` 是一个**手写覆盖**的模型：它的 Controller
 * （`MailTemplateController.installEndpoints()`，`/tmp/jarx3` 里那个 class 的字符串常量
 * 只有 `/system/mail-template`、`/simple-list`、`/send-mail`）自己注册了
 * `GET /simple-list`，而契约的 `enabledOperations` **没有** `SIMPLE_LIST`
 * （`["CREATE","DELETE","DELETE_LIST","GET","LIST_BY_CONDITION","PAGE","UPDATE","UPSERT"]`）。
 *
 * 逐条实测（`:48095`，带令牌）：
 *
 * ```
 * GET  /system/mail-template/simple-list       200   ← 契约没声明，但存在
 * GET  /system/mail-template/list              404   ← 六别名里只有第一条被注册
 * GET  /system/mail-template/list-all          404
 * GET  /system/mail-template/list-by-condition 404
 * GET  /system/mail-template/list-simple       404
 * GET  /system/mail-template/list-all-simple   404
 * POST /system/mail-template/list-by-condition 200   ← 契约声明了 LIST_BY_CONDITION
 * ```
 *
 * 所以「本包注册哪些端点」= **契约 `enabledOperations` − `HANDLED_ELSEWHERE` +
 * 本表**。三者缺一：只按契约注册会让 `GET /simple-list` 404（页面的模板下拉空掉），
 * 只按「有 SIMPLE_LIST 就六条全注册」会让五条 404 变 401（匿名矩阵泄露端点存在）。
 *
 * ## 判据是 `方法 + 相对路径`，不是操作名
 *
 * 这一层刻意不用 `CrudOperation`：`GET /simple-list` 在别处等同 `SIMPLE_LIST`，
 * 但这里表达的是「JVM 上这条路径存在」，与操作枚举是否含它无关 —— 用枚举会把
 * 「契约缺声明」这件事藏起来（读代码的人会以为契约里有）。
 */
export const EXTRA_ENDPOINTS: Readonly<Record<string, readonly string[]>> = {
  // `MailTemplateController` 自己装了这一条（见文件头）。`/send-mail` 是另一条
  // 手写端点，它不属于九个 CRUD 操作，本包不接管。
  mailTemplate: ['GET /simple-list'],
}

/**
 * 六个 `SIMPLE_LIST` 别名里，**行集被手写实现覆盖**的那几个。
 *
 * ## 为什么「端点存在」和「端点回什么」是两张表
 *
 * {@link EXTRA_ENDPOINTS} 只回答「这条路径在 JVM 上存不存在」。它不回答「回哪些行」——
 * 而 `GET /system/mail-template/simple-list` 恰好两者都不是通用实现：
 *
 * ```kotlin
 * // MailApplicationServiceImpl.findEnabledTemplates（jar 里反编译出来的全部逻辑）
 * templateService.page(1, (-1) as Int, mapOf("status" to 1)).list.reversed()
 * ```
 *
 * 也就是说它是**带条件的一次 page 再逆序**，而通用 `simpleList` 是「无条件、无
 * `ORDER BY`、原序」。两者在真库（`wt_user_probe`，6 行：`13/14/15` +
 * 三个雪花号，其中 `13` / `14` / `2127192423956959232` 是 `status = 0`）上的差别：
 *
 * ```
 * GET /system/mail-template/simple-list      → 3 行，id ASC：[15, …666048, …551616]
 * 通用 simpleList（上一版）                    → 6 行，含三行 status=0，且顺序不定
 * ```
 *
 * 查询参数同样被忽略（实测 `?code=c` / `?status=0` / `?pageNo=2&pageSize=1` 都回
 * 同一份 3 行）—— 手写实现根本不读 `call.request`，所以这里也不读 `Conditions`。
 *
 * ## 判据只收「常量状态」这一位
 *
 * `findEnabledTemplates` 的条件是写死的 `status = 1`，没有第二个变量。把它抽象成
 * 「一条可配置的查询」会让人以为别的模型也能这么配 —— 而别的模型没有手写实现。
 * 所以表里只有「按哪一列、等于哪个值」，排序恒 `id ASC`（`page` 的 `id DESC`
 * 再 `reversed()`）。
 */
export const SIMPLE_LIST_SEMANTICS: Readonly<Record<string, { readonly property: string; readonly equals: number }>> = {
  // `MailApplicationServiceImpl.findEnabledTemplates`：`status = 1` 的行，按 id 升序。
  mailTemplate: { property: 'status', equals: 1 },
}

export const HANDLED_ELSEWHERE: Readonly<Record<string, readonly string[]>> = {
  // `iot-assembly` 的 `IngestionRoutes` 只注册了 `/page`（它的判据与通用 `page`
  // 不同：两个模型都按 `ownerNodeId` 过滤，而 thing-binding 的契约 `queryFields`
  // 是空的 —— 见 `binding-page-service.ts` 文件头）。
  //
  // 写侧三条**由本包接管**：它们与其余 16 个模型的写侧逐字同构（强转 → 契约校验
  // → 拦截器 → 写库 → `modifiedEntity`），JVM 上也是同一个 `PersistentCrudOperations`。
  // 唯一没人管的那一层（能力清单校验 / 轮询配置校验）是 `ContractWriteRule`
  // 贡献点，由 `iot-assembly` 注册（`backend/rule/binding-write-rules.ts`）。
  //
  // 曾经这三条在这里，理由写着「`iot-assembly` 已经注册了」—— 那是事实，
  // 但它是**手写实现**，而手写版抄漏了 JVM 的业务校验（`专有编解码能力不存在`
  // 那一整批）。把它交回契约路由让「18 个模型的写侧只有一份实现」这条判据成立。
  iotDriverBinding: ['/page'],
  iotThingBinding: ['/page'],
  // `iotFaultAlarm` **曾经**在这里（手写 `FaultAlarmController` 注册了 `/page`）。
  // 2026-12-03 收回：手写版有三处与 JVM 不符，而契约内核这三处都是对的 ——
  //
  // | 口径 | 手写版 | JVM（同库实测 `wt_imp_jvm`） |
  // | --- | --- | --- |
  // | `pageSize` 上限 | `min(max(n,1), 100)`，`-1`/`0` 掉到 1 | 无上限；`-1`/`0`/`INT_MAX` 回全量 |
  // | 逻辑删除 | `deleted = 0` | `deleted <> 1`（`deleted=2`/`3` 的行**可见**） |
  // | 租户 | **没有这一条**（越权读全租户） | `tenant_id = <访问租户>` |
  //
  // 前一条的症状是「翻页永远只有 100 条」，第二条是「删了两遍的行凭空出现」，
  // 第三条是越权。三条都只有一份正确实现，就在 `ContractReadService` 里 ——
  // 手写一份「差不多的」是这三处缺陷的共同来源，所以不再保留这一档。
  //
  // `/process` 与 `/statistics` 从来不在本包（它们是 `CONTRACT:iotFaultAlarmOperation`
  // 的契约操作，由 `iot-alert` 的 `operations.ts` 注册），这里剔不剔都一样。
  // `system-file` 的 `fileHttpPlugin()` 已经注册了这八条（`route.ts:574-646`）。
  // 契约只声明了 `PAGE`，所以这张表目前**不改变任何结果** —— 它存在是为了
  // 「将来契约给 `storedFile` 补上 `DELETE` 时，不会与本包的通用删除撞车」。
  storedFile: [
    '/delete',
    '/upload',
    '/upload-with-id',
    '/upload-stream-with-id',
    '/upload-folder',
    '/upload-progress',
    '/upload-progress/stream',
    '/content/:id',
  ],
}

/**
 * 响应里带 `_dictText` 的属性，按模型白名单。
 *
 * ## 为什么不能按契约的 `dictionaryCode` 推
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
 * 差别不在契约里，在**读侧的 Fetcher**：JVM 只对那些在 `ResponseFetcher` 里
 * 被显式翻译过的属性补 `_dictText`。照 `dictionaryCode` 推会让上表前四行
 * 多出四个键，而「响应里多一个键」在前端是 `'x_dictText' in row` 从 `false`
 * 变 `true`。
 *
 * 所以白名单是**实测结果**，不是推导结果。新增模型时先插一行读回来看。
 */
export const DICT_TEXT_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  mailTemplate: ['status'],
}

/** `common_status`：上面白名单属性共用的字典码。 */
export const DICT_TEXT_DICTIONARY = 'common_status'

/**
 * `path` → 表名。
 *
 * 规则：去前导 `/`，`/` 与 `-` 换 `_`。例外见 {@link TABLE_OVERRIDES}。
 *
 * 写成导出的纯函数而不是在 {@link specOf} 里内联：它是唯一一条需要被测试
 * 逐条对照真库的规则，藏进一次大对象构造里就只能靠「整个规格对不对」间接验证。
 */
export function tableNameOf(path: string): string {
  const overridden = TABLE_OVERRIDES.get(path)
  if (overridden !== undefined) {
    return overridden
  }
  return path.replace(/^\//, '').replaceAll('/', '_').replaceAll('-', '_')
}

/**
 * 模型属性名 → 列名（驼峰转蛇形）。
 *
 * 只处理「小写/数字 → 大写」这一种边界，与 `tgm-ext` 的 `snakeCase()` 同一口径。
 * 不用那个函数是因为它是 `tgm-ext` 的内部实现（是否导出会给本包带来一条
 * 对内部细节的依赖），而这条规则只有四行、且有 18 个模型的真库对照守着。
 */
export function columnNameOf(property: string): string {
  let out = ''
  for (const char of property) {
    if (char >= 'A' && char <= 'Z') {
      out += `_${char.toLowerCase()}`
    } else {
      out += char
    }
  }
  return out
}

/** 端点的四种方法（与 `platform-http` 的 `RouteSpec` 同一口径）。 */
export type EndpointMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'

/**
 * 端点表里的一个**操作位**：九个 CRUD 操作 + Excel 三条。
 *
 * Excel 三条为什么也算「操作」：它们同样是「契约的一段配置决定这条路径存不存在」，
 * 而且`crudDetailOf()`（接口文档的动作词表）需要一个名字。区别只在开关来源 ——
 * CRUD 九条读 `enabledOperations`，Excel 三条读 `excel.importEnabled` /
 * `excel.exportEnabled`（见 {@link excelEndpointsOf}）。
 */
export type ContractEndpointOperation = CrudOperation | 'EXPORT' | 'TEMPLATE' | 'IMPORT'

/** 端点表的一行。`suffix` 是相对基址的路径（`/page`、`/export-excel`）。 */
export interface ContractEndpoint {
  readonly operation: ContractEndpointOperation
  readonly method: EndpointMethod
  readonly suffix: string
}

/**
 * 契约 `excel` 段 → 三条端点（`export-excel` / `get-import-template` / `import`）。
 *
 * ## 两个开关各自管什么
 *
 * | 开关 | 端点 |
 * | --- | --- |
 * | `exportEnabled` | `GET /export-excel` |
 * | `importEnabled` | `GET /get-import-template` **与** `POST /import` |
 *
 * 三条是**两个**开关，不是三个：Kotlin 侧模板与导入共用一个开关
 * （`CrudController` 里那个 `if (excel.spec.importEnabled)` 装两条）。拆成三个
 * 会让「能下模板但导不进去」这种半截状态在类型上合法。
 *
 * ## 为什么这一层只读 `excel` 而不读 `excelSpecOf()`
 *
 * `excelSpecOf()` 在 `system-api` 里，它做的是**列的完整解析**（18 列 × 12 个字段）。
 * 端点表只需要两个布尔 —— 为了两个布尔去反序列化 200 个列对象，等于让每次
 * `routeApps` 求值都多解析一遍 18 份契约。列的解析留给真正要用它的 Excel 服务。
 */
export function excelEndpointsOf(spec: ContractCrudSpec): readonly ContractEndpoint[] {
  const excel = spec.excel
  if (excel === null) return []
  const endpoints: ContractEndpoint[] = []
  if (excel.exportEnabled === true) {
    endpoints.push({ operation: 'EXPORT', method: 'GET', suffix: '/export-excel' })
  }
  if (excel.importEnabled === true) {
    endpoints.push({ operation: 'TEMPLATE', method: 'GET', suffix: '/get-import-template' })
    endpoints.push({ operation: 'IMPORT', method: 'POST', suffix: '/import' })
  }
  return endpoints
}

/** 契约 `enabledOperations` → 固定顺序的操作清单；遇到没实现的直接抛。 */
export function operationsOf(raw: unknown): readonly CrudOperation[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const declared = new Set(raw.filter((item): item is string => typeof item === 'string'))
  const result: CrudOperation[] = []
  for (const operation of OPERATION_ORDER) {
    if (!declared.has(operation)) {
      continue
    }
    if (UNIMPLEMENTED.has(operation)) {
      throw new Error(
        `system-contract-crud: 契约声明了 ${operation}，但本包没有实现它。`
        + '静默跳过会让这条端点在 TS 上 404、在 JVM 上 200 —— 请补实现或显式记账。',
      )
    }
    result.push(operation)
  }
  return result
}

/** 契约 `properties` → 强类型属性清单（保持声明序）。 */
export function propertiesOf(raw: unknown): readonly ContractProperty[] {
  if (!Array.isArray(raw)) {
    return []
  }
  return raw.flatMap((item) => {
    if (item === null || typeof item !== 'object') {
      return []
    }
    const source = item as Readonly<Record<string, unknown>>
    const name = textOf(source.name)
    if (name === null) {
      return []
    }
    return [{
      name,
      type: textOf(source.type) ?? 'string',
      format: textOf(source.format),
      required: source.required === true,
      identifier: source.identifier === true,
      createWritable: source.createWritable === true,
      updateWritable: source.updateWritable === true,
      dictionaryCode: textOf(source.dictionaryCode),
      referenceTarget: textOf(source.referenceTargetModelCode),
      referenceProperty: textOf(source.referencePropertyName),
      arrayItemType: textOf(source.arrayItemType),
      label: textOf(source.label),
      orderNo: numberOf(source.orderNo) ?? 0,
      formVisible: source.formVisible === true,
      formControl: textOf(source.formControl),
      maxLength: numberOf(source.maxLength),
      enumValues: stringArrayOf(source.enumValues),
    }]
  })
}

/** 契约 `queryFields` → 强类型条件清单。 */
export function queryFieldsOf(raw: unknown): readonly QueryField[] {
  if (!Array.isArray(raw)) {
    return []
  }
  return raw.flatMap((item) => {
    if (item === null || typeof item !== 'object') {
      return []
    }
    const source = item as Readonly<Record<string, unknown>>
    const propertyName = textOf(source.propertyName)
    if (propertyName === null) {
      return []
    }
    return [{
      propertyName,
      parameterName: textOf(source.parameterName) ?? propertyName,
      operator: textOf(source.operator) ?? 'EQ',
      endParameterName: textOf(source.endParameterName),
      type: textOf(source.type) ?? 'string',
      format: textOf(source.format),
    }]
  })
}

/** 契约 `defaultOrders` → 强类型排序清单。 */
export function defaultOrdersOf(raw: unknown): readonly DefaultOrder[] {
  if (!Array.isArray(raw)) {
    return []
  }
  return raw.flatMap((item) => {
    if (item === null || typeof item !== 'object') {
      return []
    }
    const source = item as Readonly<Record<string, unknown>>
    const propertyName = textOf(source.propertyName)
    if (propertyName === null) {
      return []
    }
    return [{
      propertyName,
      direction: textOf(source.direction)?.toLowerCase() === 'asc' ? 'asc' as const : 'desc' as const,
    }]
  })
}

/**
 * 规格的**半成品**：缺「哪些属性真有列」与「租户列叫什么」。
 *
 * 这两样都要问库（`contract-schema.ts`），而它们不该让
 * {@link partialSpecOf} 变成异步 —— 规格的**契约半边**是纯函数，可以在没有
 * 数据库的地方（文档生成、路由表断言）单独验证。
 */
export interface ContractCrudShape {
  readonly modelCode: string
  readonly path: string
  readonly table: string
  readonly className: string
  readonly displayName: string
  readonly description: string
  readonly operations: readonly CrudOperation[]
  readonly properties: readonly ContractProperty[]
  readonly queryFields: readonly QueryField[]
  readonly defaultOrders: readonly DefaultOrder[]
  readonly fetchPaths: readonly string[]
  readonly excel: Readonly<Record<string, unknown>> | null
}

/**
 * `route_config` → {@link ContractCrudShape}。
 *
 * 缺 `path` / `modelCode` 时**抛错**：这两个是「这条契约属于谁」的唯一线索，
 * 缺了它们，后面每一步都是在猜。契约缺失是部署事故（迁移没跑），不是业务错误。
 */
export function partialSpecOf(route: Readonly<Record<string, unknown>>): ContractCrudShape {
  const path = textOf(route.path)
  const modelCode = textOf(route.modelCode)
  if (path === null || !path.startsWith('/')) {
    throw new Error(`system-contract-crud: 契约缺少合法的 path（实际 ${JSON.stringify(route.path)}）`)
  }
  if (modelCode === null) {
    throw new Error(`system-contract-crud: 契约 ${path} 缺少 modelCode`)
  }
  const properties = propertiesOf(route.properties)
  return {
    modelCode,
    path,
    table: tableNameOf(path),
    className: textOf(route.className) ?? modelCode,
    displayName: textOf(route.displayName) ?? path,
    description: textOf(route.description) ?? '',
    operations: operationsOf(route.enabledOperations),
    properties,
    queryFields: queryFieldsOf(route.queryFields),
    defaultOrders: defaultOrdersOf(route.defaultOrders),
    fetchPaths: Array.isArray(route.fetchPaths)
      ? route.fetchPaths.filter((item): item is string => typeof item === 'string')
      : [],
    excel: route.excel !== null && typeof route.excel === 'object' && !Array.isArray(route.excel)
      ? route.excel as Readonly<Record<string, unknown>>
      : null,
  }
}

/**
 * 补齐「哪些属性真有列」与「租户列」。
 *
 * `tableColumns` 是**运行期表结构内省**的结果（`contract-schema.ts` 从
 * `information_schema` / `pragma table_info` 读出），键是列名。
 */
export function specOf(
  shape: ContractCrudShape,
  tableColumns: readonly TableColumn[],
): ContractCrudSpec {
  const byColumn = new Map(tableColumns.map((column) => [column.name, column] as const))
  const present = shape.properties
    .filter((property) => byColumn.has(columnNameOf(property.name)))
  const columns = present.map((property) => property.name)
  const columnTypes = new Map<string, string>()
  const nonNullableColumns = new Set<string>()
  const defaultedColumns = new Set<string>()
  const columnDefaults = new Map<string, string>()
  for (const property of present) {
    const column = byColumn.get(columnNameOf(property.name))
    if (column === undefined) continue
    columnTypes.set(property.name, column.dataType)
    if (!column.nullable) nonNullableColumns.add(property.name)
    if (column.default !== null) {
      defaultedColumns.add(property.name)
      columnDefaults.set(property.name, column.default)
    }
  }
  const referenceTargets = new Map<string, string>()
  for (const property of shape.properties) {
    const target = property.referenceTarget
    const holder = property.referenceProperty
    // 两个都要有才成立：只有目标没有属性名时，「哪个对象键该去查它」无从推断。
    if (target === null || holder === null) continue
    referenceTargets.set(holder, target)
  }
  const scope = TABLE_SCOPE[shape.modelCode]
  if (scope === undefined) {
    throw new Error(
      `system-contract-crud: 模型 ${shape.modelCode} 没有在 TABLE_SCOPE 里声明可见性口径。`
      + '按列名推断会让「新加一列 `deleted` 就悄悄多一条过滤」这类缺陷无从发现 —— '
      + '请显式写一行，写明这张表在 JVM 上到底有没有 @LogicalDeleted / 租户注解。',
    )
  }
  // 声明了但表上没有那一列 → 当场抛。这是**部署事故**（迁移没跑到 / 契约指向了旧表），
  // 让它静默过去就会在第一条查询上拼出不存在的列，症状是一句方言相关的 SQL 错。
  for (const [role, property] of [['逻辑删除', scope.deleted], ['租户', scope.tenant]] as const) {
    if (property === null) continue
    if (!byColumn.has(columnNameOf(property))) {
      throw new Error(
        `system-contract-crud: ${shape.modelCode} 声明了${role}属性 ${property}，`
        + `但表 ${shape.table} 上没有对应的列 ${columnNameOf(property)}。`,
      )
    }
    if (!shape.properties.some((item) => item.name === property)) {
      throw new Error(
        `system-contract-crud: ${shape.modelCode} 声明了${role}属性 ${property}，`
        + '但契约的 properties 里没有它 —— 条件拼不出属性名。',
      )
    }
  }
  return {
    ...shape,
    columns,
    columnTypes,
    nonNullableColumns,
    defaultedColumns,
    columnDefaults,
    referenceTargets,
    dictProperties: DICT_TEXT_PROPERTIES[shape.modelCode] ?? [],
    deletedProperty: scope.deleted,
    tenantProperty: scope.tenant,
  }
}

/**
 * 本包为一张表注册的**相对**端点，按注册顺序。
 *
 * `HANDLED_ELSEWHERE` 里的会被剔掉 —— 但**只剔路径，不剔操作**：
 * `/iot/driver-binding` 的 `/page` 有人实现了，而 `/get` 没有，两者互不影响。
 *
 * `delete-list` 是否出现**完全由契约的 `DELETE_LIST` 决定**：`/iot/protocol`
 * 的契约里没有它，JVM 上这条路径就恒 404（带 `?ids=` 也是 404）。所以这里
 * 不做「有 DELETE 就顺带注册 DELETE_LIST」的推演。
 */
export function endpointsOf(spec: ContractCrudSpec): readonly ContractEndpoint[] {
  const skip = new Set(HANDLED_ELSEWHERE[spec.modelCode] ?? [])
  const enabled = new Set<ContractEndpointOperation>(spec.operations)
  const endpoints: ContractEndpoint[] = []
  const add = (
    operation: ContractEndpointOperation,
    method: EndpointMethod,
    suffix: string,
  ): void => {
    if (!enabled.has(operation) || skip.has(suffix)) {
      return
    }
    endpoints.push({ operation, method, suffix })
  }
  for (const operation of OPERATION_ORDER) {
    switch (operation) {
      case 'CREATE':
        add(operation, 'POST', '/create')
        break
      case 'UPSERT':
        add(operation, 'POST', '/upsert')
        break
      case 'UPDATE':
        add(operation, 'PUT', '/update')
        break
      case 'DELETE':
        add(operation, 'DELETE', '/delete')
        break
      case 'DELETE_LIST':
        add(operation, 'DELETE', '/delete-list')
        break
      case 'GET':
        add(operation, 'GET', '/get')
        break
      case 'PAGE':
        add(operation, 'GET', '/page')
        break
      case 'SIMPLE_LIST':
        // 六个别名逐字照抄 Kotlin `SIMPLE_LIST_PATHS`。`list-by-condition` 也在里面，
        // 那是**GET** 版；下面 `LIST_BY_CONDITION` 会再注册一条同路径的 POST。
        for (const alias of SIMPLE_LIST_ALIASES) {
          add(operation, 'GET', alias)
        }
        break
      case 'LIST_BY_CONDITION':
        add(operation, 'POST', '/list-by-condition')
        break
    }
  }
  // Excel 三条**不是** `enabledOperations` 的一员：它们由契约的 `excel` 段
  // （`importEnabled` / `exportEnabled`）单独开关。Kotlin 侧它们住在另一个
  // Controller（`CrudExcelController`），枚举里从来没有这三个操作 —— 所以
  // 合并进同一个循环会得到「角色的 Excel 三端点被 `operations` 裁掉」这类静默 404。
  for (const excel of excelEndpointsOf(spec)) {
    if (skip.has(excel.suffix)) continue
    endpoints.push(excel)
  }
  // 契约没声明、但 JVM 上确实存在的那几条（见 {@link EXTRA_ENDPOINTS}）。
  for (const extra of EXTRA_ENDPOINTS[spec.modelCode] ?? []) {
    const [method, suffix] = splitEndpointEntry(extra)
    if (skip.has(suffix)) continue
    if (endpoints.some((item) => item.method === method && item.suffix === suffix)) continue
    endpoints.push({ operation: operationOfEndpoint(method, suffix), method, suffix })
  }
  return endpoints
}

/** `'GET /simple-list'` → `['GET', '/simple-list']`。 */
function splitEndpointEntry(entry: string): ['GET' | 'POST' | 'PUT' | 'DELETE', string] {
  const space = entry.indexOf(' ')
  if (space <= 0) {
    throw new Error(`system-contract-crud: EXTRA_ENDPOINTS 里的 "${entry}" 不是「方法 路径」形状。`)
  }
  const method = entry.slice(0, space)
  if (method !== 'GET' && method !== 'POST' && method !== 'PUT' && method !== 'DELETE') {
    throw new Error(`system-contract-crud: EXTRA_ENDPOINTS 里的 "${entry}" 方法不是四种之一。`)
  }
  return [method, entry.slice(space + 1)]
}

/**
 * `方法 + 路径` → CRUD 操作名（`CrudOperation`）。
 *
 * 这一位只用于**详情文档的分栏**（`crudDetailOf(meta, operation)`）：端点本身已经
 * 按 `method` / `suffix` 注册，操作名不参与路由。`GET /simple-list` 归
 * `SIMPLE_LIST`、`POST /list-by-condition` 归 `LIST_BY_CONDITION`，其余按动词。
 */
function operationOfEndpoint(method: EndpointMethod, suffix: string): ContractEndpointOperation {
  // Excel 三条**先判**：`/export-excel` 与 `/get-import-template` 都是 GET，落进
  // 下面的 GET 分支会各自被认成 `SIMPLE_LIST`（于是接口文档里出现「查询故障告警
  // 列表」而不是「导出故障告警 Excel」）。
  if (suffix === '/export-excel') return 'EXPORT'
  if (suffix === '/get-import-template') return 'TEMPLATE'
  if (suffix === '/import') return 'IMPORT'
  if (method === 'GET') {
    return suffix === '/page' ? 'PAGE' : suffix === '/get' ? 'GET' : 'SIMPLE_LIST'
  }
  if (method === 'POST') {
    return suffix === '/create' ? 'CREATE' : suffix === '/upsert' ? 'UPSERT' : 'LIST_BY_CONDITION'
  }
  if (method === 'PUT') return 'UPDATE'
  return suffix === '/delete-list' ? 'DELETE_LIST' : 'DELETE'
}

/** 有限数字才认：`orderNo` / `maxLength` 写错（字符串、`NaN`、`Infinity`）时按「没给」处理。 */
function numberOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * 契约的 `enumValues` → 字符串清单。
 *
 * 真实契约里这三种写法都出现过：字符串枚举（`ACTIVE` / `CLOSED`）、整数枚举
 * （`0` / `1`）与少数布尔。统一成字符串是因为它们最终只做 `dicData` 的 label 与
 * value —— 而 `dicData.value` 若与列的真实类型不一致（`status` 是 int，枚举却给
 * `"1"`），Avue 的回显会静默选不中。所以调用方必须自己做一次类型对齐，
 * 这里只保证「不把对象 / 数组塞进选项」。
 */
function stringArrayOf(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.flatMap((item) => {
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
      return [String(item)]
    }
    return []
  })
}

function textOf(value: unknown): string | null {
  if (typeof value === 'string') {
    return value
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  return null
}
