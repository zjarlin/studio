/**
 * `iot_device` 的**本包私有描述符**（只到设备状态统计用得到的那几列）与响应形状。
 *
 * ## 为什么不用 `IotDevice`
 *
 * `@zjarlin/iot-device-ui` 的 `backend/entities.ts` 里有一份完整的 `IotDevice`
 * 静态实体（33 列），但 `biz` 域内的两个包**不许互相依赖**（见 `studio/AGENTS.md`
 * 的依赖方向）。而且那份实体的列集合是「两种方言都有的列」的交集：`limit_current`
 * 与 `product_id` 刻意不在里面（SQLite 迁移链没有它们）。本包只需要 `device_status`
 * / `deleted` / `tenant_id` / `id` 四列，自己登记一份更省，也不会随别人改实体而变。
 *
 * ## 名字带后缀的理由
 *
 * `descriptorOfModelNamed()` 的查找顺序是「先运行期、后静态」，同名登记会**盖掉**
 * 别人的那份（症状是别的包按属性取列类型时突然取不到）。所以叫
 * `IotDeviceStatusRecord`，与 `IotDevice` / `ContractIotDevice` 都不撞。
 *
 * ## 只登记，不建模型
 *
 * 走 `registerDescriptors()` 而不是 `defineEntity` + `grmModelOf`：本包的读是
 * 「按描述符计数」，`db.pages()` 只认描述符（见 `grm-db/backend/page.ts` 文件头）。
 * 建模型要多一份 `@zjarlin/entity-model` 依赖，而那份依赖的语义是「装配层声明表」——
 * 功能包不该声称自己拥有 `iot_device`。
 */
import { registerDescriptors, type ModelDescriptor } from '@zjarlin/grm-db/backend'

/** `iot_device` 里设备状态统计用到的四列（`information_schema` 实测 33 列里的四列）。 */
export const IotDeviceStatusRecord: ModelDescriptor = {
  name: 'IotDeviceStatusRecord',
  tableName: 'iot_device',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    tenantId: { type: 'bigint', name: 'tenant_id', nullable: true },
    deleted: { type: 'integer', name: 'deleted', nullable: false },
    deviceStatus: { type: 'varchar', name: 'device_status', nullable: true },
  },
}

registerDescriptors([IotDeviceStatusRecord])

/**
 * `GET /iot/home/statusCount` 的响应。
 *
 * **键序固定**（实测 `xxd` 逐字节）：`total, state0, state1, state2, state3, state4`
 * —— 这个形状推不出「字母序」也推不出「声明序」，它来自 Kotlin
 * `DeviceStatusCountView` 的构造器参数序（`total, unknownCount, onlineCount,
 * offlineCount, heartbeatLostCount, dataAbnormalCount`），而 Jackson 在那个 DTO 上
 * **没有**开字母序（与 `FaultAlarmStatisticsView` 相反，那边开了）。
 *
 * 值全是**十进制字符串**（`Long` 字段的统一序列化）。
 *
 * 六个键的语义（Kotlin `IotStatsServiceImpl.getDeviceStatusCount()`）：
 *
 * | 键 | 语义 |
 * | --- | --- |
 * | `total` | 本租户 `deleted <> 1` 的设备数 |
 * | `state0` | **未知**（既不是四态之一的那些，含 `NULL` / `on` / `online` / 任意脏值） |
 * | `state1` | `device_status = 'ONLINE'` |
 * | `state2` | `device_status = 'OFFLINE'` |
 * | `state3` | `device_status = 'HEARTBEAT_LOST'` |
 * | `state4` | `device_status = 'DATA_ABNORMAL'` |
 *
 * `state0` 是**减出来的**（`total - 四态之和`，负数夹到 0），不是「第四种状态」——
 * 所以六项满足 `total = state0 + state1 + state2 + state3 + state4` 恒成立，
 * 这与故障告警那份统计（分项之和 ≠ total）**相反**，两边都照抄。
 */
export interface DeviceStatusCountView {
  readonly total: string
  readonly state0: string
  readonly state1: string
  readonly state2: string
  readonly state3: string
  readonly state4: string
}
