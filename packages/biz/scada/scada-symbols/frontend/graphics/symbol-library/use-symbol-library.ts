// 全局图元库的状态与动作：列表、导入、编辑（含绘制）、归档和回收站。
// 组件只负责布局；保存、校验、分页和防重入都留在这里，避免模板里散落第二套规则。
import { ScadaHostApiService, type ScadaArchivedAsset } from '@scada-host/api/scadaApi'
import { canvasIdentityRevision } from '@scada-host/host/identity'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { useSymbolTaxonomy } from '@scada-host/i18n/symbol-taxonomy.ts'
import { validateSymbolDefinition, type SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { imageFileSource } from '../symbol-editor/image-source.mjs'
import type { SymbolDraft } from '../symbol-editor/symbol-draft-types'
import {
    SYMBOL_CANVAS,
    draftFromSymbol,
    emptySymbolDraft
} from '../symbol-editor/symbol-draft.mjs'
import { SYMBOL_PREFIX, isSymbolCode, symbolCodeFromName } from '../symbol-editor/symbol-code.mjs'
import { groupSymbols } from '@scada-kernel/graphics/symbol-taxonomy.mjs'
import { mergeGlobalSymbols } from './global-symbols'
import {
    SYMBOL_MATRIX_PAGE_SIZE,
    SYMBOL_MATRIX_PAGE_SIZES,
    filterSymbolItems,
    flattenSections,
    pageSections
} from './symbol-page.mjs'
import type { SymbolCategoryChoice, SymbolCategoryDisplayName, SymbolDraftForm } from './symbol-library-types'

export interface SymbolLibraryIo {
    assets: () => ScadaResource[]
    disabled: () => boolean
    onAssets: (assets: ScadaResource[]) => void
    onDirty: (value: boolean) => void
    onSaving: (value: boolean) => void
    categoryDisplayName?: SymbolCategoryDisplayName
    /** 编辑对话框里的变更历史面板；恢复版本后由它自己重新取数。 */
    reloadChanges: () => Promise<void> | void
}

export function useSymbolLibrary(io: SymbolLibraryIo) {
    const { t } = useI18n({ useScope: 'global' })
    const api = useService(ScadaHostApiService)
    // 分类与设备族的中文名来自 kernel 的同一份词典（画布调色板与工作台分栏也用它），
    // 这里不复制第二套映射；宿主换语言时由词条覆盖。
    const taxonomy = useSymbolTaxonomy()
    let context = 0
    let archiveRequest = 0
    const editorVisible = ref(false)
    const industrialEditor = ref(false)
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
        category: '共享图库',
        equipmentType: ''
    })
    const allSymbols = computed(() => io.assets().filter((asset) => asset.kind === 'SYMBOL'))
    const symbols = computed(() => allSymbols.value.filter((asset) => asset.content.industrialSymbol === undefined))
    const catalog = computed(() => symbols.value.map((asset) => definition(asset)))
    // runtime 标记 = 该图元存了模板 / HTML 配方，画布上可按节点参数覆盖后实时求值。
    // 分组用的标签也在这里算好：卡片副标题要显示「处理设备 › 池体」而不是原始键
    // `treatment / basin`，而排序与分组规则只有 taxonomy 一处。
    const items = computed(() =>
        symbols.value.map((asset) => {
            const symbol = definition(asset)
            return {
                asset,
                category: symbol.category,
                // 展示名在这里算好（不是渲染时再算）：卡片副标题与分组小节头用的是同一个函数，
                // 换语言后不会出现「标题中文、卡片英文」的两套观感。
                categoryLabel: taxonomy.categoryLabel(symbol.category),
                // 原始设备族键留给 `groupSymbols` 分组，展示名留给卡片。
                equipmentType: symbol.equipmentType ?? '',
                groupLabel: taxonomy.equipmentLabel(symbol.equipmentType ?? '', symbol.category),
                runtime: Boolean(symbol.template?.source || symbol.html?.source),
                html: Boolean(symbol.html?.source)
            }
        })
    )

    /**
     * 按「分类 › 设备族」分好组的条目。
     *
     * 只有真的能分（≥2 个设备族）的分类才有第二层 —— 判断规则在 taxonomy 里，
     * 卡片列表与左侧分栏看到的是同一份分组，不会一边有两级一边只有一级。
     */
    // `otherLabel` 也要跟着语言走：写成常量对象会把 setup 那一刻的文案冻住，
    // 换语言后「其他」这一格仍是旧词（与标题、卡片各用一份映射是同一类事故）。
    const groupOptions = computed(() => ({
        otherLabel: t('scada.symbolsNoFamily'),
        // 分组标题与卡片副标题必须来自同一个函数，否则换语言后会出现
        // 「标题是英文、卡片是中文」这种两套观感。
        categoryLabel: (key: string, fallback: string) => taxonomy.categoryLabel(key, fallback),
        equipmentLabel: (equipment: string, category: string, fallback: string) =>
            taxonomy.equipmentLabel(equipment, category, fallback)
    }))
    const groups = computed(() => groupSymbols(items.value, groupOptions.value))

    /**
     * 图元矩阵的搜索与分页状态。
     *
     * 579 个图元平铺成一屏网格时，找一类只能靠滚动；分页又必须在**筛选之后**切，
     * 否则「命中 3 条」也可能落在第 9 页。两次动作的顺序固定为
     * 「关键词 → 分组 → 切页」，切片与收敛全在 `symbol-page.mjs` 里，组件只管画。
     *
     * 关键词变化一律回到第 1 页：停在第 7 页找一个刚打进去的字，什么都不会发生。
     */
    const keyword = ref('')
    const page = ref(1)
    const pageSize = ref(SYMBOL_MATRIX_PAGE_SIZE)
    const filteredItems = computed(() => filterSymbolItems(items.value, keyword.value))
    // 关键词为空时直接复用 `groups`，不重算一遍分组（579 条分组并不便宜）。
    const filteredGroups = computed(() =>
        keyword.value.trim() ? groupSymbols(filteredItems.value, groupOptions.value) : groups.value
    )
    const view = computed(() => pageSections(filteredGroups.value, page.value, pageSize.value))

    /**
     * 把某条图元翻到它所在的那一页（左侧分栏点选时用）。
     *
     * 只改页码、不碰关键词：分栏选中的条目若被当前关键词挡住，仍然翻过去会把
     * 用户刚打的搜索词偷偷清掉。返回是否找到了这一条 —— 没找到（被筛掉 / 已归档）
     * 时调用方保持原页，列表里的高亮自然也不会出现。
     */
    function pageOf(code: string) {
        if (!code) return 0
        const index = flattenSections(filteredGroups.value).findIndex(
            (item) => item.asset.code === code
        )
        if (index < 0) return 0
        return Math.floor(index / pageSize.value) + 1
    }

    /** 翻到该条目所在的页并返回是否找到了它；找不到（被筛掉 / 已归档）时不动页码。 */
    function reveal(code: string) {
        const target = pageOf(code)
        if (!target) return false
        if (target !== page.value) page.value = target
        return true
    }

    // 唯一编辑入口：新建、导入、编辑都打开同一个图形编辑器，落在对应模式页。
    const editorTarget = ref<ScadaResource | null>(null)
    const editorDraft = ref<SymbolDraft | null>(null)
    const categoryChoices = computed<SymbolCategoryChoice[]>(() => {
        const choices = items.value.map(({ category, equipmentType }) => ({ category, equipmentType }))
        // 新图元的默认分类可能尚无条目，切换后仍可选回。
        const initialCategory = editorDraft.value?.category.trim()
        if (initialCategory && !choices.some((item) => item.category.trim() === initialCategory)) {
            choices.push({ category: initialCategory, equipmentType: '' })
        }
        return groupSymbols(choices, { ...groupOptions.value, includeSingleFamily: true }).map((group) => ({
            value: group.key,
            label: io.categoryDisplayName?.(group.key) ?? group.label,
            children: group.groups.filter((family) => family.key).map((family) => ({
                value: family.key,
                label: io.categoryDisplayName?.(group.key, family.key) ?? family.label
            }))
        }))
    })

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
            keyword.value = ''
            page.value = 1
            pageSize.value = SYMBOL_MATRIX_PAGE_SIZE
            Object.assign(form, { id: '', revision: '0', code: '', name: '', category: '共享图库', equipmentType: '' })
        },
        { flush: 'sync' }
    )
    onBeforeUnmount(() => {
        context++
        archiveRequest++
    })

    // 关键词是从头找：停在第 7 页上打一个字，命中条目只会在第 1 页，什么都不发生。
    watch(keyword, () => {
        page.value = 1
    })
    // 每页条数变了也要回到第 1 页：从 12 条/页换成 48 条/页时，「第 9 页」已经不存在，
    // 收敛虽然会把它拉回末页，但用户的心智是「我现在看的是新的第一屏」。
    watch(pageSize, () => {
        page.value = 1
    })
    // 页码越界由 `pageSections` 收敛（增删 / 归档后总页数会变小）：
    // 这里把收敛结果写回状态，分页条上的当前页才不会和实际内容差一页。
    watch(
        () => view.value.page,
        (next) => {
            if (next !== page.value) page.value = next
        },
        { flush: 'sync' }
    )
    watch(editorVisible, (value) => io.onDirty(value))
    watch(saving, (value) => io.onSaving(value), { immediate: true })

    function definition(asset: ScadaResource): SymbolDefinition {
        return validateSymbolDefinition({ code: asset.code, name: asset.name, ...asset.content })
    }

    /**
     * 名称 → 项目图元标识（`custom_` + 拼音）。**这是图元标识唯一的写入点。**
     *
     * 编辑已有图元时 `taken` 里会有它自己：`symbolCodeFromName` 比的是「前缀之后的主体」，
     * 名称没变就派生出同一个标识，序号不会被自己顶成 `2`。
     */
    function derivedCode(name: string) {
        return symbolCodeFromName(name, allSymbols.value.map((asset) => asset.code))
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
            // 导入的文件名就是名称：标识按它派生，不再是 `custom_1` 这种与名字无关的序号。
            const name = file.name.replace(/\.[^.]+$/, '') || '全局图元'
            const draft: SymbolDraft = {
                ...emptySymbolDraft(derivedCode(name)),
                name,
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
    function openEditor(asset?: ScadaResource, industrial = false) {
        if (io.disabled() || saving.value) return
        // 新建：名称先空着，标识也只有前缀（`custom_`），等用户填名称后由 `syncCode` 派生。
        // 不编 `custom_untitled` 之类回退名 —— 那会跟着发布进库，而标识落库后不可改。
        if (!asset) {
            const draft = emptySymbolDraft(SYMBOL_PREFIX, '')
            if (industrial) draft.category = '3D'
            return openEditorWith(null, draft, '', industrial)
        }
        const symbol = definition(asset)
        const draft = draftFromSymbol(asset)
        draft.name = asset.name
        draft.category = symbol.category
        openEditorWith(asset, draft, symbol.equipmentType)
    }

    function openEditorWith(asset: ScadaResource | null, draft: SymbolDraft, equipmentType = '', industrial = false) {
        editorTarget.value = asset
        industrialEditor.value = asset ? asset.content.industrialSymbol !== undefined : industrial
        editorDraft.value = draft
        Object.assign(form, {
            id: asset?.id ?? '',
            revision: asset?.revision ?? '0',
            code: draft.code,
            name: draft.name,
            category: draft.category,
            equipmentType
        })
        editorVisible.value = true
    }

    /**
     * 名称变了就把标识跟着重算，**仅限新建**。
     *
     * 已有图元的标识已经落库：它被画面节点 `node.symbol`、复合图元的依赖快照与
     * `base_node_relation` 按值引用，改名再改标识等于让这些引用集体悬空，
     * 而服务端也会以「资产标识与类型不可修改」拒掉。所以这一条只在 `form.id` 为空时生效。
     *
     * `flush: 'sync'`：对话框里名称与标识是同一屏的两个输入框，异步刷新会让用户
     * 在「名称已经改了、标识还是旧的」那一帧里点保存。
     */
    watch(
        () => form.name,
        () => {
            if (form.id) return
            const next = derivedCode(form.name)
            form.code = next
            // 草稿也要跟着换：`symbolContentFromDraft` 会校验 `draft.code`，
            // 而「从组件图元还原」那条路径读的也是草稿。
            if (editorDraft.value) editorDraft.value.code = next
        },
        { flush: 'sync' }
    )

    /** 草稿提交：编辑器只交内容，标识与名称以表单为准，保存一次后关闭对话框。 */
    async function saveDraft(content: Record<string, unknown>) {
        const draft = editorDraft.value
        if (!draft || saving.value || io.disabled()) return
        // 新建时标识由名称派生：名称为空 / 只有符号 → `custom_` 后面没内容。
        // 这一句必须在这里报：`custom_` 本身能过 `SYMBOL_CODE` 与图元校验，
        // 让它落库就是一条「看起来有标识、其实没有」的脏数据。
        if (!isSymbolCode(form.code)) {
            ElMessage.error('请填写名称：图元标识由名称自动转拼音生成')
            return
        }
        const current = context
        const target = editorTarget.value
        const definitionContent: Record<string, unknown> = { ...content, category: form.category }
        if (form.equipmentType) {
            definitionContent.equipmentType = form.equipmentType
        } else {
            delete definitionContent.equipmentType
        }
        saving.value = true
        try {
            // 落库前仍要过共享严格校验：在线编辑器不能绕过图元协议。
            validateSymbolDefinition({
                ...definitionContent,
                code: form.code,
                name: form.name
            })
            const state = await api.saveGlobalSymbol({
                ...(form.id ? { id: form.id } : {}),
                expectedRevision: form.revision,
                code: form.code,
                name: form.name,
                kind: 'SYMBOL',
                content: definitionContent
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
            const version = await api.getGlobalSymbolChange(assetId, changeId)
            if (current !== context) return
            if (version.assetId !== assetId || version.kind !== 'SYMBOL' || version.code !== form.code) {
                throw new Error(t('scada.assetUnavailable'))
            }
            const state = await api.saveGlobalSymbol({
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
                    category: symbol.category,
                    equipmentType: symbol.equipmentType ?? ''
                })
                editorTarget.value = restored
                industrialEditor.value = restored.content.industrialSymbol !== undefined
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
            const state = await api.archiveGlobalSymbol({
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
            const result = await api.getArchivedGlobalSymbols({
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
            const state = await api.restoreGlobalSymbol({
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
        categoryChoices,
        editorVisible,
        industrialEditor,
        recycleVisible,
        saving,
        recycleBusy,
        recycleError,
        archived,
        archivedTotal,
        archivedPage,
        allSymbols,
        symbols,
        catalog,
        items,
        groups,
        keyword,
        page,
        pageSize,
        pageSizes: SYMBOL_MATRIX_PAGE_SIZES,
        filteredItems,
        view,
        reveal,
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
