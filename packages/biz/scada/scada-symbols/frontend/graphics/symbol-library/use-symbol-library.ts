// 全局图元库的状态与动作：列表、导入、编辑（含绘制）、归档和回收站。
// 组件只负责布局；保存、校验、分页和防重入都留在这里，避免模板里散落第二套规则。
import {
    archiveGlobalSymbol,
    getArchivedGlobalSymbols,
    getGlobalSymbolChange,
    restoreGlobalSymbol,
    saveGlobalSymbol,
    type ScadaArchivedAsset
} from '@scada-host/api/scadaApi'
import { canvasIdentityRevision } from '@scada-host/host/identity'
import { validateSymbolDefinition, type SymbolDefinition } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { imageFileSource } from '../symbol-editor/image-source.mjs'
import type { SymbolDraft } from '../symbol-editor/symbol-draft-types'
import {
    SYMBOL_CANVAS,
    draftFromSymbol,
    emptySymbolDraft,
    nextCustomSymbolCode
} from '../symbol-editor/symbol-draft.mjs'
import { mergeGlobalSymbols } from './global-symbols'
import type { SymbolDraftForm } from './symbol-library-types'

export interface SymbolLibraryIo {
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
    let context = 0
    let archiveRequest = 0
    const editorVisible = ref(false)
    const recycleVisible = ref(false)
    const saving = ref(false)
    const recycleBusy = ref(false)
    const recycleError = ref('')
    const archived = ref<ScadaArchivedAsset[]>([])
    const archivedTotal = ref(0)
    const archivedPage = ref(1)
    // 编辑对话框的元数据：与几何同一次提交，标识由系统分配、名称与分类可改。
    const form = reactive<SymbolDraftForm>({
        id: '',
        revision: '0',
        code: '',
        name: '',
        category: '共享图库'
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

    // 唯一编辑入口：新建、导入、编辑都打开同一个图形编辑器，落在对应模式页。
    const editorTarget = ref<ScadaResource | null>(null)
    const editorDraft = ref<SymbolDraft | null>(null)

    // 租户或组件生命周期改变后，旧异步结果不得写入新会话的界面。
    watch(
        () => canvasIdentityRevision().value,
        () => {
            context++
            archiveRequest++
            editorVisible.value = false
            recycleVisible.value = false
            editorTarget.value = null
            editorDraft.value = null
            saving.value = false
            recycleBusy.value = false
            recycleError.value = ''
            archived.value = []
            archivedTotal.value = 0
            archivedPage.value = 1
            Object.assign(form, { id: '', revision: '0', code: '', name: '', category: '共享图库' })
        },
        { flush: 'sync' }
    )
    onBeforeUnmount(() => {
        context++
        archiveRequest++
    })
    watch(editorVisible, (value) => io.onDirty(value))
    watch(saving, (value) => io.onSaving(value), { immediate: true })

    function definition(asset: ScadaResource): SymbolDefinition {
        return validateSymbolDefinition({ code: asset.code, name: asset.name, ...asset.content })
    }

    function nextCustomCode() {
        return nextCustomSymbolCode(symbols.value.map((asset) => asset.code))
    }

    /** 导入图标也是新建图元：文件变成草稿里的图片部件，随后在同一个编辑器里继续改。 */
    async function importFile(event: Event) {
        const input = event.target as HTMLInputElement
        const file = input.files?.[0]
        input.value = ''
        if (!file || io.disabled() || saving.value) return
        const current = context
        try {
            const image = await imageFileSource(file)
            if (current !== context) return
            const draft: SymbolDraft = {
                ...emptySymbolDraft(nextCustomCode()),
                name: file.name.replace(/\.[^.]+$/, '') || '全局图元',
                parts: [
                    { id: 'icon', image, x: 4, y: 4, width: SYMBOL_CANVAS.width - 8, height: SYMBOL_CANVAS.height - 8 }
                ]
            }
            openEditorWith(null, draft)
        } catch (error) {
            if (current === context) ElMessage.error(error instanceof Error ? error.message : String(error))
        }
    }

    /**
     * 唯一编辑入口：新建传空白草稿，已有图元按当前内容回编。
     * 元数据与几何在同一次保存里提交，不再区分「编辑」与「绘制」两条链路。
     */
    function openEditor(asset?: ScadaResource) {
        if (io.disabled() || saving.value) return
        if (!asset) return openEditorWith(null, emptySymbolDraft(nextCustomCode()))
        const symbol = definition(asset)
        const draft = draftFromSymbol(asset)
        draft.name = asset.name
        draft.category = symbol.category
        openEditorWith(asset, draft)
    }

    function openEditorWith(asset: ScadaResource | null, draft: SymbolDraft) {
        editorTarget.value = asset
        editorDraft.value = draft
        Object.assign(form, {
            id: asset?.id ?? '',
            revision: asset?.revision ?? '0',
            code: draft.code,
            name: draft.name,
            category: draft.category
        })
        editorVisible.value = true
    }

    /** 草稿提交：编辑器只交内容，标识与名称以表单为准，保存一次后关闭对话框。 */
    async function saveDraft(content: Record<string, unknown>) {
        const draft = editorDraft.value
        if (!draft || saving.value || io.disabled()) return
        const current = context
        const target = editorTarget.value
        saving.value = true
        try {
            // 落库前仍要过共享严格校验：在线编辑器不能绕过图元协议。
            validateSymbolDefinition({
                ...content,
                code: form.code,
                name: form.name,
                category: form.category
            })
            const state = await saveGlobalSymbol({
                ...(form.id ? { id: form.id } : {}),
                expectedRevision: form.revision,
                code: form.code,
                name: form.name,
                kind: 'SYMBOL',
                content: { ...content, category: form.category }
            })
            if (current !== context) return
            io.onAssets(mergeGlobalSymbols(io.assets(), state))
            editorVisible.value = false
            ElMessage.success(target ? '全局图元已更新' : '全局图元已创建')
        } catch (error) {
            if (current === context) ElMessage.error(error instanceof Error ? error.message : String(error))
        } finally {
            if (current === context) saving.value = false
        }
    }

    async function restoreVersion(changeId: string) {
        if (!form.id || saving.value || io.disabled()) return
        const current = context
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
            const version = await getGlobalSymbolChange(assetId, changeId)
            if (current !== context) return
            if (version.assetId !== assetId || version.kind !== 'SYMBOL' || version.code !== form.code) {
                throw new Error(t('scada.assetUnavailable'))
            }
            const state = await saveGlobalSymbol({
                id: assetId,
                expectedRevision,
                kind: 'SYMBOL',
                code: version.code,
                name: version.name,
                content: version.content
            })
            if (current !== context) return
            io.onAssets(mergeGlobalSymbols(io.assets(), state))
            const restored = state.find((asset) => asset.id === assetId)
            // 已持有保存锁，直接刷新草稿，避免被编辑按钮的防重入守卫拦截。
            if (restored) {
                const symbol = definition(restored)
                Object.assign(form, {
                    revision: restored.revision,
                    name: restored.name,
                    category: symbol.category
                })
                editorTarget.value = restored
                const draft = draftFromSymbol(restored)
                draft.name = restored.name
                draft.category = symbol.category
                editorDraft.value = draft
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
        try {
            await ElMessageBox.confirm(`归档“${asset.name}”？正在使用的图元不能归档。`, '归档全局图元', {
                type: 'warning'
            })
        } catch {
            return
        }
        if (current !== context || io.disabled() || saving.value) return
        saving.value = true
        try {
            const state = await archiveGlobalSymbol({
                id: asset.id,
                expectedRevision: asset.revision
            })
            if (current !== context) return
            io.onAssets(mergeGlobalSymbols(io.assets(), state))
            ElMessage.success('全局图元已归档')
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
            const result = await getArchivedGlobalSymbols({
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
        saving.value = true
        recycleBusy.value = true
        recycleError.value = ''
        try {
            const state = await restoreGlobalSymbol({
                id: asset.id,
                expectedRevision: asset.revision
            })
            if (current !== context) return
            io.onAssets(mergeGlobalSymbols(io.assets(), state))
            await loadArchived(archivedPage.value)
            if (current === context) ElMessage.success('全局图元已恢复')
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
        editorVisible,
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
        editorDraft,
        importFile,
        openEditor,
        saveDraft,
        restoreVersion,
        archive,
        openRecycle,
        loadArchived,
        restore
    }
}
