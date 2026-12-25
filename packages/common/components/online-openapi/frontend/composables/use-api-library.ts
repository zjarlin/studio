// 接口资产库的状态与动作：Postman 式的列表、编辑、保存、测试和归档。
// 组件只负责布局；协议校验、修订冲突和请求发送都留在这里，避免第二套规则。
// 落库与调用都走宿主注入的端口（ApiLibraryPorts），包本身不认识任何业务项目。
import { computed, onScopeDispose, reactive, ref, watch, type ComputedRef, type Ref } from 'vue'
import { useMessage, useMessageBox } from '@zjarlin/ui-ports/host/message'
import { apiCodeFromName } from '../api-code.mjs'
import { validateApiContent } from '../api-content.mjs'
import type { ApiAsset, ApiFolder, ApiLibraryPorts } from '../types'
import { openApiContent, openApiOperations, parseOpenApiDocument } from '../openapi.mjs'
import { hostContentOf, hostDraftsOf, openApiSyncPlan, type ApiSyncDraft } from '../openapi-sync.mjs'
export interface ApiHeader {
  name: string
  value: string
}
export interface ApiForm {
  id: string
  revision: string
  code: string
  name: string
  method: string
  transport: 'external' | 'host'
  responseType: 'json' | 'blob'
  requestType: 'json' | 'multipart'
  params: string
  data: string
  url: string
  description: string
  headers: ApiHeader[]
  body: string
  testVariables: string
  /** 调用逻辑（TypeScript 源码）：空串表示这个接口只发一次请求、不做加工。 */
  logic: string
  /** 所属文件夹 id；空串表示未分类。 */
  folderId: string
}
export interface ApiLibraryIo {
  /** 当前上下文标识（项目、应用或工作区）；变化时关闭对话框并清空草稿。 */
  contextId: () => string
  assets: () => ApiAsset[]
  disabled: () => boolean
  onAssets: (assets: ApiAsset[]) => void
  onDirty: (value: boolean) => void
  onSaving: (value: boolean) => void
  ports: ApiLibraryPorts
}
/** 接口库对外暴露的状态与动作；容器只做装配，不重复实现规则。 */
export interface ApiLibraryState {
  METHODS: string[]
  keyword: Ref<string>
  dialogVisible: Ref<boolean>
  form: ApiForm
  saving: Ref<boolean>
  testing: Ref<boolean>
  testResult: Ref<string>
  testError: Ref<string>
  /** 「试运行调用逻辑」的结果：变量表 JSON 与日志，或一条错误。 */
  logicRunning: Ref<boolean>
  logicResult: Ref<string>
  logicError: Ref<string>
  importVisible: Ref<boolean>
  importBusy: Ref<boolean>
  curlVisible: Ref<boolean>
  /** 「同步后端 OpenAPI」的进度：文档下载 + 逐条保存都在一次点击里完成。 */
  syncBusy: Ref<boolean>
  /** 最近一次同步的结果摘要（新建/未变/冲突/跳过/遗留），空串表示还没同步过。 */
  syncSummary: Ref<string>
  /** 宿主是否提供文档端口；没提供时面板不该显示同步按钮。 */
  syncAvailable: ComputedRef<boolean>
  /** 拉后端文档 → 比对 → 新建缺的那些，返回一句摘要。 */
  syncFromBackend: () => Promise<void>
  apis: ComputedRef<ApiAsset[]>
  filtered: ComputedRef<ApiAsset[]>
  openCreate: () => void
  openEdit: (asset: ApiAsset) => void
  close: () => void
  save: (test?: boolean) => Promise<void>
  runTest: () => Promise<void>
  runLogicTest: () => Promise<void>
  openImport: () => void
  importOpenApi: (payload: { text: string; baseUrl: string }) => Promise<void>
  openCurl: () => void
  fillFromCurl: (draft: {
    method: string
    url: string
    headers: ApiHeader[]
    body: string
    name: string
    description?: string
  }) => void
  remove: (asset: ApiAsset) => Promise<void>
  /** 接口文件夹：id → {name, parentId?}。 */
  folders: Ref<Record<string, ApiFolder>>
  /** 当前筛选的文件夹：null 全部，'' 未分类，否则文件夹 id。 */
  selectedFolderId: Ref<string | null>
  /** 文件夹显示名称。 */
  folderName: (folderId: string | null) => string
  /** 接口所属文件夹 id；空串表示未分类。 */
  folderIdOf: (asset: ApiAsset) => string | null
  /** 切换筛选的文件夹。 */
  selectFolder: (folderId: string | null) => void
  /** 新建文件夹，返回文件夹 id。 */
  createFolder: (name: string) => string
  /** 重命名文件夹。 */
  renameFolder: (id: string, name: string) => void
  /** 删除文件夹；有接口引用时返回 false。 */
  deleteFolder: (id: string) => boolean
  /** 把接口移到指定文件夹并落库。 */
  moveToFolder: (asset: ApiAsset, folderId: string | null) => Promise<void>
}
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']
const CODE = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/
/**
 * 一个租户的接口资产上限，与后端 `ScadaAssetService` 的 `API_MAXIMUM` 同一个数。
 *
 * 抄一份常量而不是问后端：同步要在**发请求之前**算出「还能建几条」，否则第 N 条
 * 保存时 400，前面 N-1 条已经写进去 —— 用户看到的是一次点到一半失败的同步。
 * 后端仍会再判一次（那是真源）；这里的值只影响「怎么切分计划」，不当成保证。
 */
