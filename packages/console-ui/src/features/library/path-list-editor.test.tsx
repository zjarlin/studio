import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState, type ButtonHTMLAttributes } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { PathListEditor } from './path-list-editor'

const names: Record<string, string> = {
  'studio.library.dto.path.create': '新增排除路径',
  'studio.library.dto.path.delete': '删除排除路径',
}

vi.mock('@/components/composed/catalog-action/catalog-icon-action', () => ({
  CatalogIconAction: ({ elementKey, variant: _variant, ...props }: {
    elementKey: string
    variant?: string
  } & ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{names[elementKey]}</button>,
}))

afterEach(cleanup)

describe('PathListEditor', () => {
  it('adds, edits and removes excluded property paths', () => {
    render(<Host />)

    fireEvent.click(screen.getByRole('button', { name: '新增排除路径' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'DTO 排除路径' }), { target: { value: 'owner.password' } })
    expect(screen.getByTestId('paths')).toHaveTextContent('["owner.password"]')

    fireEvent.click(screen.getByRole('button', { name: '删除排除路径' }))
    expect(screen.getByTestId('paths')).toHaveTextContent('[]')
  })
})

function Host() {
  const [paths, setPaths] = useState<string[]>([])
  return <><PathListEditor disabled={false} onChange={setPaths} paths={paths} /><output data-testid="paths">{JSON.stringify(paths)}</output></>
}
