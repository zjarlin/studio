import { computed, reactive, ref } from 'vue'
import type { ScadaResource } from '../workspace/desktop'
import { scadaClient, type ScadaViewState } from '../workspace/desktop'
import {
  applyDashboardCommands,
  dashboardTemplates,
  emptyDashboard,
  validateDashboard
} from './dashboard.mjs'
import type { DashboardDocument } from './dashboard.mjs'

/** 项目内可用作大屏引用的组态画面。 */
export interface DashboardScreenOption {
  id: string
  name: string
  revision: string
  editor: 'drawing' | 'unsupported'
  legacy: boolean
}

export interface DashboardResourceInput {
  id?: string
  expectedRevision: string
  code: string
  name: string
  kind: 'DASHBOARD'
  content: Record<string, unknown>
}

export function useDashboardWorkspace() {
  const loading = ref(false)
  const saving = ref(false)
  const error = ref('')
  const conflict = ref(false)
  const dirty = ref(false)
  const assets = ref<ScadaResource[]>([])
  const revision = ref('')
  const current = ref<DashboardDocument>()
  const currentId = ref('')
  const currentName = ref('')
  const currentCode = ref('')

  const dashboards = computed(() =>
    assets.value
      .filter((asset) => asset.kind === 'DASHBOARD')
      .map((asset) => ({ id: asset.id, code: asset.code, name: asset.name, revision: asset.revision }))
      .sort((left, right) => left.name.localeCompare(right.name))
  )
  const variables = computed(() => assets.value.filter((asset) => asset.kind === 'VARIABLE'))
  const screens = computed<DashboardScreenOption[]>(() =>
    assets.value
      .filter((asset) => asset.kind === 'SCREEN')
      .map((asset) => ({
        id: typeof asset.content?.id === 'string' ? asset.content.id : asset.code,
        name: asset.name,
        revision: asset.revision,
        editor: (asset.content?.scadaDrawing ? 'drawing' : 'unsupported') as 'drawing' | 'unsupported',
        legacy: !asset.content?.scadaDrawing
      }))
  )

  async function load(projectId: string) {
    if (!projectId) {
      assets.value = []
      return
    }
    loading.value = true
    error.value = ''
    try {
      const state: ScadaViewState = await scadaClient.scadaViews({ projectId, action: 'assets' })
      assets.value = state.assets ?? []
      revision.value = state.revision ?? ''
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
      loading.value = false
    }
  }

  /** 打开已存在的大屏；内容来自同一份资产快照，不做本地缓存。 */
  function open(code: string) {
    const asset = assets.value.find((item) => item.kind === 'DASHBOARD' && item.code === code)
    if (!asset) return false
    try {
      current.value = validateDashboard(asset.content)
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
      return false
    }
    currentId.value = asset.id
    currentName.value = asset.name
    currentCode.value = asset.code
    dirty.value = false
    conflict.value = false
    return true
  }

  function createFromTemplate(projectId: string, templateId: string, name: string) {
    void projectId
    const template = dashboardTemplates().find((item) => item.id === templateId) ?? dashboardTemplates()[0]
    const document = applyDashboardCommands(template.dashboard(), [{ op: 'canvas', patch: {}, title: name }])
    current.value = document
    currentId.value = ''
    currentName.value = name
    currentCode.value = ''
    dirty.value = true
    conflict.value = false
    return document
  }

  function createEmpty(name: string) {
    current.value = applyDashboardCommands(emptyDashboard(), [{ op: 'canvas', patch: {}, title: name }])
    currentId.value = ''
    currentName.value = name
    currentCode.value = ''
    dirty.value = true
    conflict.value = false
  }

  function change(next: DashboardDocument) {
    current.value = next
    dirty.value = true
  }

  function dashboardCode(name: string) {
    const normalized = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
    return normalized || `dashboard-${Date.now().toString(36)}`
  }

  async function save(projectId: string) {
    if (!current.value || saving.value) return false
    saving.value = true
    error.value = ''
    try {
      const resource: DashboardResourceInput = {
        id: currentId.value || undefined,
        expectedRevision: currentId.value ? revisionOf(currentId.value) : '0',
        code: currentCode.value || dashboardCode(currentName.value),
        name: currentName.value,
        kind: 'DASHBOARD',
        content: current.value as unknown as Record<string, unknown>
      }
      const state: ScadaViewState = await scadaClient.scadaViews({
        projectId,
        action: 'save-asset',
        resource
      })
      assets.value = state.assets ?? assets.value
      revision.value = state.revision ?? revision.value
      const saved = (state.assets ?? []).find((item) => item.kind === 'DASHBOARD' && item.code === resource.code)
      if (saved) {
        currentId.value = saved.id
        currentCode.value = saved.code
      }
      dirty.value = false
      conflict.value = false
      return true
    } catch (cause) {
      const status = (cause as { status?: number }).status
      // 修订冲突必须保留本地草稿，让使用者重新加载后再决定是否覆盖。
      conflict.value = status === 409
      error.value = cause instanceof Error ? cause.message : String(cause)
      return false
    } finally {
      saving.value = false
    }
  }

  async function remove(projectId: string, id: string) {
    error.value = ''
    try {
      const state: ScadaViewState = await scadaClient.scadaViews({
        projectId,
        action: 'delete-asset',
        id,
        expectedRevision: revisionOf(id)
      })
      assets.value = state.assets ?? assets.value
      revision.value = state.revision ?? revision.value
      if (currentId.value === id) {
        current.value = undefined
        currentId.value = ''
        currentCode.value = ''
        dirty.value = false
      }
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
      return false
    }
  }

  function rename(name: string) {
    currentName.value = name
    dirty.value = true
    if (current.value) {
      current.value = applyDashboardCommands(current.value, [{ op: 'canvas', patch: {}, title: name }])
    }
  }

  function revisionOf(id: string) {
    return assets.value.find((item) => item.id === id)?.revision ?? '0'
  }

  return reactive({
    loading,
    saving,
    error,
    conflict,
    dirty,
    assets,
    revision,
    current,
    currentId,
    currentName,
    currentCode,
    dashboards,
    variables,
    screens,
    load,
    open,
    createFromTemplate,
    createEmpty,
    change,
    save,
    remove,
    rename
  })
}