const API_SYNC_QUOTA = 500
/** 文件接口由图元上传/下载入口验证，文本测试端口不能执行。 */
export function apiTestUnavailableReason(form: ApiForm): string {
  return form.transport === 'host' && (form.requestType === 'multipart' || form.responseType === 'blob')
    ? '文件接口请保存后在图元中测试上传或下载；此处只支持 JSON/文本测试。'
    : ''
}
/**
 * 文档响应可能是裸 JSON，也可能是旧信封 `{code,data,msg}`。
 *
 * 宿主端口由宿主实现：组态走 `ui-kit` 的 axios 适配器（它会把信封拆成 `data`
 * 并直接返回裸文档），而独立应用可能直接把 `fetch().json()` 给它。两种都收，
 * 判据是「顶层有没有 `paths`」—— 信封里的 OpenAPI 文档在 `data` 上，
 * 而 OpenAPI 文档自己永远不会有一个叫 `paths` 之外的歧义（`data` 也是合法键名，
 * 所以不能只按「有 data 就拆」判）。
 */
function envelopeDataOf(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const record = value as Record<string, unknown>
  if (record.paths !== undefined) return value
  const data = record.data
  if (data && typeof data === 'object' && (data as Record<string, unknown>).paths !== undefined) {
    return data
  }
  return value
}
/** 同步结果的摘要：一句能复述完的话，界面上一行就够。 */
function syncSummaryOf(
  plan: {
    create: ApiSyncDraft[]
    unchanged: ApiSyncDraft[]
    conflict: unknown[]
    alias: unknown[]
    stale: unknown[]
    skipped: ApiSyncDraft[]
    total: number
    limit: number
  },
  created: number,
  failures: readonly string[]
): string {
  const parts = [`文档 ${plan.total} 个接口`, `新建 ${created} 个`]
  if (plan.unchanged.length) parts.push(`未变 ${plan.unchanged.length} 个`)
  // 「已有同地址」与「未变」分开报：前者是标识不同（内置九条用手写标识），
  // 后者是标识相同。合成一个数会让人以为内置接口也走了同一条比对路径。
  if (plan.alias.length) parts.push(`库里已有同地址 ${plan.alias.length} 个`)
  if (plan.conflict.length) parts.push(`冲突 ${plan.conflict.length} 个（保留库里的版本）`)
  if (plan.skipped.length) {
    parts.push(
      plan.limit === 0
        ? `${plan.skipped.length} 个未建（接口库已满 ${API_SYNC_QUOTA} 条）`
        : `${plan.skipped.length} 个配额已满跳过`
    )
  }
  if (plan.stale.length) parts.push(`后端已无 ${plan.stale.length} 个（不自动删除）`)
  if (failures.length) parts.push(`失败 ${failures.length} 个：${failures.slice(0, 3).join('；')}`)
  return parts.join('，')
}
/**
 * 资产内容里的逻辑声明 → 编辑器里的源码。形状不对就当没写：
 * 读不出源码的资产不该让整个编辑器打不开，保存时同一份规则会再拦一次。
 */
