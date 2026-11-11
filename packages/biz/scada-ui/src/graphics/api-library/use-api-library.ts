// 接口资产库的状态与动作：Postman 式的列表、编辑、保存、测试和归档。
// 组件只负责布局；协议校验、修订冲突和请求发送都留在这里，避免第二套规则。
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { archiveScadaAsset, saveScadaAsset } from '../../api/scadaApi'
import { canvasRequest } from '../../api/http'
import { validateApiContent, type ScadaResource } from '../../runtime/assets.mjs'
import { openApiContent, openApiOperations, parseOpenApiDocument } from './openapi.mjs'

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
  url: string
  description: string
  headers: ApiHeader[]
  body: string
  testVariables: string
}

export interface ApiLibraryIo {
  projectId: () => string
  assets: () => ScadaResource[]
  disabled: () => boolean
  onAssets: (assets: ScadaResource[]) => void
  onDirty: (value: boolean) => void
  onSaving: (value: boolean) => void
}

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']
const CODE = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/

function emptyForm(): ApiForm {
  return {
    id: '',
    revision: '0',
    code: '',
    name: '',
    method: 'POST',
    url: '',
    description: '',
    headers: [],
    body: '',
    testVariables: '{\n  "value": 1\n}'
  }
}

export function useApiLibrary(io: ApiLibraryIo) {
  const keyword = ref('')
  const dialogVisible = ref(false)
  const form = reactive<ApiForm>(emptyForm())
  const saving = ref(false)
  const testing = ref(false)
  const testResult = ref('')
  const testError = ref('')
  const importVisible = ref(false)
  const importBusy = ref(false)
  // 粘贴 curl：解析结果只回填编辑器，保存入口仍然只有「保存」一处。
  const curlVisible = ref(false)
  let context = 0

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

  watch(dialogVisible, (value) => io.onDirty(value))
  watch(importVisible, (value) => io.onDirty(value))
  watch(curlVisible, (value) => io.onDirty(value))
  watch([saving, importBusy], ([savingValue, importValue]) => io.onSaving(savingValue || importValue), {
    immediate: true
  })
  watch(
    () => io.projectId(),
    () => {
      context++
      dialogVisible.value = false
      importVisible.value = false
      curlVisible.value = false
      saving.value = false
      importBusy.value = false
      testing.value = false
      testResult.value = ''
      testError.value = ''
      Object.assign(form, emptyForm())
    },
    { flush: 'sync' }
  )

  function reset() {
    Object.assign(form, emptyForm())
    testResult.value = ''
    testError.value = ''
  }

  function openCreate() {
    if (io.disabled() || saving.value) return
    reset()
    form.code = nextCode()
    dialogVisible.value = true
  }

  function openEdit(asset: ScadaResource) {
    if (io.disabled() || saving.value) return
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
      url: String(content.url ?? ''),
      description: String(content.description ?? ''),
      headers,
      body: String(content.body ?? ''),
      testVariables: form.testVariables
    })
    testResult.value = ''
    testError.value = ''
    dialogVisible.value = true
  }

  function nextCode() {
    const taken = new Set(apis.value.map((asset) => asset.code))
    let index = apis.value.length + 1
    while (taken.has(`api_${index}`)) index += 1
    return `api_${index}`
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
    if (Object.keys(headers).length) payload.headers = headers
    if (form.body.trim()) payload.body = form.body
    if (form.description.trim()) payload.description = form.description.trim()
    // 浏览器与 JVM 共用同一份接口协议：保存前就拒绝非法方法、URL、头和体。
    validateApiContent(payload)
    return payload
  }

  async function save(test = false) {
    if (saving.value || io.disabled()) return
    const current = context
    const projectId = io.projectId()
    saving.value = true
    testResult.value = ''
    testError.value = ''
    try {
      const payload = content()
      const state = await saveScadaAsset(projectId, {
        ...(form.id ? { id: form.id } : {}),
        expectedRevision: form.id ? form.revision : '0',
        code: form.code.trim(),
        name: form.name.trim(),
        kind: 'API',
        content: payload
      })
      if (current !== context) return
      io.onAssets(state.assets)
      const saved = state.assets.find((asset) => asset.kind === 'API' && asset.code === form.code.trim())
      if (saved) {
        form.id = saved.id
        form.revision = saved.revision
      }
      ElMessage.success(form.id ? '接口资产已更新' : '接口资产已创建')
      if (test) await runTest()
    } catch (error) {
      if (current === context) ElMessage.error(error instanceof Error ? error.message : String(error))
    } finally {
      if (current === context) saving.value = false
    }
  }

  async function runTest() {
    if (!form.id) return
    testing.value = true
    testError.value = ''
    testResult.value = ''
    try {
      const text = form.testVariables.trim()
      let variables: Record<string, unknown> = {}
      if (text) {
        const parsed = JSON.parse(text)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('测试变量需要是 JSON 对象')
        }
        variables = parsed as Record<string, unknown>
      }
      const result = await canvasRequest().post<{
        output?: { status: number; body: string }
      }>({
        url: '/iot/scada-asset/actions',
        params: { projectId: io.projectId() },
        data: { type: 'HTTP_REQUEST', apiKey: form.code.trim(), value: variables }
      })
      testResult.value = result.output
        ? `HTTP ${result.output.status}\n${result.output.body}`
        : JSON.stringify(result, null, 2)
    } catch (error) {
      testError.value = error instanceof Error ? error.message : String(error)
    } finally {
      testing.value = false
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
    headers: { name: string; value: string }[]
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
    const projectId = io.projectId()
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
          const state = await saveScadaAsset(projectId, {
            expectedRevision: '0',
            code,
            name: draft.name,
            kind: 'API',
            content
          })
          if (current !== context) return
          io.onAssets(state.assets)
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
  async function remove(asset: ScadaResource) {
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
      const state = await archiveScadaAsset(io.projectId(), {
        id: asset.id,
        expectedRevision: asset.revision
      })
      if (current !== context) return
      io.onAssets(state.assets)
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
    importVisible,
    importBusy,
    openImport,
    curlVisible,
    openCurl,
    fillFromCurl,
    importOpenApi,
    remove,
    keyword,
    dialogVisible,
    form,
    saving,
    testing,
    testResult,
    testError,
    apis,
    filtered,
    openCreate,
    openEdit,
    close: () => (dialogVisible.value = false),
    save,
    runTest,
  }
}
