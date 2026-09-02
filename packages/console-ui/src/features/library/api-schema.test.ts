import { describe, expect, it } from 'vitest'

import {
  apiSchemaForKind,
  apiSchemaKind,
  apiSchemaReferenceValue,
  buildApiSchemaTypeOptions,
  nextApiSchemaPropertyName,
  normalizeApiSchema,
} from './api-schema'

describe('api-schema', () => {
  it('maps every supported API type to its compact contract shape', () => {
    expect(apiSchemaForKind('long')).toEqual({ type: 'integer', format: 'int64' })
    expect(apiSchemaForKind('decimal')).toEqual({ type: 'number', format: 'decimal' })
    expect(apiSchemaForKind('date-time')).toEqual({ type: 'string', format: 'date-time' })
    expect(apiSchemaForKind('array')).toEqual({ type: 'array', items: { type: 'string' } })
    expect(apiSchemaKind(apiSchemaForKind('oneOf'))).toBe('oneOf')
  })

  it('normalizes nested object requirements and removes stale kind fields', () => {
    expect(normalizeApiSchema({
      type: 'object',
      format: 'stale',
      properties: { name: { type: 'string' } },
      required: ['name', 'missing'],
      items: { type: 'boolean' },
    })).toEqual({
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    })
  })

  it('builds entity and DTO references while excluding structures', () => {
    const options = buildApiSchemaTypeOptions(
      [{ featureId: 1, modelCode: 'order', name: '订单', className: 'Order', tableName: 'orders', modelType: 'ENTITY' }],
      [
        { featureId: 1, dtoCode: 'orderView', name: '订单视图', className: 'OrderView', kind: 'VIEW' },
        { featureId: 1, dtoCode: 'money', name: '金额', className: 'Money', kind: 'STRUCTURE' },
      ],
    )
    expect(options.map((option) => option.value)).toEqual(['entity:order', 'dto:orderView'])
    expect(apiSchemaReferenceValue(apiSchemaForKind('reference', options[1]))).toBe('dto:orderView')
  })

  it('chooses a collision-free property name', () => {
    expect(nextApiSchemaPropertyName({ field2: { type: 'string' }, field3: { type: 'string' } })).toBe('field4')
  })
})
