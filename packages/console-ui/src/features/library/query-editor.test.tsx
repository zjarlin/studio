import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState, type ButtonHTMLAttributes } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ModelCommand, QueryCommand } from '@generated/openapi/models'

import { QueryEditor } from './query-editor'
import { modelPropertyNames } from './entity-property-names'

vi.mock('@/components/composed/catalog-action/catalog-icon-action', () => ({
  CatalogIconAction: ({ elementKey, variant: _variant, ...props }: {
    elementKey: string
    variant?: string
  } & ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{elementKey}</button>,
}))

describe('QueryEditor', () => {
  afterEach(cleanup)

  it('reorders query groups while renumbering their order', () => {
    render(<Host />)

    fireEvent.click(screen.getAllByRole('button', { name: '下移查询' })[0]!)

    expect(screen.getByTestId('queries')).toHaveTextContent('second:1,first:2')
  })

  it('offers inherited properties and keeps OR condition metadata readonly', () => {
    render(<ConditionHost logic="OR" />)

    expect(modelPropertyNames(model)).toContain('id')
    screen.getAllByRole('combobox', { name: '查询操作符' }).forEach((control) => expect(control).toBeDisabled())
    screen.getAllByRole('textbox', { name: '查询参数名' }).forEach((control) => expect(control).toBeDisabled())
  })

  it('reorders conditions while renumbering their order', () => {
    render(<ConditionHost logic="AND" />)

    fireEvent.click(screen.getAllByRole('button', { name: '下移条件' })[0]!)
    expect(screen.getByTestId('conditions')).toHaveTextContent('name:1,status:2')
  })
})

function Host() {
  const [queries, setQueries] = useState<QueryCommand[]>([
    { orderNo: 1, queryCode: 'first', label: '第一个', logic: 'AND', items: [] },
    { orderNo: 2, queryCode: 'second', label: '第二个', logic: 'AND', items: [] },
  ])
  return <><QueryEditor editable model={model} onChange={setQueries} queries={queries} /><output data-testid="queries">{queries.map((query) => `${query.queryCode}:${query.orderNo}`).join(',')}</output></>
}

const model: ModelCommand = {
  featureId: 1,
  modelCode: 'order',
  name: '订单',
  className: 'Order',
  tableName: 'order',
  fields: [{ orderNo: 1, fieldCode: 'status', label: '状态', kotlinType: 'String', dbColumn: 'status' }],
}

function ConditionHost({ logic }: Readonly<{ logic: 'AND' | 'OR' }>) {
  const [queries, setQueries] = useState<QueryCommand[]>([{
    orderNo: 1,
    queryCode: 'search',
    label: '搜索',
    logic,
    items: [
      { orderNo: 1, fieldCode: 'status', operator: logic === 'OR' ? 'LIKE' : 'EQ', valueType: 'SINGLE', paramName: logic === 'OR' ? 'keyword' : 'status' },
      { orderNo: 2, fieldCode: 'name', operator: logic === 'OR' ? 'LIKE' : 'EQ', valueType: 'SINGLE', paramName: logic === 'OR' ? 'keyword' : 'name' },
    ],
  }])
  return <><QueryEditor editable model={model} onChange={setQueries} queries={queries} /><output data-testid="conditions">{queries[0]?.items?.map((item) => `${item.fieldCode}:${item.orderNo}`).join(',')}</output></>
}
