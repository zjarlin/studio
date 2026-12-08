import { describe, expect, test } from 'bun:test'
import {
  contractOperationHandlerOf,
  registeredContractOperationKeys,
} from '@zjarlin/system-api/backend'
import {
  POWER_FAULT_PREDICTION_APPLICATION_CONTRACT,
  PROCESS_OPERATION,
  START_PROCESSING_OPERATION,
  processPowerFaultPrediction,
  startPowerFaultPrediction,
} from '../backend/index.ts'
import {
  POWER_FAULT_PREDICTION_APPLICATION_CONTRACT as OPERATIONS_CONTRACT,
  PROCESS_OPERATION as OPERATIONS_PROCESS,
  START_PROCESSING_OPERATION as OPERATIONS_START,
} from '../backend/operations.ts'

describe('powerFaultPredictionApplication 操作注册', () => {
  test('契约键与操作码逐字冻结', () => {
    expect(POWER_FAULT_PREDICTION_APPLICATION_CONTRACT)
      .toBe('CONTRACT:powerFaultPredictionApplication')
    expect(PROCESS_OPERATION).toBe('process')
    expect(START_PROCESSING_OPERATION).toBe('startProcessing')
    expect(OPERATIONS_CONTRACT).toBe(POWER_FAULT_PREDICTION_APPLICATION_CONTRACT)
    expect(OPERATIONS_PROCESS).toBe(PROCESS_OPERATION)
    expect(OPERATIONS_START).toBe(START_PROCESSING_OPERATION)
  })

  test('两条操作都进入注册表，且指向导出的同一个内核', () => {
    const keys = registeredContractOperationKeys()
    expect(keys).toContain('CONTRACT:powerFaultPredictionApplication#process')
    expect(keys).toContain('CONTRACT:powerFaultPredictionApplication#startProcessing')
    expect(contractOperationHandlerOf(
      POWER_FAULT_PREDICTION_APPLICATION_CONTRACT,
      PROCESS_OPERATION,
    )).toBe(processPowerFaultPrediction)
    expect(contractOperationHandlerOf(
      POWER_FAULT_PREDICTION_APPLICATION_CONTRACT,
      START_PROCESSING_OPERATION,
    )).toBe(startPowerFaultPrediction)
  })
})
