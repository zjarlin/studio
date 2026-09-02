import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { StructuredOutputAction } from './structured-output-action'

const api = vi.hoisted(() => ({ generate: vi.fn() }))

vi.mock('./commands', async (importOriginal) => {
  const original = await importOriginal<typeof import('./commands')>()
  return { ...original, generateStructuredOutput: api.generate }
})

beforeEach(() => api.generate.mockReset())

describe('StructuredOutputAction', () => {
  it('generates a schema-backed result for the current row', async () => {
    api.generate.mockResolvedValue({ name: 'ENABLED', type: 'INT', value: '1', description: '开启状态' })
    const onGenerated = vi.fn()
    render(<StructuredOutputAction agentCode="constantItemCompletion" input={{ value: '1' }} onError={vi.fn()} onGenerated={onGenerated} />)

    fireEvent.click(screen.getByRole('button', { name: 'AI 补全' }))

    await waitFor(() => expect(onGenerated).toHaveBeenCalledWith(expect.objectContaining({ name: 'ENABLED' })))
    expect(api.generate).toHaveBeenCalledWith('constantItemCompletion', { value: '1' })
  })
})
