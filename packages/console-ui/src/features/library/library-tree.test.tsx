import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { LibraryFeatureView, LibraryView } from '@generated/openapi/models'

import { LibraryTree } from './library-tree'

describe('LibraryTree', () => {
  it('renders the selected Library features as a tree and selects nodes', () => {
    const onFeatureSelect = vi.fn()
    const onLibrarySelect = vi.fn()
    const libraries = [
      { id: 1, displayName: '基础库', code: 'foundation' },
      { id: 2, displayName: '物联网', code: 'iot' },
    ] as Array<NonNullable<LibraryView>>
    const features = [
      { id: 11, libraryId: 1, parentId: null, name: '系统', featureCode: 'system' },
      { id: 12, libraryId: 1, parentId: 11, name: '字典', featureCode: 'system.dictionary' },
    ] as Array<NonNullable<LibraryFeatureView>>

    render(<LibraryTree features={features} libraries={libraries} onFeatureSelect={onFeatureSelect} onLibrarySelect={onLibrarySelect} selectedFeatureId={11} selectedLibraryId={1} />)

    expect(screen.getByRole('treeitem', { name: /基础库/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('treeitem', { name: /物联网/ })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('treeitem', { name: /系统/ })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('treeitem', { name: /字典/ })).toHaveAttribute('aria-level', '3')

    fireEvent.click(screen.getByRole('treeitem', { name: /字典/ }))
    fireEvent.click(screen.getByRole('treeitem', { name: /物联网/ }))
    expect(onFeatureSelect).toHaveBeenCalledWith(12)
    expect(onLibrarySelect).toHaveBeenCalledWith(2)
  })
})
