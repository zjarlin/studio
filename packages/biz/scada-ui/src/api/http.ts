// 画布模块的宿主注入点：包本身不依赖宿主 axios / 认证 / 项目上下文，
// 任何框架只要能提供 get/post/put/delete 与当前身份即可安装这个模块。
import type { Ref } from 'vue'
import type { Component } from 'vue'
import type { CanvasIdentity } from '../host/identity'
import type { CanvasProjectContext } from '../host/project-context'
import { configureCanvasIdentity } from '../host/identity'
import { configureCanvasProjectContext } from '../host/project-context'
import { configureCanvasDashboard } from '../host/dashboard'
import type { CanvasViewStore } from '../workspace/view-store'
import { configureScadaViewStore } from '../workspace/view-store'
import type { CanvasWorkspaceCapabilities } from '../workspace/capabilities'
import { configureCanvasWorkspace } from '../workspace/capabilities'

export interface CanvasRequestOptions {
  url: string
  params?: Record<string, unknown>
  data?: unknown
  headers?: Record<string, string>
  [key: string]: unknown
}

export interface CanvasRequest {
  get<T = unknown>(options: CanvasRequestOptions): Promise<T>
  post<T = unknown>(options: CanvasRequestOptions): Promise<T>
  put<T = unknown>(options: CanvasRequestOptions): Promise<T>
  delete<T = unknown>(options: CanvasRequestOptions): Promise<T>
}

export interface CanvasModuleHost {
  /** 宿主 HTTP 客户端；模块内所有 /scada/* 与 /iot/scada-asset/* 请求都走它。 */
  request: CanvasRequest
  /** 当前登录身份；在请求发出时读取，避免启动早于登录完成。 */
  identity?: () => CanvasIdentity
  /** 宿主登录/租户版本号；变化时重建桌面会话。 */
  identityRevision?: Ref<number>
  /** 宿主业务项目上下文（响应式对象）；模块只读，保证单一真相源。 */
  projectContext?: CanvasProjectContext
  /**
   * 画面存储适配器。桌面端/IPC 与浏览器资产网关不注入时自动可用；
   * 只有既没有 sidecar 又需要统一页面的宿主才注入（如 `createAssetViewStore()`）。
   */
  views?: CanvasViewStore
  /** 运行态 WebSocket 基地址，默认读取 VITE_API_URL。 */
  apiBase?: string
  /** 宿主的驾驶舱页面；不传时显示占位。 */
  dashboard?: Component
  /** 宿主实际具备的工作台能力；只传差异项，未声明的保持全开。 */
  workspace?: CanvasWorkspaceCapabilities
}

let client: CanvasRequest | undefined
let apiBase = ''
let host: CanvasModuleHost | undefined

/** 宿主启动时调用一次；可重复调用以热更新（例如登录状态恢复后）。 */
export function configureCanvasModule(options: CanvasModuleHost): void {
  client = options.request
  host = options
  if (options.apiBase) apiBase = options.apiBase
  if (options.identity) {
    configureCanvasIdentity({ identity: options.identity })
  }
  if (options.identityRevision) {
    configureCanvasIdentity({ revision: options.identityRevision })
  }
  if (options.projectContext) {
    configureCanvasProjectContext(options.projectContext)
  }
  if (options.views) {
    configureScadaViewStore(options.views)
  }
  if (options.dashboard) {
    configureCanvasDashboard(options.dashboard)
  }
  if (options.workspace) {
    configureCanvasWorkspace(options.workspace)
  }
}

export function canvasRequest(): CanvasRequest {
  if (!client) {
    throw new Error('画布模块尚未配置 HTTP 客户端：宿主需调用 createCanvasModule({ request })')
  }
  return client
}

/** 运行态 WebSocket 基地址；宿主未注入时按管理端默认前缀。 */
export function canvasApiBase(): string {
  return apiBase || '/admin-api'
}

export function canvasHost(): CanvasModuleHost | undefined {
  return host
}
