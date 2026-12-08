/**
 * IoT 故障预警功能包的后端半边。
 *
 * 本包目前只提供冻结契约 `CONTRACT:powerFaultPredictionApplication` 的两条状态流转
 * 内核。宿主要让端点真正出现，需要导入 `./operations` 这一副路径完成注册。
 */
export {
  POWER_FAULT_PREDICTION_APPLICATION_CONTRACT,
  PROCESS_OPERATION,
  START_PROCESSING_OPERATION,
} from './operations.ts'
export {
  processPowerFaultPrediction,
  startPowerFaultPrediction,
} from './service/power-fault-prediction-operation.ts'
export {
  POWER_FAULT_PREDICTION_RECORD,
  PowerFaultPredictionRecord,
} from './model/power-fault-prediction-model.ts'
