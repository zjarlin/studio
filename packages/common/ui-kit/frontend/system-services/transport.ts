/**
 * 本包自带的 HTTP 传输契约。
 *
 * 为什么不在前端模块里 `import request from '@ui-kit/http'`：那样本包就不能单独成立 ——
 * 它既没有在 `package.json` 里声明 `@ui-kit/http`，也要求宿主在发请求之前先调一次
 * `configureHttpClient()` 往 ui-kit 的**模块级单例**里塞实现。包自己拿不到传输，
 * 就必须靠宿主「先做点别的」，换个宿主、换个加载顺序就静默失效。
 *
 * 现在的形状是包内自洽的：契约在包内，注入点在包内，宿主只做一次显式装配。
 * 传输实现仍然归宿主（axios / fetch / 演示数据由宿主决定），本包只描述自己要什么。
 */

/** 与后端 REST 约定一致的请求选项；宿主实现可以是 axios、fetch 或内存桩。 */
export interface SystemRequestOptions {
  readonly url: string
  readonly params?: Readonly<Record<string, unknown>> | object
  readonly data?: unknown
  readonly headers?: HeadersInit
  readonly responseType?: string
  readonly method?: string
  readonly signal?: AbortSignal
  readonly timeout?: number
  readonly [key: string]: unknown
}

/**
 * 本包需要的传输能力。
 *
 * 刻意只保留这七个方法：系统服务的模块只用到它们，多一个就意味着
 * 「宿主必须再实现一个」，也就多一处跨宿主的隐性契约。
 */
export interface SystemTransport {
  get<T = any>(options: SystemRequestOptions): Promise<T>
  post<T = any>(options: SystemRequestOptions): Promise<T>
  put<T = any>(options: SystemRequestOptions): Promise<T>
  delete<T = any>(options: SystemRequestOptions): Promise<T>
  /** 导出 Excel / 下载模板：返回 Blob（宿主可返回更具体的类型）。 */
  download(options: SystemRequestOptions): Promise<Blob>
  /** 上传 FormData，并保留后端的完整响应体。 */
  upload<T = any>(options: SystemRequestOptions): Promise<T>
}

/** 分页入参：后端 `PageParam` 的最小形状，不再依赖 ui-kit 的全局 `PageParam`。 */
export interface SystemPageParam {
  pageNo: number
  pageSize: number
  [key: string]: unknown
}
