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