function logicSource(value: unknown): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ''
  const source = (value as { source?: unknown }).source
  return typeof source === 'string' ? source : ''
}
function emptyForm(): ApiForm {
  return {
    id: '',
    revision: '0',
    code: '',
    name: '',
    method: 'POST',
    transport: 'external',
    responseType: 'json',
    requestType: 'json',
    params: '',
    data: '',
    url: '',
    description: '',
    headers: [],
    body: '',
    testVariables: '{\n  "value": 1\n}',
    logic: '',
    folderId: ''
  }
}
export function useApiLibrary(io: ApiLibraryIo): ApiLibraryState {
  const keyword = ref('')
  const dialogVisible = ref(false)
  const form = reactive<ApiForm>(emptyForm())
  const saving = ref(false)
  const testing = ref(false)
  const testResult = ref('')
  const testError = ref('')
  const logicRunning = ref(false)
  const logicResult = ref('')
  const logicError = ref('')
  const importVisible = ref(false)
  const importBusy = ref(false)
  const syncBusy = ref(false)
  const syncSummary = ref('')
  const syncAvailable = computed(() => typeof io.ports.fetchOpenApi === 'function')
  // 粘贴 curl：解析结果只回填编辑器，保存入口仍然只有「保存」一处。
  const curlVisible = ref(false)
  /** 接口文件夹：id → {name, parentId?}。仅前端维护，folderId 随接口资产 content 一并落库。 */
  const folders = ref<Record<string, ApiFolder>>({})
  /** 当前选中的文件夹 id：null 表示全部接口，'' 表示未分类，否则为该文件夹下的接口。 */
  const selectedFolderId = ref<string | null>(null)
  let context = 0
  function invalidateContext() {
    context++
    saving.value = false
    testing.value = false
    testResult.value = ''
    testError.value = ''
    logicRunning.value = false
    logicResult.value = ''
    logicError.value = ''
    // 摘要不清：它是「上一次同步发生了什么」的结论，切租户之后仍然是一句对的话
    // （`跨租户可比的是文档，不是资产`）—— 清掉反而让人以为从没同步过。
  }
  onScopeDispose(invalidateContext)
  const apis = computed(() => io.assets().filter((asset) => asset.kind === 'API'))
  const filtered = computed(() => {
    const query = keyword.value.trim().toLowerCase()
    const folder = selectedFolderId.value
    return apis.value.filter((asset) => {
      const assetFolder = folderIdOf(asset)
      if (folder === null) {
        // 全部接口：不过滤文件夹
      } else if (folder === '') {
        if (assetFolder) return false // 未分类：只显示没有文件夹的
      } else if (assetFolder !== folder) {
        return false
      }
      if (!query) return true
      const content = asset.content as Record<string, unknown>
      return [asset.code, asset.name, String(content.method ?? ''), String(content.url ?? '')]
        .some((text) => text.toLowerCase().includes(query))
    })
  })
  watch(dialogVisible, (value) => {
    if (!value) invalidateContext()
    io.onDirty(value)
  }, { flush: 'sync' })
  watch(importVisible, (value) => io.onDirty(value))
  watch(curlVisible, (value) => io.onDirty(value))
  watch([saving, importBusy, syncBusy], ([savingValue, importValue, syncValue]) =>
    io.onSaving(savingValue || importValue || syncValue), {
    immediate: true
  })
  watch(
    () => io.contextId(),
    () => {
      invalidateContext()
      dialogVisible.value = false
      importVisible.value = false
      curlVisible.value = false
      saving.value = false
      importBusy.value = false
      syncBusy.value = false
      testing.value = false
      testResult.value = ''
      testError.value = ''
      logicRunning.value = false
      logicResult.value = ''
      logicError.value = ''
      Object.assign(form, emptyForm())
    },
    { flush: 'sync' }
  )
  function reset() {
    invalidateContext()
    Object.assign(form, emptyForm())
    testResult.value = ''
    testError.value = ''
    logicResult.value = ''
    logicError.value = ''
  }
  function openCreate() {
    if (io.disabled() || saving.value) return
    reset()
    // 标识留空：填了名称由 `syncCode()` 派生。先给 `api_N` 会让人以为那是可用的标识，
    // 改完名称又被覆盖，中间那一帧的值没有意义。
    form.code = ''
    form.folderId = selectedFolderId.value === null ? '' : selectedFolderId.value
    dialogVisible.value = true
  }
  function openEdit(asset: ApiAsset) {
    if (io.disabled() || saving.value) return
    invalidateContext()
    const content = asset.content as Record<string, unknown>
    const headers = content.headers && typeof content.headers === 'object'
      ? Object.entries(content.headers as Record<string, unknown>).map(([name, value]) => ({
          name,
          value: String(value ?? '')
        }))
      : []
    Object.assign(form, {
      id: asset.id,
      revision: asset.revision,
      code: asset.code,
      name: asset.name,
      method: String(content.method ?? 'POST'),
      transport: content.transport === 'host' ? 'host' : 'external',
      responseType: content.responseType === 'blob' ? 'blob' : 'json',
      requestType: content.requestType === 'multipart' ? 'multipart' : 'json',
      params: content.params === undefined ? '' : JSON.stringify(content.params, null, 2),
      data: content.data === undefined ? '' : JSON.stringify(content.data, null, 2),
      url: String(content.url ?? ''),
      description: String(content.description ?? ''),
      folderId: folderIdOf(asset) ?? '',
      headers,
      body: String(content.body ?? ''),
      testVariables: form.testVariables,
      logic: logicSource(content.logic)
    })
    testResult.value = ''
    testError.value = ''
    logicResult.value = ''
    logicError.value = ''
    dialogVisible.value = true
  }
  /**
   * 新建接口的标识：名称转拼音，重名按已占用 code 追加序号。
   *
   * 只跟随**新建**（`form.id === ''`）；编辑已有接口时标识是落库值，
   * 服务端 `validateIdentity()` 会拒绝改（`资产标识与类型不可修改`）。
   * 导入（OpenAPI / curl）仍由文档里的 `operationId` 决定 —— 那是「与源文档对得上」
   * 的确定性标识，重导入不该因为改了几个字就换一套 code。
   */
  function syncCode() {
    if (form.id !== '') return
    const taken = apis.value.map((asset) => asset.code)
    const derived = apiCodeFromName(form.name, taken)
    if (derived !== form.code) form.code = derived
  }
  // `flush: 'sync'`：保存按钮的禁用条件读 `form.code`，异步刷新会晚一帧。
  watch(() => form.name, syncCode, { flush: 'sync' })
  function nextCode() {
    const taken = new Set(apis.value.map((asset) => asset.code))
    return apiCodeFromName(form.name, taken) || nextIndexedCode(taken)
  }
  /** 名称转写不出任何字母/数字时的兜底：`api_N`，仍与既有 code 不冲突。 */
  function nextIndexedCode(taken: Set<string>) {
    let index = apis.value.length + 1
    while (taken.has(`api_${index}`)) index += 1
    return `api_${index}`
  }
  /**
   * 模板是文本域输入：JSON 语法错误要点名是哪个模板，不能把引擎原文直接抛给用户。
   * 解析结果仍由 validateApiContent 复核形状；这里只负责语法层。
   */
  function parseTemplate(label: '查询参数模板' | '请求数据模板' | '测试变量', text: string): unknown {
    try {
      return JSON.parse(text)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new Error(`${label}不是合法 JSON：${detail}`)
    }
  }
  function content() {
    if (!form.code.trim()) throw new Error('请填写名称：接口标识由名称自动转拼音生成')
    if (!CODE.test(form.code.trim())) throw new Error('接口标识需使用字母、数字和下划线，且以字母或下划线开头')
    if (!form.name.trim() || form.name.trim().length > 80) throw new Error('接口名称需要 1 至 80 个字符')
    const headers = Object.fromEntries(
      form.headers
        .filter((header) => header.name.trim())
        .map((header) => [header.name.trim(), header.value])
    )
    const payload: Record<string, unknown> = {
      method: form.method,
      url: form.url.trim()
    }
    if (form.transport === 'host') {
      payload.transport = 'host'
      if (form.responseType === 'blob') payload.responseType = 'blob'
      if (form.requestType === 'multipart') payload.requestType = 'multipart'
      if (form.params.trim()) payload.params = parseTemplate('查询参数模板', form.params)
      if (form.data.trim()) payload.data = parseTemplate('请求数据模板', form.data)
    } else {
      if (form.params.trim() || form.data.trim() || form.requestType !== 'json' || form.responseType !== 'json') {
        throw new Error('切换外部接口前，请清空宿主参数模板并将请求和响应恢复为 JSON')
      }
      if (Object.keys(headers).length) payload.headers = headers
      if (form.body.trim()) payload.body = form.body
    }
    if (form.description.trim()) payload.description = form.description.trim()
    // 调用逻辑与「方法 + URL」并存：接口照旧发自己的请求，逻辑把响应加工成变量表。
    // 空串不写字段，避免给每个接口都存一个空逻辑。
    if (form.logic.trim()) payload.logic = { language: 'ts', source: form.logic.trim() }
    if (form.folderId) payload.folderId = form.folderId
    // 浏览器与 JVM 共用同一份接口协议：保存前就拒绝非法方法、URL、头和体。
    validateApiContent(payload)
    return payload
  }
  /** 接口所属文件夹 id；空串表示未分类。 */
  function folderIdOf(asset: ApiAsset): string | null {
    const value = (asset.content as Record<string, unknown>).folderId
    return typeof value === 'string' ? value : null
  }
  /** 文件夹显示名称。 */
  function folderName(folderId: string | null): string {
    if (!folderId) return '未分类'
    return folders.value[folderId]?.name ?? folderId
  }
  /** 切换当前筛选的文件夹：null 全部接口，'' 未分类，否则指定文件夹。 */
  function selectFolder(folderId: string | null) {
    selectedFolderId.value = folderId
  }
  /** 新建文件夹，返回文件夹 id。 */
  function createFolder(name: string): string {
    const id = `folder_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
    folders.value[id] = { id, name: name.trim() }
    return id
  }
  /** 重命名文件夹。 */
  function renameFolder(id: string, name: string) {
    const folder = folders.value[id]
    if (folder) folder.name = name.trim()
  }
  /** 删除文件夹：有接口引用时拒绝并返回 false。 */
  function deleteFolder(id: string): boolean {
    if (apis.value.some((asset) => folderIdOf(asset) === id)) return false
    delete folders.value[id]
    if (selectedFolderId.value === id) selectedFolderId.value = null
    return true
  }
  /** 把接口移到指定文件夹并落库。 */
  async function moveToFolder(asset: ApiAsset, folderId: string | null) {
    if (io.disabled() || saving.value) return
    const current = context
    saving.value = true
    try {
      const content = { ...(asset.content as Record<string, unknown>), folderId: folderId ?? undefined }
      if (content.folderId === undefined) delete content.folderId
      validateApiContent(content)
      const assets = await io.ports.save({
        id: asset.id,
        expectedRevision: asset.revision,
        code: asset.code,
        name: asset.name,
        kind: 'API',
        content
      })
      if (current !== context) return
      io.onAssets(assets)
      useMessage().success('已移入文件夹')
    } catch (error) {
      if (current === context) useMessage().error(error instanceof Error ? error.message : String(error))
    } finally {
      if (current === context) saving.value = false
    }
  }
  async function save(test = false) {
    if (saving.value || io.disabled()) return
    const current = context
    saving.value = true
    testResult.value = ''
    testError.value = ''
    // 创建与更新的提示要在回写 id 之前判定：回写后 form.id 一定非空，提示会恒为「已更新」。
    const creating = !form.id
    try {
      const payload = content()
      // 存下去跑不起来的逻辑，等于让每个引用它的图元轮流报错：语法错误在保存前就拦住。
      // 编译由宿主注入（本包不依赖 typescript），没注入时只做形状校验。
      if (form.logic.trim()) await io.ports.prepareLogic?.(form.logic.trim())
      if (test && apiTestUnavailableReason(form)) throw new Error(apiTestUnavailableReason(form))
      const assets = await io.ports.save({
        ...(form.id ? { id: form.id } : {}),
        expectedRevision: form.id ? form.revision : '0',
        code: form.code.trim(),
        name: form.name.trim(),
        kind: 'API',
        content: payload
      })
      if (current !== context) return
      io.onAssets(assets)
      const saved = assets.find((asset) => asset.kind === 'API' && asset.code === form.code.trim())
      if (saved) {
        form.id = saved.id
        form.revision = saved.revision
      }
      useMessage().success(creating ? '接口资产已创建' : '接口资产已更新')
      if (test) await runTest()
    } catch (error) {
      if (current === context) useMessage().error(error instanceof Error ? error.message : String(error))
    } finally {
      if (current === context) saving.value = false
    }
  }
  async function runTest() {
    if (!form.id || testing.value) return
    const current = context
    const code = form.code.trim()
    testing.value = true
    testError.value = ''
    testResult.value = ''
    try {
      if (apiTestUnavailableReason(form)) throw new Error(apiTestUnavailableReason(form))
      const text = form.testVariables.trim()
      let variables: Record<string, unknown> = {}
      if (text) {
        const parsed = parseTemplate('测试变量', text)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('测试变量需要是 JSON 对象')
        }
        variables = parsed as Record<string, unknown>
      }
      const result = await io.ports.invoke({ code, variables })
      if (current !== context) return
      testResult.value = result
        ? `HTTP ${result.status}\n${result.body}`
        : JSON.stringify(result, null, 2)
    } catch (error) {
      if (current !== context) return
      testError.value = error instanceof Error ? error.message : String(error)
    } finally {
      if (current === context) testing.value = false
    }
  }
  /**
   * 试运行编辑器里的逻辑草稿（未保存也能试）：
   * 先按保存的接口资产发一次真实请求，再把响应交给宿主的沙箱执行器。
   * 编译/执行都在宿主侧，包本身只转交源码与输入。
   */
  async function runLogicTest() {
    if (logicRunning.value || io.disabled()) return
    if (!form.code.trim() || !CODE.test(form.code.trim())) {
      logicError.value = '接口标识需使用字母、数字和下划线，且以字母或下划线开头'
      return
    }
    const source = form.logic.trim()
    if (!source) {
      logicError.value = '先写一段调用逻辑再试运行'
      return
    }
    if (!io.ports.runLogic) {
      logicError.value = '当前宿主不支持在编辑器里试运行调用逻辑'
      return
    }
    const current = context
    logicRunning.value = true
    logicError.value = ''
    logicResult.value = ''
    try {
      const text = form.testVariables.trim()
      let variables: Record<string, unknown> = {}
      if (text) {
        const parsed = parseTemplate('测试变量', text)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('测试变量需要是 JSON 对象')
        }
        variables = parsed as Record<string, unknown>
      }
      const response = await io.ports.invoke({ code: form.code.trim(), variables })
      if (current !== context) return
      const body = typeof response?.body === 'string' ? response.body : ''
      let data: unknown
      try {
        data = body ? JSON.parse(body) : undefined
      } catch {
        // 逻辑拿到的 data 是解析后的响应体；解析不了就只能给文本，
        // 让作者在逻辑里自己处理 body，不伪造一个空对象。
        data = undefined
      }
      const output = await io.ports.runLogic(source, { data, body, vars: variables })
      if (current !== context) return
      const logs = Array.isArray(output?.logs) ? output.logs : []
      logicResult.value = [
        JSON.stringify(output?.variables ?? {}, null, 2),
        ...(logs.length ? ['', '--- 日志 ---', ...logs] : [])
      ].join('\n')
    } catch (error) {
      if (current !== context) return
      logicError.value = error instanceof Error ? error.message : String(error)
    } finally {
      if (current === context) logicRunning.value = false
    }
  }
  function openImport() {
    if (io.disabled() || saving.value) return
    importVisible.value = true
  }
  function openCurl() {
    if (io.disabled() || saving.value) return
    curlVisible.value = true
  }
  /** 粘贴 curl 的结果回填编辑表单：新建而不是覆盖已有接口。 */
  function fillFromCurl(draft: {
    method: string
    url: string
    headers: ApiHeader[]
    body: string
    name: string
    description?: string
  }) {
    reset()
    // 名称先落地再派生标识：`nextCode()` 读 `form.name`，反过来会用上一份空名称。
    form.name = draft.name.slice(0, 80)
    form.code = nextCode()
    form.method = draft.method
    form.url = draft.url
    form.description = (draft.description ?? '').slice(0, 200)
    form.headers = draft.headers
    form.body = draft.body
    dialogVisible.value = true
  }
  /**
   * OpenAPI 导入：逐条按同一份协议保存，冲突改名不覆盖。
   * 失败时报告已成功/失败条数，已经写进去的资产保持原样——批量导入不做静默回滚。
   */
  async function importOpenApi(payload: { text: string; baseUrl: string }) {
    if (importBusy.value || io.disabled()) return
    const current = context
    importBusy.value = true
    try {
      const document = parseOpenApiDocument(payload.text)
      const drafts = openApiOperations(document, { baseUrl: payload.baseUrl })
      const taken = new Set(apis.value.map((asset) => asset.code))
      let created = 0
      const failures: string[] = []
      for (const draft of drafts) {
        if (current !== context) return
        let code = draft.code
        let suffix = 2
        while (taken.has(code)) {
          const tail = '_' + suffix
          code = draft.code.slice(0, 80 - tail.length) + tail
          suffix += 1
        }
        taken.add(code)
        try {
          const content = openApiContent(draft)
          validateApiContent(content)
          const assets = await io.ports.save({
            expectedRevision: '0',
            code,
            name: draft.name,
            kind: 'API',
            content
          })
          if (current !== context) return
          io.onAssets(assets)
          created += 1
        } catch (error) {
          failures.push(`${draft.code}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      if (current !== context) return
      importVisible.value = false
      if (!failures.length) {
        useMessage().success(`已导入 ${created} 个接口资产`)
      } else {
        useMessage().warning(
          `已导入 ${created} 个，失败 ${failures.length} 个：${failures.slice(0, 3).join('；')}`
        )
      }
    } catch (error) {
      if (current === context) useMessage().error(error instanceof Error ? error.message : String(error))
    } finally {
      if (current === context) importBusy.value = false
    }
  }
  /**
   * 从后端同步：拉实时 OpenAPI 文档 → 与库里的接口比对 → **只新建缺的那些**。
   *
   * 三条语义必须写清（也是这个功能能不能用的关键）：
   *
   * 1. **不覆盖人工修改**。两边都有但声明不一致的算「冲突」，只在摘要里报数，
   *    不写库。理由在 `openapi-sync.mjs` 的文件头：接口资产上可能已经有人填过
   *    占位符、改过说明、加过调用逻辑，没人看着覆盖回去等于悄悄改掉画面事件的取值路径。
   * 2. **不删除**。后端少一条的可能原因太多（端点改名、包没装、文档端点被关掉），
   *    而删掉一条仍被画面事件引用的接口对现场是可见故障。删除仍走「删除」按钮（后端还会拦引用）。
   * 3. **不推进未变资产**。指纹一致的直接跳过 —— 否则每次同步都会给每条接口
   *    各写一条 `UPDATE` 历史、推进聚合修订，把所有画布的下一次保存变成假冲突 409。
   *
   * 配额（一个租户 500 条接口）在**新建之前**就按缺口算，超出的归到「跳过」而不是
   * 让第 N 条保存时 400 —— 一次点到一半失败的同步比不点更难解释。
   */
  async function syncFromBackend() {
    if (syncBusy.value || io.disabled()) return
    if (typeof io.ports.fetchOpenApi !== 'function') {
      useMessage().error('当前宿主没有提供后端 OpenAPI 文档地址')
      return
    }
    const current = context
    syncBusy.value = true
    syncSummary.value = ''
    try {
      const document = await io.ports.fetchOpenApi()
      // 文档可能是信封（宿主走了旧的 axios 适配器）也可能是裸 JSON：两种都收。
      const payload = envelopeDataOf(document)
      const drafts = hostDraftsOf(parseOpenApiDocument(JSON.stringify(payload)))
      const existing = apis.value
      const limit = Math.max(0, API_SYNC_QUOTA - existing.length)
      const plan = openApiSyncPlan(drafts, existing, { limit })
      let created = 0
      const failures: string[] = []
      // 进度必须逐条报：实测一次同步要建 491 条、每条约 140 ms（保存会回整份租户状态，
      // 500 条时响应体 1.2 MB）—— 一分钟里只有一个转圈，看起来就是卡死。
      for (const draft of plan.create) {
        if (current !== context) return
        try {
          const content = hostContentOf(draft)
          validateApiContent(content)
          // 进度写在摘要里（不是 toast）：它要一直在屏幕上，直到同步结束被最终摘要替换。
          syncSummary.value = `正在新建 ${created + 1}/${plan.create.length}：${draft.code}`
          const assets = await io.ports.save({
            expectedRevision: '0',
            code: draft.code,
            name: draft.name || draft.code,
            kind: 'API',
            content
          })
          if (current !== context) return
          io.onAssets(assets)
          created += 1
        } catch (error) {
          failures.push(`${draft.code}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      if (current !== context) return
      syncSummary.value = syncSummaryOf(plan, created, failures)
      if (failures.length) useMessage().warning(syncSummary.value)
      else useMessage().success(syncSummary.value)
    } catch (error) {
      if (current !== context) return
      // 失败也要留在界面上（不只是弹一下）：最常见的原因是文档端点被关掉或前缀配错，
      // 而那正是「为什么点不动」的答案，用户会想再看一眼。
      syncSummary.value = `同步失败：${error instanceof Error ? error.message : String(error)}`
      useMessage().error(syncSummary.value)
    } finally {
      if (current === context) syncBusy.value = false
    }
  }
  /** 从接口库真正移除资产：仍被画面/事件引用时后端会拒绝并告知引用方。 */
  async function remove(asset: ApiAsset) {
    if (io.disabled() || saving.value) return
    try {
      await useMessageBox().confirm(
        `删除接口「${asset.name}」？仍被画面事件或图元取值引用时不会被删除。`,
        '删除接口',
        { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }
      )
    } catch {
      return
    }
    const current = context
    saving.value = true
    try {
      const assets = await io.ports.archive({ id: asset.id, expectedRevision: asset.revision })
      if (current !== context) return
      io.onAssets(assets)
      if (form.id === asset.id) dialogVisible.value = false
      useMessage().success('接口资产已删除')
    } catch (error) {
      if (current === context) useMessage().error(error instanceof Error ? error.message : String(error))
    } finally {
      if (current === context) saving.value = false
    }
  }
  return {
    METHODS,
    keyword,
    dialogVisible,
    form,
    saving,
    testing,
    testResult,
    testError,
    importVisible,
    importBusy,
    curlVisible,
    syncBusy,
    syncSummary,
    syncAvailable,
    syncFromBackend,
    apis,
    filtered,
    openCreate,
    openEdit,
    close: () => (dialogVisible.value = false),
    save,
    runTest,
    runLogicTest,
    logicRunning,
    logicResult,
    logicError,
    folders,
    selectedFolderId,
    folderName,
    folderIdOf,
    selectFolder,
    createFolder,
    renameFolder,
    deleteFolder,
    moveToFolder,
    openImport,
    importOpenApi,
    openCurl,
    fillFromCurl,
    remove
  }
}
