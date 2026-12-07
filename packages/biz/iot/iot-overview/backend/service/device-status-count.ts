/**
 * `GET /iot/home/statusCount`：本租户设备的五态计数（运行时口径）。
 *
 * 旧实现按 `iot_device.device_status` 的四个精确字符串分组，那个字段既不随采集
 * 启停更新，也混着 `on` / `online` / NULL 等脏值 —— 「在线」不代表连得上，更不代表
 * 采得到。现在统一走 {@link countRuntimeStatuses}：装配是否启用、连接是否真在轮询、
 * 最新快照有没有异常点位，全部来自采集运行时表。
 *
 * 响应键仍为 `total, state0..state4`（契约 DTO 不改形），但语义改为：
 * state0 未启用采集、state1 正常、state2 真离线、state3 心跳丢失、state4 数据异常。
 */
import { visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  operationActorIdOf,
  type ContractOperationDb,
  type ContractOperationHandler,
} from '@zjarlin/system-api/backend'
import type { DeviceStatusCountView } from '../model/device-status-model.ts'
import { countRuntimeStatuses } from './runtime-status.ts'

export const deviceStatusCount: ContractOperationHandler = async (
  db: ContractOperationDb,
  context: HttpContext,
  _body: Readonly<Record<string, unknown>>,
) => {
  // 契约里这条是 authenticated: true：匿名要 401，不能查全库后回一份数字。
  operationActorIdOf(context)
  const tenantId = visitTenantIdOf(context)
  const view: DeviceStatusCountView = await countRuntimeStatuses(db, tenantId)
  return view
}
