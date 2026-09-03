import { fireEvent, render, screen } from '@testing-library/react'
import { useState, type ButtonHTMLAttributes } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { ModelCommand, RelationCommand } from '@generated/openapi/models'

import { RelationEditor } from './relation-editor'

vi.mock('@/components/composed/catalog-action/catalog-icon-action', () => ({
  CatalogIconAction: ({ elementKey, variant: _variant, ...props }: {
    elementKey: string
    variant?: string
  } & ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{elementKey}</button>,
}))

describe('RelationEditor', () => {
  it('reorders relation groups while renumbering their order', () => {
    render(<Host />)

    fireEvent.click(screen.getAllByRole('button', { name: '下移关联' })[0]!)

    expect(screen.getByTestId('relations')).toHaveTextContent('second:1,first:2')
  })
})

function Host() {
  const [relations, setRelations] = useState<RelationCommand[]>([
    relation('first', 1),
    relation('second', 2),
  ])
  const model: ModelCommand = {
    featureId: 1,
    modelCode: 'order',
    name: '订单',
    packageName: 'example.order',
    className: 'Order',
    tableName: 'order',
  }
  return <><RelationEditor editable models={[model]} onChange={setRelations} relations={relations} /><output data-testid="relations">{relations.map((relation) => `${relation.relationCode}:${relation.orderNo}`).join(',')}</output></>
}

function relation(relationCode: string, orderNo: number): RelationCommand {
  return {
    orderNo,
    relationCode,
    label: relationCode,
    relationType: 'MANY_TO_ONE',
    targetModelId: 1,
    targetModelCode: 'order',
  }
}
