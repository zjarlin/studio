/** 接口资产的持久化形状：与宿主资产库同一份契约（组态资产库、独立接口库都能实现）。 */
export interface ApiAsset {
  id: string
  revision: string
  code: string
  name: string
  kind: string
  content: Record<string, unknown>
}

export interface ApiAssetWrite {
  id?: string
  expectedRevision: string
  code: string
  name: string
  kind: 'API'
  content: Record<string, unknown>
}

/** 接口文件夹：用于给接口资产做分类。id 由前端生成，folderId 存放在资产 content 里并随资产一起落库。 */
export interface ApiFolder {
  id: string
  name: string
  parentId?: string
}

/** 一次在线调用的结果：状态码 + 原始响应体（调用方自行解析 JSON 或按文本处理）。 */
export interface ApiInvocation {
  status: number
  body: string
}

/**
 * 宿主端口：包只定义「接口库要做什么」，具体落库、鉴权和网络策略由宿主实现。
 * 组态宿主用项目资产库实现，独立应用可以换成自己的表或远程服务。
 */
export interface ApiLibraryPorts {
  /** 按接口标识发起一次真实请求；`variables` 供 URL/头/体里的 `{{name}}` 取值。 */
  invoke(input: { code: string; variables: Record<string, unknown> }): Promise<ApiInvocation | undefined>
  /** 保存（新建或按 expectedRevision 更新）并返回最新资产清单。 */
  save(write: ApiAssetWrite): Promise<ApiAsset[]>
  /** 删除仍未被引用的接口资产并返回最新资产清单。 */
  archive(input: { id: string; expectedRevision: string }): Promise<ApiAsset[]>
  /** 可选：把粘贴的 curl 交给宿主的 AI 整理能力；未注入时对话框只保留本地解析。 */
  refineCurl?(curl: string): Promise<unknown>
  /**
   * 可选：保存前把调用逻辑编译一遍（宿主注入 TypeScript）。
   * 未注入时只做形状校验——语法错的逻辑会被存下去，等到运行期才报错。
   */
  prepareLogic?(source: string): Promise<void>
  /**
   * 可选：编辑器里「试运行逻辑」的落点。宿主自己决定怎么跑（本包不执行作者代码），
   * 入参是该接口一次真实响应的解析结果与测试变量，返回逻辑产出的变量表与日志。
   */
  runLogic?(
    source: string,
    input: { data: unknown; body: string; vars: Record<string, unknown> }
  ): Promise<{ variables: Record<string, unknown>; logs?: string[] }>
  /**
   * 可选：拉取**本应用后端**实时生成的 OpenAPI 文档（裸 JSON，不套信封）。
   *
   * 为什么是端口而不是包内发请求：文档地址由部署决定（前缀 `/admin-api` 是运行期配置），
   * 而且它可能被 `OPENAPI_DOCS_ENABLED` 关掉 —— 包不该知道这些。端口没注入时，
   * 面板上的「同步后端」按钮不显示（不是显示一个点了报错的按钮）。
   *
   * 返回 `unknown` 而不是一个 `ApiDocument` 类型：本包只把它交给
   * `parseOpenApiDocument`/`hostDraftsOf` 校验，多一个类型只会多一处要跟着后端改。
   */
  fetchOpenApi?(): Promise<unknown>
}

/**
 * 试读结果里的一条可点选路径；`scope` 标记它取的是整包还是某一行的字段。
 * 组件与运行态共用这一份形状，字段绑定才能按同一套语法校验。
 */
export interface ProbeField {
  path: string
  type: string
  preview: string
  bindable: boolean
  scope: 'root' | 'row'
}
