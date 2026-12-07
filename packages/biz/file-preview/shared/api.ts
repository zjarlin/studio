/**
 * `FilePreviewService` 的浏览器实现（`/admin-api/file-preview/**`）。
 *
 * ## 为什么这里**不**写 `@Single(FilePreviewService)`
 *
 * 与 `@zjarlin/memory-ui` 同一条教训：装饰器是启动期全局清单，`InversifyUi` 建容器时
 * 无条件绑进去，与市场的安装状态无关 —— 于是「卸载文件预览」只会让卡片变回「安装」，
 * 容器里那份实现还在、页面照旧能开，热插拔退化成标签变化（本仓实测过一次）。
 * 另外它还会被**后端**的提供者扫描读到（`./di` 出口同时被两端消费），而前端装饰器的
 * 元数据在后端 tsconfig 下不可见，直接报「构造函数缺注入元数据」。
 *
 * 绑定动作归 `frontend/cordis-plugin.ts` 的市场 Fiber：装 = 绑，卸 = 解绑。
 * 本文件经 `./di` 导出，仍把实现暴露给「不跑市场、装完就不卸」的宿主与测试
 * （那种宿主直接 `new HttpFilePreviewService(request)` 即可）。
 */
import type { RequestClient } from '@zjarlin/http/contract'
import type {
  PreviewCapabilities,
  PreviewHistoryContent,
  PreviewHistoryEntry,
  PreviewHistorySave,
  Renderer,
} from './models.ts'
import { FilePreviewService } from './service.ts'

/** `/admin-api/file-preview/**` 的路径常量（前后端共用一份）。 */
export const FILE_PREVIEW_PATH = '/file-preview'

export const FILE_PREVIEW_ROUTES = {
  capabilities: `${FILE_PREVIEW_PATH}/formats`,
  detect: `${FILE_PREVIEW_PATH}/detect`,
  history: `${FILE_PREVIEW_PATH}/history`,
  historyOpen: `${FILE_PREVIEW_PATH}/history/open`,
  historyAll: `${FILE_PREVIEW_PATH}/history/all`,
} as const

export class HttpFilePreviewService extends FilePreviewService {
  constructor(private readonly request: RequestClient) {
    super()
  }

  capabilities(): Promise<PreviewCapabilities> {
    return this.request.get<PreviewCapabilities>({
      url: FILE_PREVIEW_ROUTES.capabilities,
      mode: 'api',
    })
  }

  async detect(name: string): Promise<Renderer> {
    const result = await this.request.post<{ renderer?: Renderer }>({
      url: FILE_PREVIEW_ROUTES.detect,
      mode: 'api',
      data: { filename: name },
    })
    return result?.renderer ?? 'download'
  }

  async history(): Promise<readonly PreviewHistoryEntry[]> {
    const rows = await this.request.get<PreviewHistoryEntry[]>({
      url: FILE_PREVIEW_ROUTES.history,
      mode: 'api',
    })
    return Array.isArray(rows) ? rows : []
  }

  save(input: PreviewHistorySave): Promise<{ readonly id: string }> {
    return this.request.post<{ readonly id: string }>({
      url: FILE_PREVIEW_ROUTES.history,
      mode: 'api',
      data: input,
    })
  }

  open(id: string): Promise<PreviewHistoryContent> {
    return this.request.post<PreviewHistoryContent>({
      url: FILE_PREVIEW_ROUTES.historyOpen,
      mode: 'api',
      data: { id },
    })
  }

  async remove(id: string): Promise<void> {
    await this.request.delete({ url: FILE_PREVIEW_ROUTES.history, mode: 'api', params: { id } })
  }

  async clear(): Promise<void> {
    await this.request.delete({ url: FILE_PREVIEW_ROUTES.historyAll, mode: 'api' })
  }
}
