import { computed, onBeforeUnmount, ref, toRaw, watch, type ComputedRef } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { ElMessageBox } from 'element-plus'
import request from '../host/request'
import { useI18n } from '../host/i18n'
import type { ScadaResource } from './desktop'

/** 控制逻辑编辑器沿用项目资产身份、乐观修订与回收站，草稿只属于当前项目。 */
export function useControlLogicAssets(
  projectId: ComputedRef<string>,
  content: ComputedRef<Record<string, unknown>>,
  apply: (content: Record<string, unknown>) => void,
  initial: Record<string, unknown>
) {
  const { t } = useI18n()
  const assets = ref<ScadaResource[]>([])
  const variables = ref<ScadaResource[]>([])
  const selectedId = ref('')
  const code = ref('')
  const name = ref('')
  const busy = ref(false)
  const error = ref('')
  const baseline = ref('')
  const archived = ref<{ id: string; code: string; name: string; revision: string }[]>([])
  const recycleVisible = ref(false)
  const recyclePage = ref(1)
  const recycleTotal = ref(0)
  let generation = 0
  const selected = computed(() => assets.value.find((asset) => asset.id === selectedId.value))
  const snapshot = () => JSON.stringify({ code: code.value, name: name.value, content: content.value })
  const dirty = computed(() => baseline.value !== snapshot())
  const accept = () => { baseline.value = snapshot() }
  async function discard() {
    if (!dirty.value) return true
    try {
      await ElMessageBox.confirm(t('scada.controlAssetDiscard'), t('scada.controlAssetDiscardTitle'), {
        confirmButtonText: t('scada.controlAssetDiscardConfirm'), cancelButtonText: t('scada.controlAssetContinue'), type: 'warning'
      })
      return true
    } catch { return false }
  }
  function fresh() {
    selectedId.value = ''
    code.value = ''
    name.value = ''
    apply(structuredClone(initial))
    accept()
  }
  async function create() {
    if (busy.value || !await discard()) return
    fresh()
  }
  async function select(id: string) {
    if (busy.value || !await discard()) return
    const asset = assets.value.find((item) => item.id === id)
    if (!asset) return
    selectedId.value = asset.id
    code.value = asset.code
    name.value = asset.name
    apply(structuredClone(toRaw(asset.content)))
    accept()
  }
  async function load() {
    if (busy.value || !await discard()) return
    await fetchAssets()
  }
  async function fetchAssets() {
    const token = ++generation
    const project = projectId.value
    busy.value = true
    error.value = ''
    try {
      const state = await request.get<{ assets: ScadaResource[] }>({ url: '/iot/scada-asset/state', params: { projectId: project } })
      if (token !== generation) return
      variables.value = (state.assets ?? []).filter((asset) => asset.kind === 'VARIABLE')
      assets.value = (state.assets ?? []).filter((asset) => asset.kind === 'CONTROL_LOGIC')
      const first = assets.value.find((asset) => asset.id === selectedId.value) ?? assets.value[0]
      fresh()
      if (first) {
        selectedId.value = first.id
        code.value = first.code
        name.value = first.name
        apply(structuredClone(toRaw(first.content)))
        accept()
      }
    } catch (cause) {
      if (token === generation) error.value = String((cause as Error).message ?? cause)
    } finally {
      if (token === generation) busy.value = false
    }
  }
  async function save() {
    if (!projectId.value || busy.value) return
    busy.value = true
    error.value = ''
    const token = generation
    const project = projectId.value
    const submitted = snapshot()
    try {
      const state = await request.put<{ assets: ScadaResource[] }>({
        url: '/iot/scada-asset/resource', params: { projectId: project },
        data: { id: selected.value?.id, expectedRevision: selected.value?.revision ?? '0',
          code: code.value.trim(), name: name.value.trim(), kind: 'CONTROL_LOGIC', content: content.value }
      })
      if (token !== generation) return
      variables.value = state.assets.filter((asset) => asset.kind === 'VARIABLE')
      assets.value = state.assets.filter((asset) => asset.kind === 'CONTROL_LOGIC')
      selectedId.value = assets.value.find((asset) => asset.code === code.value.trim())?.id ?? ''
      baseline.value = submitted
    } catch (cause) {
      if (token === generation) error.value = String((cause as Error).message ?? cause)
    } finally {
      if (token === generation) busy.value = false
    }
  }
  async function archive() {
    if (!selected.value || busy.value || !await discard()) return
    try {
      await ElMessageBox.confirm(t('scada.controlAssetArchiveConfirm'), t('scada.controlAssetArchiveTitle'), { type: 'warning' })
    } catch { return }
    busy.value = true
    error.value = ''
    try {
      await request.post({ url: '/iot/scada-asset/delete-resource', params: { projectId: projectId.value },
        data: { id: selected.value.id, expectedRevision: selected.value.revision } })
      fresh()
      await fetchAssets()
    } catch (cause) { error.value = String((cause as Error).message ?? cause) }
    finally { busy.value = false }
  }
  async function loadArchived(page = 1) {
    if (!projectId.value || busy.value) return
    busy.value = true
    error.value = ''
    try {
      const result = await request.get<{ list: typeof archived.value; total: number }>({
        url: '/iot/scada-asset/archived', params: { projectId: projectId.value, kind: 'CONTROL_LOGIC', pageNo: page, pageSize: 20 }
      })
      archived.value = result.list
      recycleTotal.value = result.total
      recyclePage.value = page
      recycleVisible.value = true
    } catch (cause) { error.value = String((cause as Error).message ?? cause) }
    finally { busy.value = false }
  }
  async function restore(asset: typeof archived.value[number]) {
    if (busy.value || !await discard()) return
    busy.value = true
    error.value = ''
    try {
      await request.post({ url: '/iot/scada-asset/restore-resource', params: { projectId: projectId.value },
        data: { id: asset.id, expectedRevision: asset.revision } })
      recycleVisible.value = false
      selectedId.value = asset.id
      await fetchAssets()
    } catch (cause) { error.value = String((cause as Error).message ?? cause) }
    finally { busy.value = false }
  }
  watch(projectId, (project) => {
    generation++
    assets.value = []
    variables.value = []
    archived.value = []
    recycleVisible.value = false
    busy.value = false
    fresh()
    if (project) void fetchAssets()
  }, { immediate: true })
  onBeforeRouteLeave(() => busy.value ? false : discard())
  onBeforeRouteUpdate((to, from) => to.query.project === from.query.project ? true : busy.value ? false : discard())
  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (dirty.value || busy.value) { event.preventDefault(); event.returnValue = '' }
  }
  window.addEventListener('beforeunload', beforeUnload)
  onBeforeUnmount(() => { generation++; window.removeEventListener('beforeunload', beforeUnload) })
  return { assets, variables, selectedId, selected, code, name, busy, error, dirty, create, select, save, archive, load,
    archived, recycleVisible, recyclePage, recycleTotal, loadArchived, restore }
}
