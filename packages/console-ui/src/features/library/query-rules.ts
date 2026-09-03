import type {
  QueryCommand,
  QueryCommandLogic,
  QueryConditionCommand,
  QueryConditionCommandOperator,
  QueryConditionCommandValueType,
} from '@generated/openapi/models'
import { QueryCommandLogic as QueryLogics, QueryConditionCommandOperator as QueryOperators, QueryConditionCommandValueType as QueryValueTypes } from '@generated/openapi/models'

const NUMBER_TYPES = new Set(['long', 'int', 'integer', 'double', 'bigdecimal', 'decimal'])

export function queryValueType(operator: QueryConditionCommandOperator | undefined, kotlinType: string): QueryConditionCommandValueType {
  if (operator === QueryOperators.IN || operator === QueryOperators.NOT_IN) return QueryValueTypes.MULTIPLE
  if (operator !== QueryOperators.BETWEEN && operator !== QueryOperators.TIME_RANGE) return QueryValueTypes.SINGLE
  const normalizedType = kotlinType.trim().replace(/\?$/, '').toLowerCase().split('.').at(-1) ?? ''
  if (normalizedType === 'localdate') return QueryValueTypes.DATE_RANGE
  if (normalizedType === 'localdatetime') return QueryValueTypes.DATETIME_RANGE
  return operator === QueryOperators.BETWEEN && NUMBER_TYPES.has(normalizedType) ? QueryValueTypes.RANGE : QueryValueTypes.SINGLE
}

export function applyQueryLogic(query: QueryCommand, logic: QueryCommandLogic): QueryCommand {
  if (logic === QueryLogics.AND) return { ...query, logic }
  return {
    ...query,
    logic,
    items: (query.items ?? []).map((item) => ({
      ...item,
      operator: QueryOperators.LIKE,
      valueType: QueryValueTypes.SINGLE,
      paramName: 'keyword',
    })),
  }
}

export function applyQueryOperator(condition: QueryConditionCommand, operator: QueryConditionCommandOperator, kotlinType: string): QueryConditionCommand {
  return { ...condition, operator, valueType: queryValueType(operator, kotlinType) }
}

export function synchronizeQueryFieldCode(queries: QueryCommand[], previousCode: string, nextCode: string): QueryCommand[] {
  return queries.map((query) => ({
    ...query,
    items: (query.items ?? []).map((condition) => condition.fieldCode === previousCode
      ? { ...condition, fieldCode: nextCode }
      : condition),
  }))
}

export function synchronizeQueryFieldType(queries: QueryCommand[], fieldCode: string, kotlinType: string): QueryCommand[] {
  return queries.map((query) => ({
    ...query,
    items: (query.items ?? []).map((condition) => condition.fieldCode === fieldCode
      ? { ...condition, valueType: queryValueType(condition.operator, kotlinType) }
      : condition),
  }))
}
