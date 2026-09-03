import { fireEvent, render, screen } from '@testing-library/react'
import { useState, type ButtonHTMLAttributes } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { QueryCommand } from '@generated/openapi/models'

import { QueryEditor } from './query-editor'

vi.mock('@/components/composed/catalog-action/catalog-icon-action', () => ({
  CatalogIconAction: ({ elementKey, variant: _variant, ...props }: {
    elementKey: string
    variant?: string
  } & ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{elementKey}</button>,
}))

describe('QueryEditor', () => {
  it('reorders query groups while renumbering their order', () => {
    render(<Host />)

    fireEvent.click(screen.getAllByRole('button', { name: '下移查询' })[0]!)

    expect(screen.getByTestId('queries')).toHaveTextContent('second:1,first:2')
  })
})

function Host() {
  const [queries, setQueries] = useState<QueryCommand[]>([
    { orderNo: 1, queryCode: 'first', label: '第一个', logic: 'AND', items: [] },
    { orderNo: 2, queryCode: 'second', label: '第二个', logic: 'AND', items: [] },
  ])
  return <><QueryEditor editable fields={[{ orderNo: 1, fieldCode: 'status', label: '状态', kotlinType: 'String', dbColumn: 'status' }]} onChange={setQueries} queries={queries} /><output data-testid="queries">{queries.map((query) => `${query.queryCode}:${query.orderNo}`).join(',')}</output></>
}
