// 项目图元库的状态与动作：列表、导入、在线绘制、归档和回收站。
// 组件只负责布局；保存、校验、分页和防重入都留在这里，避免模板里散落第二套规则。
import { computed, onBeforeUnmount, reactive, ref, toRaw, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useI18n } from 'vue-i18n'
import { validateSymbolDefinition, type SymbolDefinition } from '../catalog.mjs'
import type { ScadaResource } from '../../runtime/assets.mjs'
import {
  archiveScadaAsset,
  getArchivedScadaAssets,
  getAssetChange,
  restoreScadaAsset,
  saveScadaAsset,
  type ScadaArchivedAsset
} from '../../api/scadaApi'
import { draftFromSymbol, emptySymbolDraft } from '../symbol-editor/symbol-draft.mjs'
import type { SymbolDraft } from '../symbol-editor/symbol-draft-types'

export interface SymbolLibraryIo {
  projectId: () => string
  assets: () => ScadaResource[]
  disabled: () => boolean
  onAssets: (assets: ScadaResource[]) => void
  onDirty: (value: boolean) => void
  onSaving: (value: boolean) => void
  /** 编辑对话框里的变更历史面板；恢复版本后由它自己重新取数。 */
  reloadChanges: () => Promise<void> | void
}

export function useSymbolLibrary(io: SymbolLibraryIo) {
  const { t } = useI18n({ useScope: 'global' })
  const originalContent = ref<ScadaResource['content']>()
  let context = 0
  let archiveRequest = 0
  const dialogVisible = ref(false)
  const recycleVisible = ref(false)
  const saving = ref(false)
  const recycleBusy = ref(false)
  const recycleError = ref('')
  const archived = ref<ScadaArchivedAsset[]>([])
  const archivedTotal = ref(0)
  const archivedPage = ref(1)
  const form = reactive({
    id: '',
    revision: '0',
    code: '',
    name: '',
    category: '项目图库',
    image: ''
  })
  const symbols = computed(() => io.assets().filter((asset) => asset.kind === 'SYMBOL'))
  const catalog = computed(() => symbols.value.map((asset) => definition(asset)))
  // runtime 标记 = 该图元存了模板 / HTML 配方，画布上可按节点参数覆盖后实时求值。
  const items = computed(() =>
    symbols.value.map((asset) => {
      const symbol = definition(asset)
      return {
        asset,
        category: symbol.category,
        runtime: Boolean(symbol.template?.source || symbol.html?.source),
        html: Boolean(symbol.html?.source)
      }
    })
  )

  // 在线绘制：新建走空白草稿，已有图元按当前内容回编；提交后仍走同一条资产保存链路。
  const drawVisible = ref(false)
  const drawTarget = ref<ScadaResource | null>(null)
  const drawDraft = ref<SymbolDraft | null>(null)

  // 项目或组件生命周期改变后，旧异步结果不得写入新项目的界面。
  watch(
    () => io.projectId(),
    () => {
      context++
      archiveRequest++
      dialogVisible.value = false
      recycleVisible.value = false
      drawVisible.value = false
      drawTarget.value = null
      drawDraft.value = null
      saving.value = false
      recycleBusy.value = false
      recycleError.value = ''
      archived.value = []
      archivedTotal.value = 0
      archivedPage.value = 1
      resetForm()
    },
    { flush: 'sync' }
  )
  onBeforeUnmount(() => {
    context++
    archiveRequest++
  })
  watch(dialogVisible, (value) => io.onDirty(value))
  watch(saving, (value) => io.onSaving(value), { immediate: true })

  function definition(asset: ScadaResource): SymbolDefinition {
    return validateSymbolDefinition({ code: asset.code, name: asset.name, ...asset.content })
  }

  function resetForm() {
    originalContent.value = undefined
    Object.assign(form, {
      id: '',
      revision: '0',
      code: '',
      name: '',
      category: '项目图库',
      image: ''
    })
  }

  function safeCode(name: string) {
    const normalized = name
      .replace(/\.[^.]+$/, '')
      .replace(/[^A-Za-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
    return `custom_${normalized || Date.now()}`.slice(0, 80)
  }

  function sanitizeSvg(source: string) {
    const document = new DOMParser().parseFromString(source, 'image/svg+xml')
    if (document.querySelector('parsererror')) throw new Error('SVG 文件格式无效')
    document
      .querySelectorAll('script,foreignObject,iframe,object,embed')
      .forEach((node) => node.remove())
    for (const element of Array.from(document.querySelectorAll('*'))) {
      for (const attribute of Array.from(element.attributes)) {
        const value = attribute.value.trim()
        if (
          /^on/i.test(attribute.name) ||
          ((attribute.name === 'href' || attribute.name.endsWith(':href')) &&
            !value.startsWith('#') &&
            !value.startsWith('data:'))
        ) {
          element.removeAttribute(attribute.name)
        }
      }
    }
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(document.documentElement))}`
  }

  function readDataUrl(file: File) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'))
      reader.onload = () => resolve(String(reader.result))
      reader.readAsDataURL(file)
    })
  }

  async function chooseFile(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file || io.disabled() || saving.value) return
    const current = context
    try {
      if (file.size > 1024 * 1024) throw new Error('图标文件不能超过 1 MiB')
      const svg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')
      if (!svg && !['image/png', 'image/jpeg'].includes(file.type))
        throw new Error('只支持 PNG、JPEG 或 SVG')
      const image = svg ? sanitizeSvg(await file.text()) : await readDataUrl(file)
      if (current !== context || io.disabled() || saving.value) return
      resetForm()
      form.code = safeCode(file.name)
      form.name = file.name.replace(/\.[^.]+$/, '') || '项目图元'
      form.image = image
      dialogVisible.value = true
    } catch (error) {
      if (current === context) ElMessage.error(error instanceof Error ? error.message : String(error))
    }
  }

  function edit(asset: ScadaResource) {
    if (io.disabled() || saving.value) return
    const symbol = definition(asset)
    // 编辑已有图元只改名称和分类，完整保留几何、端口、信号及扩展字段。
    originalContent.value = structuredClone(toRaw(asset.content))
    const image = symbol.parts.find((part) => part.image)?.image ?? ''
    Object.assign(form, {
      id: asset.id,
      revision: asset.revision,
      code: asset.code,
      name: asset.name,
      category: symbol.category,
      image
    })
    dialogVisible.value = true
  }

  function openDraw(asset?: ScadaResource) {
    if (io.disabled() || saving.value) return
    drawTarget.value = asset ?? null
    const draft: SymbolDraft = asset ? draftFromSymbol(asset) : emptySymbolDraft(nextCustomCode())
    if (asset) {
      draft.name = asset.name
      draft.category = definition(asset).category
    }
    drawDraft.value = draft
    drawVisible.value = true
  }

  function nextCustomCode() {
    const taken = new Set(symbols.value.map((asset) => asset.code))
    let index = symbols.value.length + 1
    while (taken.has('custom_' + index)) index += 1
    return 'custom_' + index
  }

  /** 草稿提交：只保存一次，写入后关闭绘制对话框。 */
  async function saveDraft(content: Record<string, unknown>) {
    const target = drawTarget.value
    const draft = drawDraft.value
    if (!draft || saving.value || io.disabled()) return
    const current = context
    const projectId = io.projectId()
    saving.value = true
    try {
      // 落库前仍要过共享严格校验：在线编辑器不能绕过图元协议。
      // 表单里的标识/名称/分类是最终值，编辑器内容不得覆盖它们。
      validateSymbolDefinition({
        ...content,
        code: draft.code,
        name: draft.name,
        category: draft.category
      })
      const state = await saveScadaAsset(projectId, {
        ...(target ? { id: target.id } : {}),
        expectedRevision: target ? target.revision : '0',
        code: draft.code,
        name: draft.name,
        kind: 'SYMBOL',
        content: { ...content, category: draft.category }
      })
      if (current !== context) return
      io.onAssets(state.assets)
      drawVisible.value = false
      ElMessage.success(target ? '项目图元已更新' : '项目图元已创建')
    } catch (error) {
      if (current === context) ElMessage.error(error instanceof Error ? error.message : String(error))
    } finally {
      if (current === context) saving.value = false
    }
  }

  async function save() {
    if (saving.value || io.disabled()) return
    const current = context
    const projectId = io.projectId()
    saving.value = true
    try {
      const content = originalContent.value
        ? {
            ...structuredClone(toRaw(originalContent.value)),
            category: form.category.trim()
          }
        : {
            category: form.category.trim(),
            width: 128,
            height: 128,
            parts: [{ id: 'icon', image: form.image, x: 4, y: 4, width: 120, height: 120 }],
            ports: [],
            signals: []
          }
      validateSymbolDefinition({ code: form.code.trim(), name: form.name.trim(), ...content })
      const state = await saveScadaAsset(projectId, {
        ...(form.id ? { id: form.id } : {}),
        expectedRevision: form.revision,
        code: form.code.trim(),
        name: form.name.trim(),
        kind: 'SYMBOL',
        content
      })
      if (current !== context) return
      io.onAssets(state.assets)
      dialogVisible.value = false
      ElMessage.success(form.id ? '项目图元已更新' : '项目图元已导入')
    } catch (error) {
      if (current === context) ElMessage.error(error instanceof Error ? error.message : String(error))
    } finally {
      if (current === context) saving.value = false
    }
  }

  async function restoreVersion(changeId: string) {
    if (!form.id || saving.value || io.disabled()) return
    const current = context
    const projectId = io.projectId()
    const assetId = form.id
    const expectedRevision = form.revision
    try {
      await ElMessageBox.confirm(t('scada.changeRestoreConfirm'), t('scada.confirmChange'), {
        type: 'warning'
      })
    } catch {
      return
    }
    if (current !== context || assetId !== form.id || saving.value || io.disabled()) return
    saving.value = true
    try {
      const version = await getAssetChange(projectId, assetId, changeId)
      if (current !== context) return
      if (version.assetId !== assetId || version.kind !== 'SYMBOL' || version.code !== form.code) {
        throw new Error(t('scada.assetUnavailable'))
      }
      const state = await saveScadaAsset(projectId, {
        id: assetId,
        expectedRevision,
        kind: 'SYMBOL',
        code: version.code,
        name: version.name,
        content: version.content
      })
      if (current !== context) return
      io.onAssets(state.assets)
      const restored = state.assets.find((asset) => asset.id === assetId)
      // 已持有保存锁，直接刷新草稿，避免被编辑按钮的防重入守卫拦截。
      if (restored) {
        originalContent.value = structuredClone(toRaw(restored.content))
        Object.assign(form, {
          revision: restored.revision,
          name: restored.name,
          category: definition(restored).category
        })
      }
      await io.reloadChanges()
      if (current === context) ElMessage.success(t('scada.changeRestoreDone'))
    } catch (error) {
      if (current === context) ElMessage.error(error instanceof Error ? error.message : String(error))
    } finally {
      if (current === context) saving.value = false
    }
  }

  async function archive(asset: ScadaResource) {
    if (io.disabled() || saving.value) return
    const current = context
    const projectId = io.projectId()
    try {
      await ElMessageBox.confirm(`归档“${asset.name}”？正在使用的图元不能归档。`, '归档项目图元', {
        type: 'warning'
      })
    } catch {
      return
    }
    if (current !== context || io.disabled() || saving.value) return
    saving.value = true
    try {
      const state = await archiveScadaAsset(projectId, {
        id: asset.id,
        expectedRevision: asset.revision
      })
      if (current !== context) return
      io.onAssets(state.assets)
      ElMessage.success('项目图元已归档')
    } catch (error) {
      if (current === context) ElMessage.error(error instanceof Error ? error.message : String(error))
    } finally {
      if (current === context) saving.value = false
    }
  }

  function openRecycle() {
    recycleVisible.value = true
    void loadArchived(1)
  }

  async function loadArchived(page = archivedPage.value) {
    const current = ++archiveRequest
    recycleBusy.value = true
    recycleError.value = ''
    try {
      const result = await getArchivedScadaAssets({
        projectId: io.projectId(),
        kind: 'SYMBOL',
        pageNo: page,
        pageSize: 20
      })
      if (current !== archiveRequest) return
      archived.value = result.list
      archivedTotal.value = Number(result.total)
      archivedPage.value = page
    } catch (error) {
      if (current === archiveRequest)
        recycleError.value = error instanceof Error ? error.message : String(error)
    } finally {
      if (current === archiveRequest) recycleBusy.value = false
    }
  }

  async function restore(asset: ScadaArchivedAsset) {
    if (io.disabled() || saving.value || recycleBusy.value) return
    const current = context
    const projectId = io.projectId()
    saving.value = true
    recycleBusy.value = true
    recycleError.value = ''
    try {
      const state = await restoreScadaAsset(projectId, {
        id: asset.id,
        expectedRevision: asset.revision
      })
      if (current !== context) return
      io.onAssets(state.assets)
      await loadArchived(archivedPage.value)
      if (current === context) ElMessage.success('项目图元已恢复')
    } catch (error) {
      if (current === context)
        recycleError.value = error instanceof Error ? error.message : String(error)
    } finally {
      if (current === context) {
        recycleBusy.value = false
        saving.value = false
      }
    }
  }

  return {
    form,
    originalContent,
    dialogVisible,
    recycleVisible,
    saving,
    recycleBusy,
    recycleError,
    archived,
    archivedTotal,
    archivedPage,
    symbols,
    catalog,
    items,
    drawVisible,
    drawTarget,
    drawDraft,
    resetForm,
    chooseFile,
    edit,
    openDraw,
    saveDraft,
    save,
    restoreVersion,
    archive,
    openRecycle,
    loadArchived,
    restore
  }
}
