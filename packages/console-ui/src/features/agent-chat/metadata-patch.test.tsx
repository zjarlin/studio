import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { MetadataPatchPart } from './metadata-patch'

afterEach(cleanup)

describe('MetadataPatchPart', () => {
  it('applies exact workspace display text patches after confirmation', async () => {
    const onApply = vi.fn().mockResolvedValue(2)
    render(<MetadataPatchPart data={patch()} onApply={onApply} />)

    fireEvent.click(screen.getByRole('button', { name: '应用中文化' }))
    fireEvent.click(await screen.findByRole('button', { name: '确认应用' }))

    await waitFor(() => expect(onApply).toHaveBeenCalledWith(patch()))
    expect(screen.getByText('已中文化 2 项展示文本')).toBeInTheDocument()
  })

  it('does not expose apply for non-workspace patches and blocks unresolved questions', () => {
    const ordinary = render(<MetadataPatchPart data={{ ...patch(), tableId: 'metadata.display-text:model:1' }} />)
    expect(ordinary.queryByRole('button', { name: '应用中文化' })).not.toBeInTheDocument()
    ordinary.unmount()

    render(<MetadataPatchPart data={{ ...patch(), questions: ['无法确认业务含义'] }} onApply={vi.fn()} />)
    expect(screen.getByRole('button', { name: '应用中文化' })).toBeDisabled()
    expect(screen.getByText('无法确认业务含义')).toBeInTheDocument()
  })

  it('blocks a stale patch after the server rejects it', async () => {
    const onApply = vi.fn().mockRejectedValue(new Error('元数据已变化，请重新检查'))
    render(<MetadataPatchPart data={patch()} onApply={onApply} />)

    fireEvent.click(screen.getByRole('button', { name: '应用中文化' }))
    fireEvent.click(await screen.findByRole('button', { name: '确认应用' }))

    expect(await screen.findByText('元数据已变化，请重新检查')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '应用中文化' })).toBeDisabled()
  })
})

function patch() {
  return {
    tableId: 'metadata.display-text:workspace',
    revision: 'revision-1',
    patches: [{
      rowKey: 'model/1/model/name',
      columnKey: 'value',
      expectedValue: 'Device',
      edits: [{ path: null, match: 'Device', replacement: '设备' }],
    }],
    questions: [],
    summary: '中文化展示文本',
  }
}
