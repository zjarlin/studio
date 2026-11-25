// 接口资产库的状态与动作：Postman 式的列表、编辑、保存、测试和归档。
// 组件只负责布局；协议校验、修订冲突和请求发送都留在这里，避免第二套规则。
// 落库与调用都走宿主注入的端口（ApiLibraryPorts），包本身不认识任何业务项目。
import { computed, onScopeDispose, reactive, ref, watch, type ComputedRef, type Ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { validateApiContent } from '../api-content.mjs'
import type { ApiAsset, ApiLibraryPorts } from '../types'
import { openApiContent, openApiOperations, parseOpenApiDocument } from '../openapi.mjs'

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
}

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']
const CODE = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/

/** 文件接口由图元上传/下载入口验证，文本测试端口不能执行。 */
export function apiTestUnavailableReason(form: ApiForm): string {
  return form.transport === 'host' && (form.requestType === 'multipart' || form.responseType === 'blob')
    ? '文件接口请保存后在图元中测试上传或下载；此处只支持 JSON/文本测试。'
    : ''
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
    logic: ''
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
  // 粘贴 curl：解析结果只回填编辑器，保存入口仍然只有「保存」一处。
  const curlVisible = ref(false)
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
  }
  onScopeDispose(invalidateContext)

  const apis = computed(() => io.assets().filter((asset) => asset.kind === 'API'))
  const filtered = computed(() => {
    const query = keyword.value.trim().toLowerCase()
    if (!query) return apis.value
    return apis.value.filter((asset) => {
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
  watch([saving, importBusy], ([savingValue, importValue]) => io.onSaving(savingValue || importValue), {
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
    form.code = nextCode()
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

  function nextCode() {
    const taken = new Set(apis.value.map((asset) => asset.code))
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
    // 浏览器与 JVM 共用同一份接口协议：保存前就拒绝非法方法、URL、头和体。
    validateApiContent(payload)
    return payload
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
      ElMessage.success(creating ? '接口资产已创建' : '接口资产已更新')
      if (test) await runTest()
    } catch (error) {
      if (current === context) ElMessage.error(error instanceof Error ? error.message : String(error))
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
    form.code = nextCode()
    form.name = draft.name.slice(0, 80)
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
        ElMessage.success(`已导入 ${created} 个接口资产`)
      } else {
        ElMessage.warning(
          `已导入 ${created} 个，失败 ${failures.length} 个：${failures.slice(0, 3).join('；')}`
        )
      }
    } catch (error) {
      if (current === context) ElMessage.error(error instanceof Error ? error.message : String(error))
    } finally {
      if (current === context) importBusy.value = false
    }
  }

  /** 从接口库真正移除资产：仍被画面/事件引用时后端会拒绝并告知引用方。 */
  async function remove(asset: ApiAsset) {
    if (io.disabled() || saving.value) return
    try {
      await ElMessageBox.confirm(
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
      ElMessage.success('接口资产已删除')
    } catch (error) {
      if (current === context) ElMessage.error(error instanceof Error ? error.message : String(error))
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
    openImport,
    importOpenApi,
    openCurl,
    fillFromCurl,
    remove
  }
}
