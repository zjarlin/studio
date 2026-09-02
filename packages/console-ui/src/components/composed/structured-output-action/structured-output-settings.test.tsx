import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { StructuredOutputSettings } from './structured-output-settings'

const api = vi.hoisted(() => ({
  fetchModels: vi.fn(),
  fetchSettings: vi.fn(),
  saveSettings: vi.fn(),
}))

vi.mock('./commands', async (importOriginal) => {
  const original = await importOriginal<typeof import('./commands')>()
  return {
    ...original,
    fetchStructuredOutputModels: api.fetchModels,
    fetchStructuredOutputSettings: api.fetchSettings,
    saveStructuredOutputSettings: api.saveSettings,
  }
})

beforeEach(() => {
  api.fetchModels.mockReset()
  api.fetchSettings.mockReset()
  api.saveSettings.mockReset()
})

describe('StructuredOutputSettings', () => {
  it('keeps saved settings editable when the model catalog is unavailable', async () => {
    api.fetchSettings.mockResolvedValue({
      agentCode: 'constantItemCompletion',
      name: '常量项补全',
      modelCode: 'gpt-5.4-mini',
      instructions: '补全当前常量项',
      structuredOutput: {
        name: 'constant_item_completion',
        strict: true,
        schema: { type: 'object', properties: {} },
      },
    })
    api.fetchModels.mockRejectedValue(new Error('请先保存 API Key'))
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <StructuredOutputSettings agentCode="constantItemCompletion" />
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: '设置 AI 补全' }))

    expect(await screen.findByText('模型目录不可用')).toBeInTheDocument()
    expect(screen.getByLabelText('系统提示词')).toHaveValue('补全当前常量项')
    expect(screen.getByRole('button', { name: '保存设置' })).toBeEnabled()
  })
})
