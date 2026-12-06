/**
 * 万能预览的前端服务契约。
 *
 * 页面只认这个抽象：不认 URL、不认传输。实现有两份（`shared/api.ts` 的 HTTP 实现、
 * 测试里的内存实现），由 `frontend/cordis-plugin.ts` 在市场安装时绑定。
 */
import type {
  PreviewCapabilities,
  PreviewHistoryContent,
  PreviewHistoryEntry,
  PreviewHistorySave,
  Renderer,
} from './models.ts'

export abstract class FilePreviewService {
  /** 格式表与内联上限。 */
  abstract capabilities(): Promise<PreviewCapabilities>
  /** 单个文件名的渲染器（后端判据，前端只用于对齐校验）。 */
  abstract detect(name: string): Promise<Renderer>
  /** 当前用户最近的 100 条。 */
  abstract history(): Promise<readonly PreviewHistoryEntry[]>
  /** 保存一条（同一内容重复保存只更新打开时间）。 */
  abstract save(input: PreviewHistorySave): Promise<{ readonly id: string }>
  /** 取回正文（base64）。 */
  abstract open(id: string): Promise<PreviewHistoryContent>
  /** 删一条。 */
  abstract remove(id: string): Promise<void>
  /** 清空当前用户全部历史。 */
  abstract clear(): Promise<void>
}
