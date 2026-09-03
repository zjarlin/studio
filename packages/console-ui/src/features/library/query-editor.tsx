import type {
  ModelCommand,
  QueryCommand,
  QueryCommandLogic,
  QueryConditionCommand,
  QueryConditionCommandOperator,
} from '@generated/openapi/models'
import { ArrowDown, ArrowUp } from 'lucide-react'
import {
  QueryCommandLogic as QueryLogics,
  QueryConditionCommandOperator as QueryOperators,
  QueryConditionCommandValueType as QueryValueTypes,
} from '@generated/openapi/models'

import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { DataTable } from '@/components/composed/data-table/data-table'
import { Disclosure } from '@/components/composed/disclosure/disclosure'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Button } from '@platform/ui/components/generated/shadcn/button'

import { applyQueryLogic, applyQueryOperator } from './query-rules'
import { modelProperties } from './entity-property-names'

const QUERY_OPERATORS = [
  { value: QueryOperators.EQ, label: '等于' },
  { value: QueryOperators.NE, label: '不等于' },
  { value: QueryOperators.LIKE, label: '包含' },
  { value: QueryOperators.STARTS_WITH, label: '前缀匹配' },
  { value: QueryOperators.ENDS_WITH, label: '后缀匹配' },
  { value: QueryOperators.GT, label: '大于' },
  { value: QueryOperators.GE, label: '大于等于' },
  { value: QueryOperators.LT, label: '小于' },
  { value: QueryOperators.LE, label: '小于等于' },
  { value: QueryOperators.IN, label: '多值匹配' },
  { value: QueryOperators.NOT_IN, label: '排除多值' },
  { value: QueryOperators.BETWEEN, label: '双参数区间' },
  { value: QueryOperators.TIME_RANGE, label: '时间范围数组' },
  { value: QueryOperators.NULL_STATE, label: '空值状态' },
  { value: QueryOperators.ZERO_STATE, label: '零值状态' },
]

