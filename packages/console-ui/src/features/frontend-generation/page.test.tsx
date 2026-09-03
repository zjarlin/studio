import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import FrontendGenerationPage from './page'

const api = vi.hoisted(() => ({ applications: vi.fn(), models: vi.fn(), persistPath: vi.fn() }))

vi.mock('@/features/applications/commands', () => ({ fetchApplications: api.applications }))
vi.mock('./commands', () => ({
  fetchFrontendGenerationModels: api.models,
  persistFrontendSourceDirectory: api.persistPath,
}))
vi.mock('@/components/composed/catalog-action/catalog-action', () => ({
  CatalogAction: ({ disabled, elementKey, onClick }: { disabled?: boolean; elementKey: string; onClick?: () => void }) => (
    <button disabled={disabled} onClick={onClick} type="button">
      {elementKey.endsWith('.save') ? '保存路径' : '复制命令'}
    </button>
  ),
}))

describe('FrontendGenerationPage', () => {
  beforeEach(() => {
    api.applications.mockResolvedValue([{
      id: 2,
      name: '前端项目',
      applicationCode: 'frontend-generation',
      libraryIds: [1],
      frontendSourceDirectory: '/workspace/frontend/src/views',
    }])
    api.models.mockResolvedValue([
      { id: 7, featureId: 3, modelCode: 'notice', name: '通知公告' },
      { id: 8, featureId: 3, modelCode: 'message', name: '站内消息' },
    ])
    api.persistPath.mockResolvedValue({})
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    })
  })

  it('在独立页面保存源码根目录', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <FrontendGenerationPage route={{ name: '前端代码生成' } as never} />
      </QueryClientProvider>,
    )

    fireEvent.change(await screen.findByLabelText('前端源码根目录'), {
      target: { value: ' /workspace/newiot/web/src/views ' },
    })
    fireEvent.click(screen.getByRole('button', { name: '保存路径' }))

    await waitFor(() => expect(api.persistPath).toHaveBeenCalledWith(
      expect.objectContaining({ applicationCode: 'frontend-generation' }),
      ' /workspace/newiot/web/src/views ',
    ))
  })

  it('按所选模型生成并复制 npm 命令', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <FrontendGenerationPage route={{ name: '前端代码生成' } as never} />
      </QueryClientProvider>,
    )

    fireEvent.click(await screen.findByRole('checkbox', { name: '生成 通知公告' }))
    const copy = screen.getByRole('button', { name: '复制命令' })
    await waitFor(() => expect(copy).toBeEnabled())
    fireEvent.click(copy)

    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('npm run studio:generate -- notice'))
    expect(screen.getByRole('status')).toHaveTextContent('命令已复制')
  })
})
