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
 * 六个键的语义（2026-12-07 起改为运行时口径，见 `service/runtime-status.ts`）：
 *
 * | 键 | 语义 |
 * | --- | --- |
 * | `total` | 本租户 `deleted <> 1` 的设备数 |
 * | `state0` | 未启用采集（无装配状态 / `enabled=false` / 没配连接） |
 * | `state1` | 正常（连接 RUNNING，最新点位无异常） |
 * | `state2` | 真离线（连接 STALE 或明确故障态） |
 * | `state3` | 心跳丢失（连接 WAITING / next_poll_at 落后 / 尚无采样） |
 * | `state4` | 数据异常（最新快照有 `quality != 'OK'` 或 error） |
 *
 * 旧口径的 `state0` 是**减出来的**未知档，现在改成直接分类；六项仍满足
 * `total = state0 + state1 + state2 + state3 + state4`。
 */
export interface DeviceStatusCountView {
  readonly total: string
  readonly state0: string
  readonly state1: string
  readonly state2: string
  readonly state3: string
  readonly state4: string
}
