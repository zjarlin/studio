/**
 * 设备列表页右上角「告警」列用到的故障告警表描述符。
 *
 * `iot_fault_alarm` 在本仓被三个 biz 包各自登记：`iot-alert`（权威，业务读写）、
 * `iot-overview`（概览统计）、本包（列表批量总览）。biz 包之间不许互相依赖，
 * 所以这里按同一张表再登记一份，只声明列表要用到的列 —— 列名逐条照
 * `information_schema`（本机 wtest 实测有 `device_id` / `alarm_status` /
 * `alarm_level` / `tenant_id` / `deleted`）。
 *
 * 模块求值期 `registerDescriptors()`：service 构造（DI 解析）一定在某次 import 之后，
 * 不存在「调用顺序不对就查不到描述符」的窗口。
 */
import { registerDescriptors, type ModelDescriptor } from '@zjarlin/tgm-ext/backend'

export const DeviceListAlarm: ModelDescriptor = {
  name: 'DeviceListAlarm',
  tableName: 'iot_fault_alarm',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    tenantId: { type: 'bigint', name: 'tenant_id', nullable: true },
    deleted: { type: 'integer', name: 'deleted', nullable: true },
    deviceId: { type: 'bigint', name: 'device_id', nullable: true },
    alarmStatus: { type: 'varchar', name: 'alarm_status', nullable: true },
    alarmLevel: { type: 'varchar', name: 'alarm_level', nullable: true },
  },
}

registerDescriptors([DeviceListAlarm])
