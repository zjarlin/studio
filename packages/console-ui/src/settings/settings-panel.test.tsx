import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { SettingsRegistry } from './settings'
import { SettingsPanel } from './settings-panel'

describe('系统设置面板', () => {
  it('从左下角入口打开四列设置并统一保存修改', async () => {
    const registry: SettingsRegistry = {
      load: vi.fn().mockResolvedValue([
        { source: 'agent', sourceName: '智能体', field: 'agent.baseUrl', description: '模型服务地址', value: '原地址', appId: null },
        { source: 'agent', sourceName: '智能体', field: 'agent.apiKey', description: '模型服务访问密钥', value: '', appId: null, sensitive: true },
        { source: 'pipeline', sourceName: '流水线', field: 'pipeline.frontend.repository', description: '前端代码仓库地址', value: '仓库地址', appId: 7 },
      ]),
      save: vi.fn().mockResolvedValue(undefined),
    }
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <SettingsPanel registry={registry} />
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: '设置' }))

    expect(await screen.findByRole('dialog', { name: '系统设置' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '返回应用' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: '智能体' })).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByRole('columnheader', { name: '字段' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: '中文说明' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: '值' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: '应用编号' })).toBeInTheDocument()
    expect(screen.getByLabelText('模型服务访问密钥的值')).toHaveAttribute('type', 'password')

    fireEvent.click(screen.getByRole('button', { name: '流水线' }))
    expect(screen.getByRole('heading', { name: '流水线' })).toBeInTheDocument()
    expect(screen.getByLabelText('前端代码仓库地址的值')).toHaveValue('仓库地址')

    fireEvent.click(screen.getByRole('button', { name: '智能体' }))
    fireEvent.change(screen.getByLabelText('模型服务地址的值'), { target: { value: '新地址' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() => expect(registry.save).toHaveBeenCalledWith([
      { source: 'agent', sourceName: '智能体', field: 'agent.baseUrl', description: '模型服务地址', value: '新地址', appId: null },
      { source: 'agent', sourceName: '智能体', field: 'agent.apiKey', description: '模型服务访问密钥', value: '', appId: null, sensitive: true },
    ]))

    fireEvent.click(screen.getByRole('button', { name: '返回应用' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '系统设置' })).not.toBeInTheDocument())
  })
})
