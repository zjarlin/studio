import { describe, expect, it } from 'vitest'
import type { ModelCommand } from '@generated/openapi/models'

import { applyModelTableName, databaseIdentifierToPascalCase, modelEntityQualifiedName } from './model-identity'

describe('model identity', () => {
  it('derives Kotlin type names from database identifiers', () => {
    expect(databaseIdentifierToPascalCase('iot_fault_alarm')).toBe('IotFaultAlarm')
    expect(databaseIdentifierToPascalCase('HTTP_event2_log')).toBe('HttpEvent2Log')
  })

  it('updates a new model conventional identity from its table name', () => {
    const result = applyModelTableName(model(), 'device_alarm')

    expect(result).toMatchObject({
      tableName: 'device_alarm',
      className: 'DeviceAlarm',
      modelCode: 'deviceAlarm',
      routeConfig: {
        className: 'DeviceAlarm',
        modelCode: 'deviceAlarm',
        qualifiedName: 'example.alarm.generated.entity.DeviceAlarm',
        path: '/device-alarm',
      },
    })
  })

  it('keeps persisted symbols and custom paths stable while deriving the Kotlin type', () => {
    const current = model({
      id: 7,
      modelCode: 'alarmRecord',
      routeConfig: { ...model().routeConfig!, path: '/alarms' },
    })

    const result = applyModelTableName(current, 'device_alarm')

    expect(result.modelCode).toBe('alarmRecord')
    expect(result.className).toBe('DeviceAlarm')
    expect(result.routeConfig).toMatchObject({ modelCode: 'alarmRecord', path: '/alarms' })
  })

  it('builds the generated entity qualified name used by route metadata', () => {
    expect(modelEntityQualifiedName(model())).toBe('example.alarm.generated.entity.NewModel')
  })
})

function model(patch: Partial<ModelCommand> = {}): ModelCommand {
  return {
    featureId: 1,
    modelCode: 'newModel',
    name: '新模型',
    packageName: 'example.alarm',
    className: 'NewModel',
    tableName: 'new_model',
    modelType: 'ENTITY',
    status: 1,
    version: 1,
    fields: [],
    queries: [],
    relations: [],
    routeConfig: {
      packageName: 'example.alarm',
      qualifiedName: 'example.alarm.generated.entity.NewModel',
      className: 'NewModel',
      modelCode: 'newModel',
      path: '/new-model',
      aliasPaths: [],
      fetchPaths: [],
      excludePaths: [],
      enabledOperations: [],
      properties: [],
      queryFields: [],
      defaultOrders: [],
      customOperations: [],
      dtoSchemas: [],
      agentExposure: { operations: {} },
    },
    ...patch,
  }
}
