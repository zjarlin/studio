import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { DISPLAY_TEXT_PROMPT } from './display-text'
import { useDisplayTextMode } from './display-text-mode'

const api = vi.hoisted(() => ({
  apply: vi.fn(),
  context: vi.fn(),
}))

vi.mock('@generated/openapi/client', () => ({
  applyWorkspaceDisplayText: api.apply,
  getWorkspaceDisplayTextContext: api.context,
}))

vi.mock('@/lib/application-client', () => ({
  applicationRequestOptions: vi.fn().mockResolvedValue({ baseUrl: '/application-api' }),
}))

beforeEach(() => {
  api.apply.mockReset()
  api.context.mockReset()
})

describe('useDisplayTextMode', () => {
  it('loads a stable workspace context and resets after applying its patch', async () => {
    const setDraft = vi.fn()
    api.context.mockResolvedValue({ code: 0, msg: '', data: context(2) })
    api.apply.mockResolvedValue({ code: 0, msg: '', data: 2 })
    const { result } = renderHook(() => useDisplayTextMode(setDraft))

    await act(() => result.current.changeMode('display-text'))
    expect(result.current.mode).toBe('display-text')
    expect(result.current.context?.revision).toBe('revision-1')
    expect(setDraft).toHaveBeenCalledWith(DISPLAY_TEXT_PROMPT)

    await act(() => result.current.apply({
      tableId: 'metadata.display-text:workspace',
      revision: 'revision-1',
      patches: [],
      questions: [],
    }))
    expect(result.current.mode).toBe('auto')
    expect(result.current.context).toBeUndefined()
    expect(result.current.notice).toContain('已应用 2 项')
  })

  it('stays in automatic mode when no untranslated display text remains', async () => {
    const setDraft = vi.fn()
    api.context.mockResolvedValue({ code: 0, msg: '', data: context(0) })
    const { result } = renderHook(() => useDisplayTextMode(setDraft))

    await act(() => result.current.changeMode('display-text'))
    expect(result.current.mode).toBe('auto')
    expect(result.current.notice).toContain('无需处理')
    expect(setDraft).toHaveBeenCalledWith('')
  })
})

function context(rowCount: number) {
  return {
    tableId: 'metadata.display-text:workspace',
    revision: 'revision-1',
    targetColumnKey: 'value',
    rowIdentityKey: 'targetKey',
    context: { metadataScope: 'workspace' },
    operations: ['translate'],
    columns: [],
    rows: Array.from({ length: rowCount }, (_, index) => ({
      rowKey: `model/1/field/${index}/label`,
      values: { targetKey: `field/${index}/label`, context: '字段注释', value: 'Title' },
    })),
    selection: { rowKeys: [], filteredRowCount: rowCount },
  }
}
