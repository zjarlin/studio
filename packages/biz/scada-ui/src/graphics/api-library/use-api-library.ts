// 接口资产库的状态与动作：Postman 式的列表、编辑、保存、测试和归档。
// 组件只负责布局；协议校验、修订冲突和请求发送都留在这里，避免第二套规则。
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { archiveScadaAsset, saveScadaAsset } from '../../api/scadaApi'
import { canvasRequest } from '../../api/http'
import { validateApiContent, type ScadaResource } from '../../runtime/assets.mjs'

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
  watch(saving, (value) => io.onSaving(value), { immediate: true })
  watch(
    () => io.projectId(),
    () => {
      context++
      dialogVisible.value = false
      saving.value = false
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

  async function archive(asset: ScadaResource) {
    if (io.disabled() || saving.value) return
    try {
      await ElMessageBox.confirm(`归档接口「${asset.name}」？画面里引用它的动作会立即失效。`, '归档接口', {
        type: 'warning',
        confirmButtonText: '归档',
        cancelButtonText: '取消'
      })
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
      ElMessage.success('接口资产已归档')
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
    apis,
    filtered,
    openCreate,
    openEdit,
    close: () => (dialogVisible.value = false),
    save,
    runTest,
    archive
  }
}
