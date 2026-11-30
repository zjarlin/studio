/**
 * 「IoT 概览」的契约操作内核**注册入口**（`exports["./operations"]`）。
 *
 * 与 `iot-alert/backend/operations.ts` 同一处置：宿主对 `./operations` 做副作用
 * import，模块求值期完成注册。理由见那边的文件头。
 */
import { registerContractOperation } from '@zjarlin/system-api/backend'
import { deviceStatusCount } from './service/device-status-count.ts'

/** 契约键与操作码（`R__lowcode_runtime_contract_lib_biz_iot.sql` 里那一行）。 */
export const HOME_STATS_CONTRACT = 'CONTRACT:iotHomeStats'
export const DEVICE_STATUS_COUNT_OPERATION = 'getDeviceStatusCount'

registerContractOperation(HOME_STATS_CONTRACT, DEVICE_STATUS_COUNT_OPERATION, deviceStatusCount)
