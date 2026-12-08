/**
 * `CONTRACT:powerFaultPredictionApplication` 的契约操作注册。
 *
 * 注册发生在模块求值期：宿主 `import '@zjarlin/iot-prediction-ui/operations'`
 * 之后，`ContractOperationController` 才能按契约里的路径装配这两条 PUT。
 */
import { registerContractOperation } from '@zjarlin/system-api/backend'
import {
  processPowerFaultPrediction,
  startPowerFaultPrediction,
} from './service/power-fault-prediction-operation.ts'

/** 冻结契约键。 */
export const POWER_FAULT_PREDICTION_APPLICATION_CONTRACT =
  'CONTRACT:powerFaultPredictionApplication'

/** 完成故障预警处理。 */
export const PROCESS_OPERATION = 'process'

/** 开始处理故障预警。 */
export const START_PROCESSING_OPERATION = 'startProcessing'

registerContractOperation(
  POWER_FAULT_PREDICTION_APPLICATION_CONTRACT,
  PROCESS_OPERATION,
  processPowerFaultPrediction,
)
registerContractOperation(
  POWER_FAULT_PREDICTION_APPLICATION_CONTRACT,
  START_PROCESSING_OPERATION,
  startPowerFaultPrediction,
)