export function QueryEditor({ editable, model, models = [], queries, onChange }: Readonly<{
  editable: boolean
  model: ModelCommand
  models?: ModelCommand[]
  queries: QueryCommand[]
  onChange: (queries: QueryCommand[]) => void
}>) {
  const properties = modelProperties(model, models)
  const fieldCode = properties[0]?.code ?? ''

  function updateQuery(index: number, patch: Partial<QueryCommand>) {
    onChange(normalizeQueries(queries.map((query, queryIndex) => queryIndex === index ? { ...query, ...patch } : query)))
  }

  function updateCondition(queryIndex: number, conditionIndex: number, patch: Partial<QueryConditionCommand>) {
    const query = queries[queryIndex]
    if (!query) return
    updateQuery(queryIndex, {
      items: (query.items ?? []).map((condition, index) => index === conditionIndex ? { ...condition, ...patch } : condition),
    })
  }

  function updateConditionField(queryIndex: number, conditionIndex: number, fieldCode: string) {
    const condition = queries[queryIndex]?.items?.[conditionIndex]
    if (!condition) return
    const field = properties.find((candidate) => candidate.code === fieldCode)
    updateCondition(queryIndex, conditionIndex, {
      fieldCode,
      valueType: applyQueryOperator(condition, condition.operator, field?.kotlinType ?? '').valueType,
    })
  }

  function updateConditionOperator(queryIndex: number, conditionIndex: number, operator: QueryConditionCommandOperator) {
    const condition = queries[queryIndex]?.items?.[conditionIndex]
    if (!condition) return
    const field = properties.find((candidate) => candidate.code === condition.fieldCode)
    updateCondition(queryIndex, conditionIndex, applyQueryOperator(condition, operator, field?.kotlinType ?? ''))
  }

  function moveQuery(index: number, offset: -1 | 1) {
    const nextIndex = index + offset
    if (nextIndex < 0 || nextIndex >= queries.length) return
    onChange(normalizeQueries(reorder(queries, index, nextIndex)))
  }

  function moveCondition(queryIndex: number, conditionIndex: number, offset: -1 | 1) {
    const query = queries[queryIndex]
    const items = query?.items ?? []
    const nextIndex = conditionIndex + offset
    if (!query || nextIndex < 0 || nextIndex >= items.length) return
    updateQuery(queryIndex, { items: reorder(items, conditionIndex, nextIndex) })
  }

  return (
    <section className="query-editor">
      <header className="resource-section-heading">
        <strong>查询</strong>
        {editable && <CatalogIconAction elementKey="studio.library.query.create" onClick={() => onChange(normalizeQueries([...queries, createQuery(queries.length, fieldCode)]))} />}
      </header>
      {queries.map((query, queryIndex) => (
        <section className="query-definition" key={query.id ?? `${query.queryCode}:${queryIndex}`}>
          <DataTable ariaLabel="查询定义" columns={[{ key: 'queryCode', header: '代码', cell: (_, row) => <Input aria-label="查询代码" disabled={!editable} onChange={(event) => updateQuery(row.__index, { queryCode: event.target.value })} required value={row.queryCode} /> }, { key: 'label', header: '名称', cell: (_, row) => <Input aria-label="查询名称" disabled={!editable} onChange={(event) => updateQuery(row.__index, { label: event.target.value })} required value={row.label} /> }, { key: 'logic', header: '组合逻辑', cell: (_, row) => <SelectField ariaLabel="查询组合逻辑" disabled={!editable} onChange={(value) => updateQuery(row.__index, applyQueryLogic(row, value as QueryCommandLogic))} options={Object.values(QueryLogics).map((logic) => ({ value: logic, label: logic === QueryLogics.AND ? '全部满足' : '任一匹配' }))} value={row.logic ?? QueryLogics.AND} /> }, { key: 'items', header: '条件', cell: (_, row) => <span>{row.items?.length ?? 0} 个条件</span> }, { key: 'id', header: '操作', cell: () => editable ? <div className="table-cell-actions"><Button aria-label="上移查询" disabled={queryIndex === 0} onClick={() => moveQuery(queryIndex, -1)} size="icon-sm" title="上移查询" type="button" variant="ghost"><ArrowUp /></Button><Button aria-label="下移查询" disabled={queryIndex === queries.length - 1} onClick={() => moveQuery(queryIndex, 1)} size="icon-sm" title="下移查询" type="button" variant="ghost"><ArrowDown /></Button><CatalogIconAction elementKey="studio.library.query.delete" onClick={() => onChange(normalizeQueries(queries.filter((_, index) => index !== queryIndex)))} variant="destructive" /></div> : null }]} data={[{ ...query, __index: queryIndex }]} emptyText="尚未配置查询" getRowId={(row) => String(row.id ?? row.__index)} />
          <Disclosure defaultOpen label="查询条件">
            <div className="resource-section-heading">
              <span>按字段、操作符和参数名生成查询参数。</span>
              {editable && <CatalogIconAction disabled={!properties.length} elementKey="studio.library.query.condition.create" onClick={() => updateQuery(queryIndex, { items: [...(query.items ?? []), createCondition(query.items?.length ?? 0, fieldCode)] })} />}
            </div>
          <DataTable ariaLabel={`${query.label} 查询条件`} columns={[{ key: 'fieldCode', header: '字段', cell: (_, condition) => <SelectField ariaLabel="查询字段" disabled={!editable} onChange={(value) => updateConditionField(queryIndex, condition.__index, value)} options={[...properties.map((property) => ({ value: property.code, label: `${property.label} (${property.code})` })), ...(!properties.some((property) => property.code === condition.fieldCode) ? [{ value: condition.fieldCode, label: condition.fieldCode || '未选择字段' }] : [])]} value={condition.fieldCode} /> }, { key: 'operator', header: '操作符', cell: (_, condition) => <SelectField ariaLabel="查询操作符" disabled={!editable || query.logic === QueryLogics.OR} onChange={(value) => updateConditionOperator(queryIndex, condition.__index, value as QueryConditionCommandOperator)} options={QUERY_OPERATORS} value={condition.operator} /> }, { key: 'paramName', header: '参数名', cell: (_, condition) => <Input aria-label="查询参数名" disabled={!editable || query.logic === QueryLogics.OR} onChange={(event) => updateCondition(queryIndex, condition.__index, { paramName: event.target.value || null })} value={query.logic === QueryLogics.OR ? 'keyword' : (condition.paramName ?? '')} /> }, { key: 'valueType', header: '值类型' }, { key: 'id', header: '操作', cell: (_, condition) => editable ? <div className="table-cell-actions"><Button aria-label="上移条件" disabled={condition.__index === 0} onClick={() => moveCondition(queryIndex, condition.__index, -1)} size="icon-sm" title="上移条件" type="button" variant="ghost"><ArrowUp /></Button><Button aria-label="下移条件" disabled={condition.__index === (query.items ?? []).length - 1} onClick={() => moveCondition(queryIndex, condition.__index, 1)} size="icon-sm" title="下移条件" type="button" variant="ghost"><ArrowDown /></Button><CatalogIconAction elementKey="studio.library.query.condition.delete" onClick={() => updateQuery(queryIndex, { items: (query.items ?? []).filter((_, index) => index !== condition.__index) })} variant="destructive" /></div> : null }]} data={(query.items ?? []).map((condition, __index) => ({ ...condition, __index }))} emptyText="尚未配置查询条件" getRowId={(condition) => String(condition.id ?? condition.__index)} />
          </Disclosure>
        </section>
      ))}
      {!queries.length && <div className="resource-empty">尚未配置查询</div>}
    </section>
  )
}

function createQuery(index: number, fieldCode: string): QueryCommand {
  return {
    orderNo: index + 1,
    queryCode: `query${index + 1}`,
    label: `查询 ${index + 1}`,
    logic: QueryLogics.AND,
    items: fieldCode ? [createCondition(0, fieldCode)] : [],
  }
}

function createCondition(index: number, fieldCode: string): QueryConditionCommand {
  return {
    orderNo: index + 1,
    fieldCode,
    operator: QueryOperators.EQ,
    valueType: QueryValueTypes.SINGLE,
    paramName: fieldCode || null,
  }
}

function normalizeQueries(queries: QueryCommand[]): QueryCommand[] {
  return queries.map((query, queryIndex) => ({
    ...query,
    orderNo: queryIndex + 1,
    items: (query.items ?? []).map((condition, conditionIndex) => ({ ...condition, orderNo: conditionIndex + 1 })),
  }))
}

function reorder<T>(items: T[], from: number, to: number): T[] {
  const next = [...items]
  const [item] = next.splice(from, 1)
  if (item === undefined) return items
  next.splice(to, 0, item)
  return next
}
