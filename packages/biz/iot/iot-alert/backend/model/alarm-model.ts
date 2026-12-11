/**
 * `iot_fault_alarm` 的**本包私有描述符**与两条契约操作的响应形状。
 *
 * ## 为什么不复用 `ContractIotFaultAlarm`
 *
 * 那张表的 CRUD 端点由 `@zjarlin/system-contract-crud` 按契约生成，它登记的描述符叫
 * `ContractIotFaultAlarm`，列集合是**契约 `properties` 的子集**。三条理由让本包不能读它：
 *
 * 1. **登记时机不由本包决定**。它只在「契约表存在 + 契约行存在 + 迁移跑过」时登记；
 *    而本包的两条端点是 `CONTRACT:iotFaultAlarmOperation` 声明的**业务操作**，它们存在
 *    与否不该再额外依赖「另一个包的装配走完了没」—— 那会把一次 404 的根因藏进装配顺序。
 * 2. **列集合是别人的子集**。写侧要 `process_description` / `processor_id` / `process_time`
 *    / `updater` / `update_time`，读侧要 `deleted` / `tenant_id`：这些在契约里
 *    `createWritable: false` 或干脆没声明，随时可能被契约重新生成时摘掉。
 * 3. **名字是别人的**。`descriptorOfModelNamed()` 的查找顺序是「先运行期、后静态」，
 *    借别人的描述符意味着本包的行为会随另一个包改名字而变。
 *
 * 所以这里自己 `registerDescriptors()` 一份：列名逐条照 `information_schema`（34 列里
 * 本包真正用到的 9 列），表名一字不改。名字带 `Record` 后缀，与契约那份不撞。
 *
 * ## 模块求值期登记，不是 `apply()` 里
 *
 * 与 `iot-device` 的 `model/asset-relations.ts` 同一条处置：`registerDescriptors()` 是
 * 同步、无容器的模块级 `Map`，放在模块顶层意味着「import 到这个文件 = 描述符已在」。
 * 放进 `@Single` 的构造器会把「查得到描述符」变成一次由装载顺序决定的赌博。
 *
 * ## 读侧两个口径（真库实测，`:48095`，租户 2002）
 *
 * | 判据 | 值 |
 * | --- | --- |
 * | 行可见 | `deleted <> 1`（**不是** `= 0`：本库真实数据里有 `deleted = 2/3` 的行，它们可见） |
 * | 属于本租户 | `tenant_id = <访问租户>`（NULL 行的处置与 Jimmer 的单租户过滤器一致：不命中） |
 *
 * `process_status` 的三个取值是 Kotlin 枚举 `IotFaultAlarmProcessStatus` 的名字
 * （`PENDING` / `PROCESSING` / `PROCESSED`），**大小写敏感**：真库里还有 `NULL` 与
 * 空串，它们不属于任何一种状态，于是「三项之和 ≠ total」是**正确**行为（实测
 * 180 = 0 + 0 + 30 + 150 个 `NULL`）。
 */
import { registerDescriptors, type ModelDescriptor } from '@zjarlin/tgm-ext/backend'

/**
 * `iot_fault_alarm` 里本包用到的九列。
 *
 * 时间列声明成 `varchar`：描述符类型表里没有时间类型（见 `tgm-ext` 的
 * `DescriptorColumnType`），落 `varchar` 之后两种方言都交**原文**，写侧把
 * `yyyy-MM-dd HH:mm:ss` 文本直接交给库（PG 按列类型隐式转换）。这与
 * `contract-catalog.ts` 的 `descriptorTypeOf()` 对 `timestamp` 的处置是同一条口径。
 *
 * `process_description` / `process_status` 是 `text`（PG 实测），声明 `varchar` 即可
 * 原样读写。
 */
export const IotFaultAlarmRecord: ModelDescriptor = {
  name: 'IotFaultAlarmRecord',
  tableName: 'iot_fault_alarm',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    tenantId: { type: 'bigint', name: 'tenant_id', nullable: true },
    deleted: { type: 'integer', name: 'deleted', nullable: true },
    processStatus: { type: 'varchar', name: 'process_status', nullable: true },
    processDescription: { type: 'varchar', name: 'process_description', nullable: true },
    processorId: { type: 'bigint', name: 'processor_id', nullable: true },
    processTime: { type: 'varchar', name: 'process_time', nullable: true },
    updater: { type: 'bigint', name: 'updater', nullable: true },
    updateTime: { type: 'varchar', name: 'update_time', nullable: true },
  },
}

registerDescriptors([IotFaultAlarmRecord])

/**
 * `GET /iot/fault-alarm/statistics` 的响应。
 *
 * **键序与类型都是实测的**（`xxd` 逐字节确认）：Jackson 的
 * `SORT_PROPERTIES_ALPHABETICALLY` 让键按字母序出，而四个 `Long` 字段序列化成
 * **十进制字符串**（平台的前端约定：超 2^53 的编号只能用字符串，而这份接口把计数
 * 也一并走了同一套序列化器）。
 *
 * ```
 * {"pendingCount":"0","processedCount":"30","processingCount":"0","totalCount":"180"}
 * ```
 *
 * 三项之和**不等于** `totalCount`：库里大量行的 `process_status` 是 `NULL`
 * （实测 150/180），它们只计入 `totalCount`。这不是缺陷，是照抄。
 */
export interface FaultAlarmStatisticsView {
  readonly pendingCount: string
  readonly processedCount: string
  readonly processingCount: string
  readonly totalCount: string
}
