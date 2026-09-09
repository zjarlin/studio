import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import FrontendGenerationPage from './page'

const api = vi.hoisted(() => ({
  applications: vi.fn(),
  currentApplication: vi.fn(),
  generate: vi.fn(),
  models: vi.fn(),
}))

vi.mock('@/features/applications/commands', () => ({
  fetchApplications: api.applications,
  fetchCurrentApplication: api.currentApplication,
}))
vi.mock('./commands', () => ({
  fetchFrontendGenerationModels: api.models,
  generateFrontendSources: api.generate,
}))
vi.mock('@/components/composed/catalog-action/catalog-action', () => ({
  CatalogAction: ({ disabled, elementKey, onClick }: { disabled?: boolean; elementKey: string; onClick?: () => void }) => (
    <button disabled={disabled} onClick={onClick} type="button">
      {elementKey.endsWith('.generate') ? '生成页面' : elementKey}
    </button>
  ),
}))

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

describe('FrontendGenerationPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.applications.mockResolvedValue([])
    api.currentApplication.mockResolvedValue({
      contributorId: 'iot-app',
      applicationId: 'iot-app',
      displayName: 'IoT Application',
      hostApplication: { profile: 'dev', identityMode: 'LOCAL', environments: [] },
    })
    api.models.mockResolvedValue([
      {
        id: 7,
        featureId: 3,
        featureName: '内容管理',
        modelCode: 'notice',
        name: '通知公告',
        className: 'Notice',
        routeConfig: { enabledOperations: ['CREATE', 'GET', 'PAGE', 'UPDATE'] },
      },
      {
        id: 8,
        featureId: 4,
        featureName: '消息中心',
        modelCode: 'message',
        name: '站内消息',
        className: 'Message',
        routeConfig: { enabledOperations: ['GET', 'PAGE'] },
      },
    ])
    api.generate.mockResolvedValue({
      createdFiles: ['Notice/index.vue', 'Notice/NoticeDetail.vue'],
      skippedDirectories: [],
    })
    window.localStorage.setItem(
      'studio.frontend-generation.directory.v1.current:iot-app',
      '/workspace/frontend/src/views',
    )
  })

  it('当前宿主不是应用时说明正确启动方式', async () => {
    api.applications.mockResolvedValue([])
    api.currentApplication.mockResolvedValue({
      contributorId: 'example-library',
      applicationId: null,
      displayName: 'Example Library',
      hostApplication: null,
    })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <FrontendGenerationPage route={{ name: '前端代码生成' } as never} />
      </QueryClientProvider>,
    )

    expect(await screen.findByText('当前宿主没有应用上下文')).toBeInTheDocument()
    expect(screen.getByText('请从应用模块启动 Studio；Library 开发宿主只提供库元数据。')).toBeInTheDocument()
  })

  it('直接使用 CLI 初始化的当前应用', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <FrontendGenerationPage route={{ name: '前端代码生成' } as never} />
      </QueryClientProvider>,
    )

    expect(await screen.findByRole('combobox', { name: '应用' })).toHaveTextContent('IoT Application（当前）')
    expect(api.models).toHaveBeenCalledWith(undefined)
  })

  it('当前宿主复用唯一的已保存应用目录和菜单迁移配置', async () => {
    api.applications.mockResolvedValue([{
      id: 1,
      applicationCode: 'frontend-generation',
      name: 'Frontend Generation',
      contributorId: 'iot-app',
      libraryIds: [7],
      frontendSourceDirectory: '/workspace/frontend/src/views',
      backendMigrationDirectory: '/workspace/backend/db/migration',
    }])
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <FrontendGenerationPage route={{ name: '前端代码生成' } as never} />
      </QueryClientProvider>,
    )

    expect(await screen.findByRole('textbox', { name: '前端源码根目录' })).toHaveValue('/workspace/frontend/src/views')
    expect(screen.getByRole('textbox', { name: '后端 Flyway 迁移目录' })).toHaveValue('/workspace/backend/db/migration')
    expect(screen.getByRole('combobox', { name: '应用' })).toHaveTextContent('IoT Application（当前）')
    expect(screen.queryByText('Frontend Generation')).not.toBeInTheDocument()
    expect(api.models).toHaveBeenCalledWith([7])
  })

  it('Library 开发宿主沿用 workspace 的 CLI applicationId', async () => {
    api.currentApplication.mockResolvedValue({
      contributorId: 'system-audit-model',
      applicationId: 'iot-app',
      displayName: 'system-audit-model',
      hostApplication: null,
    })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <FrontendGenerationPage route={{ name: '前端代码生成' } as never} />
      </QueryClientProvider>,
    )

    expect(await screen.findByRole('combobox', { name: '应用' })).toHaveTextContent('iot-app（当前）')
    expect(api.models).toHaveBeenCalledWith(undefined)
  })

  it('按所选模型直接生成页面', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <FrontendGenerationPage route={{ name: '前端代码生成' } as never} />
      </QueryClientProvider>,
    )

    fireEvent.click(await screen.findByRole('checkbox', { name: '生成 通知公告' }))
    expect(screen.getByText('NoticeApi.ts')).toBeInTheDocument()
    expect(screen.getByText('NoticeForm.vue')).toBeInTheDocument()
    expect(screen.getByText('NoticeDetail.vue')).toBeInTheDocument()
    expect(screen.getByText('5 个文件')).toBeInTheDocument()
    const generate = screen.getByRole('button', { name: '生成页面' })
    await waitFor(() => expect(generate).toBeEnabled())
    fireEvent.click(generate)

    await waitFor(() => expect(api.generate).toHaveBeenCalledWith({
      applicationId: undefined,
      sourceDirectory: '/workspace/frontend/src/views',
      modelCodes: ['notice'],
    }))
    expect(screen.getByRole('status')).toHaveTextContent('已生成 2 个文件')
  })

  it('生成清单包含左树依赖目录', async () => {
    api.models.mockResolvedValue([
      {
        id: 9,
        featureId: 3,
        featureName: '产品管理',
        modelCode: 'productCategory',
        name: '产品分类',
        className: 'ProductCategory',
        routeConfig: { enabledOperations: ['CREATE', 'GET', 'PAGE', 'UPDATE'] },
      },
      {
        id: 10,
        featureId: 3,
        featureName: '产品管理',
        modelCode: 'product',
        name: '产品',
        className: 'Product',
        routeConfig: {
          enabledOperations: ['CREATE', 'GET', 'PAGE', 'UPDATE'],
          treeTable: { treeModelCode: 'productCategory' },
        },
      },
    ])
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <FrontendGenerationPage route={{ name: '前端代码生成' } as never} />
      </QueryClientProvider>,
    )

    fireEvent.click(await screen.findByRole('checkbox', { name: '生成 产品' }))

    const manifest = screen.getByRole('region', { name: '生成清单' })
    expect(manifest).toHaveTextContent('包含左树依赖')
    expect(manifest).toHaveTextContent('ProductCategoryApi.ts')
    expect(manifest).toHaveTextContent('2 个模型')
    expect(manifest).toHaveTextContent('10 个文件')
  })

  it('手建应用仍可作为其他生成目标', async () => {
    api.currentApplication.mockResolvedValue({
      contributorId: 'example-library',
      applicationId: null,
      displayName: 'Example Library',
      hostApplication: null,
    })
    api.applications.mockResolvedValue([{
      id: 2,
      name: '其他应用',
      applicationCode: 'another-app',
      libraryIds: [1],
      frontendSourceDirectory: '/workspace/another/src/views',
    }])
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <FrontendGenerationPage route={{ name: '前端代码生成' } as never} />
      </QueryClientProvider>,
    )

    fireEvent.click(await screen.findByRole('checkbox', { name: '生成 通知公告' }))
    fireEvent.click(screen.getByRole('button', { name: '生成页面' }))

    await waitFor(() => expect(api.generate).toHaveBeenCalledWith({
      applicationId: 2,
      sourceDirectory: '/workspace/another/src/views',
      modelCodes: ['notice'],
    }))
  })

  it('按功能分组并搜索模型', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <FrontendGenerationPage route={{ name: '前端代码生成' } as never} />
      </QueryClientProvider>,
    )

    expect(await screen.findByText('内容管理')).toBeInTheDocument()
    expect(screen.getByText('消息中心')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: '搜索模型' }), { target: { value: 'message' } })

    expect(screen.queryByRole('checkbox', { name: '生成 通知公告' })).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: '生成 站内消息' })).toBeInTheDocument()
  })

  it('生成目录已存在时显示跳过结果', async () => {
    api.generate.mockResolvedValue({ createdFiles: [], skippedDirectories: ['Notice'] })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <FrontendGenerationPage route={{ name: '前端代码生成' } as never} />
      </QueryClientProvider>,
    )

    fireEvent.click(await screen.findByRole('checkbox', { name: '生成 通知公告' }))
    fireEvent.click(screen.getByRole('button', { name: '生成页面' }))

    expect(await screen.findByRole('status')).toHaveTextContent('已跳过已有目录：Notice')
  })
})
