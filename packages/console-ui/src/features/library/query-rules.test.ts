import { describe, expect, it } from 'vitest'
import type { QueryCommand, QueryConditionCommand } from '@generated/openapi/models'

import { applyQueryLogic, applyQueryOperator, queryValueType, synchronizeQueryFieldCode, synchronizeQueryFieldType } from './query-rules'

describe('query rules', () => {
  it('derives range value types from the operator and Kotlin type', () => {
    expect(queryValueType('IN', 'kotlin.String')).toBe('MULTIPLE')
    expect(queryValueType('BETWEEN', 'kotlin.Int')).toBe('RANGE')
    expect(queryValueType('BETWEEN', 'kotlin.Long?')).toBe('RANGE')
    expect(queryValueType('TIME_RANGE', 'kotlin.LocalDate')).toBe('DATE_RANGE')
    expect(queryValueType('TIME_RANGE', 'kotlin.LocalDateTime')).toBe('DATETIME_RANGE')
    expect(queryValueType('EQ', 'kotlin.LocalDate')).toBe('SINGLE')
  })

  it('normalizes OR queries and operator changes', () => {
    const query: QueryCommand = { orderNo: 1, queryCode: 'search', label: '搜索', logic: 'AND', items: [condition()] }
    const orQuery = applyQueryLogic(query, 'OR')
    expect(orQuery.items).toMatchObject([{ operator: 'LIKE', valueType: 'SINGLE', paramName: 'keyword' }])
    expect(applyQueryOperator(condition(), 'BETWEEN', 'kotlin.Long')).toMatchObject({ operator: 'BETWEEN', valueType: 'RANGE' })
  })

  it('keeps query references aligned when a field changes', () => {
    const queries = [{ orderNo: 1, queryCode: 'search', label: '搜索', items: [condition(), { ...condition(), fieldCode: 'other' }] }]
    const renamed = synchronizeQueryFieldCode(queries, 'createdAt', 'publishedAt')
    const typed = synchronizeQueryFieldType(renamed, 'publishedAt', 'kotlin.LocalDate')

    expect(typed[0]?.items).toMatchObject([
      { fieldCode: 'publishedAt', valueType: 'SINGLE' },
      { fieldCode: 'other', valueType: 'SINGLE' },
    ])
  })
})

function condition(): QueryConditionCommand {
  return { orderNo: 1, fieldCode: 'createdAt', operator: 'EQ', valueType: 'SINGLE', paramName: 'createdAt' }
}
