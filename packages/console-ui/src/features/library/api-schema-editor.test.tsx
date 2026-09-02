import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState, type ButtonHTMLAttributes } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ApiSchema } from '@generated/openapi/models'

import { ApiSchemaEditor } from './api-schema-editor'

const actionNames: Record<string, string> = {
  'studio.library.schema.property.create': '新增 Schema 属性',
  'studio.library.schema.property.delete': '删除 Schema 属性',
  'studio.library.schema.variant.create': '新增联合类型',
  'studio.library.schema.variant.delete': '删除联合类型',
}

vi.mock('@/components/composed/catalog-action/catalog-icon-action', () => ({
  CatalogIconAction: ({ elementKey, variant: _variant, ...props }: {
    elementKey: string
    variant?: string
  } & ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{actionNames[elementKey]}</button>,
}))

afterEach(cleanup)

describe('ApiSchemaEditor', () => {
  it('edits recursive object properties and keeps required names aligned', () => {
    render(<ObjectHost />)

    fireEvent.click(screen.getByRole('button', { name: '新增 Schema 属性' }))
    const name = screen.getByLabelText('Schema 属性名')
    fireEvent.change(name, { target: { value: 'tags' } })
    fireEvent.blur(name)
    fireEvent.click(screen.getByRole('checkbox', { name: 'tags 必填' }))

    expect(screen.getByTestId('schema-value')).toHaveTextContent('"tags"')
    expect(screen.getByTestId('schema-value')).toHaveTextContent('"required":["tags"]')
  })

  it('renders nested array item schemas without JSON text input', () => {
    render(<ApiSchemaEditor disabled={false} onChange={vi.fn()} value={{ type: 'array', items: { type: 'object', properties: {}, required: [] } }} />)

    expect(screen.getByText('元素类型')).toBeInTheDocument()
    expect(screen.getByText('对象属性')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /JSON/i })).not.toBeInTheDocument()
  })
})

function ObjectHost() {
  const [value, setValue] = useState<ApiSchema>({ type: 'object', properties: {}, required: [] })
  return <><ApiSchemaEditor disabled={false} onChange={setValue} value={value} /><output data-testid="schema-value">{JSON.stringify(value)}</output></>
}
