import { fireEvent, render, screen, within } from '@testing-library/react'
import { useState, type ButtonHTMLAttributes } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { ModelCommand, RouteCommand } from '@generated/openapi/models'

import { RouteEditor } from './route-editor'

vi.mock('@/components/composed/catalog-action/catalog-icon-action', () => ({
  CatalogIconAction: ({ elementKey, variant: _variant, ...props }: {
    elementKey: string
    variant?: string
  } & ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{elementKey}</button>,
}))

describe('RouteEditor', () => {
  it('keeps tree Agent exposure in sync with the tree toggle', () => {
    render(<Host />)

    fireEvent.click(screen.getByRole('checkbox', { name: 'Agent' }))
    expect(screen.getByTestId('route')).toHaveTextContent('"TREE":"AUTO"')

    const treeSection = screen.getByText('树结构').closest('section')
    if (!treeSection) throw new Error('树结构区块未渲染')
    fireEvent.click(within(treeSection).getByRole('checkbox', { name: '启用' }))
    expect(screen.getByTestId('route')).not.toHaveTextContent('"TREE"')
  })
})

function Host() {
  const [value, setValue] = useState<RouteCommand>({
    path: '/orders',
    className: 'Order',
    modelCode: 'order',
    tree: { parentIdProperty: 'parentId', childrenProperty: 'children', keywordProperty: 'name', sortProperty: null },
    agentExposure: { operations: {} },
  })
  const model: ModelCommand = {
    featureId: 1,
    modelCode: 'order',
    name: '订单',
    packageName: 'example.order',
    className: 'Order',
    tableName: 'order',
    fields: [],
  }
  return <><RouteEditor editable model={model} onChange={(next) => setValue(next)} route={value} /><output data-testid="route">{JSON.stringify(value)}</output></>
}
