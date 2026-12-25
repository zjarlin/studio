<script setup lang="ts">
import { useMessageBox } from '@zjarlin/ui-ports/host/message'
import { UiButton, UiSelect, UiOption, UiInput, UiEmpty, UiPagination } from '@zjarlin/ui-overlay'
import CardMatrix from '@zjarlin/ui-compose/card-matrix'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue'
import { API_MATRIX_PAGE_SIZES, matrixPage } from '../api-matrix.mjs'
import { useApiLibrary } from '../composables/use-api-library.ts'
import type { ApiAsset, ApiLibraryPorts } from '../types.ts'
import ApiAssetCard from './ApiAssetCard.vue'
import ApiEditDialog from './ApiEditDialog.vue'
import ApiImportDialog from './ApiImportDialog.vue'
import CurlImportDialog from './CurlImportDialog.vue'
// 接口库整页：矩阵、搜索、新建、编辑、测试、OpenAPI / curl 导入与删除共用一份资产保存链路。
// 资产从哪来（项目、应用、工作区）由宿主传入，包只按 API 类型过滤并使用注入的端口落库/调用。
// 展示成卡片矩阵而不是表格：接口资产的识别点是「方法 + 名称 + URL」这一组短信息，
// 表格的固定列宽会把长 URL 压成省略号，矩阵按内容自适应反而一眼能扫完整地址。
// `folders` 是字典（`id → 文件夹`）：容器与卡片/对话框按 id 查找，下拉则要遍历列表。
// 模板里直接 `v-for="folder in folders"` 展开的是键值对数组，`folder.id` 恒为 undefined ——
// 下拉项因此既没有名字也没有值。这里只做一次 `Object.values()`，字典仍是唯一真源。
const folderList = computed(() => Object.values(folders))
const props = withDefaults(
    defineProps<{
        /** 调用上下文标识；变化时自动关闭对话框并清空草稿。 */
        contextId: string
        assets: ApiAsset[]
        disabled?: boolean
        /** 宿主端口：保存、删除与在线调用；缺任意一项都无法工作。 */
        ports: ApiLibraryPorts
        /** 调用逻辑编辑器（可选）：宿主已有 Monaco 时传进来；不传则用纯文本域。 */
        logicEditor?: Component
        /** 左侧分栏选中的接口标识：矩阵里该条高亮并滚到可见处。 */
        selectedCode?: string
        /**
         * 是否接管 Cmd/Ctrl+O。
         *
         * 宿主用 `v-show` 切页签时本面板一直是挂载着的：不掌握"我现在是不是当前页签"，
         * 就会在图元页签里把浏览器的「打开文件」抢走。宿主按当前页签传这个开关，
         * 默认 true 只是为了让单独使用本面板的容器不必额外接线。
         */
        shortcutActive?: boolean
    }>(),
    { disabled: false, selectedCode: '', shortcutActive: true }
)
const emit = defineEmits<{
    assets: [assets: ApiAsset[]]
    dirty: [value: boolean]
    saving: [value: boolean]
}>()
const {
    METHODS,
    importVisible,
    importBusy,
    openImport,
    importOpenApi,
    curlVisible,
    openCurl,
    fillFromCurl,
    remove,
    syncBusy,
    syncSummary,
    syncAvailable,
    syncFromBackend,
    keyword,
    dialogVisible,
    form,
    saving,
    testing,
    testResult,
    testError,
    logicRunning,
    logicResult,
    logicError,
    runLogicTest,
    apis,
    filtered,
    openCreate,
    openEdit,
    save,
    folders,
    selectedFolderId,
    folderName,
    selectFolder,
    createFolder,
    moveToFolder
} = useApiLibrary({
    contextId: () => props.contextId,
    assets: () => props.assets,
    disabled: () => Boolean(props.disabled),
    onAssets: (assets) => emit('assets', assets),
    onDirty: (value) => emit('dirty', value),
    onSaving: (value) => emit('saving', value),
    ports: props.ports
})
/** 面板根节点：快捷键要靠它判断自己现在是不是可见页签（见 `shortcutBlocked`）。 */
const libraryRoot = ref<HTMLElement | null>(null)
/** 新建文件夹对话框里的待输入名称。 */
const newFolderName = ref('')
/* --------------------------- Cmd/Ctrl+O 导入 curl ---------------------------
 * 在线 Postman 的肌肉记忆是「Cmd+O 打开一条请求」，这里落到「粘贴 curl 建接口」：
 * 只有一条输入框、粘完直接进表单填方法/地址/头/体，比先点按钮再找入口少两步。
 * 浏览器默认的 Cmd+O 是「打开本地文件」，对本面板没有意义，所以命中时一律 preventDefault；
 * 但只有真的会响应时才拦——页签不在前台、面板被禁、已有对话框开着，都该把快捷键让出去。
 */
function shortcutBlocked() {
    if (!props.shortcutActive || props.disabled || saving.value) return true
    if (dialogVisible.value || importVisible.value || curlVisible.value) return true
    // v-show 隐藏时没有 offsetParent：面板在其它页签上也注册着监听，不能抢快捷键。
    return libraryRoot.value?.offsetParent === null
}
function onShortcut(event: KeyboardEvent) {
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return
    if (event.key.toLowerCase() !== 'o') return
    if (event.isComposing || event.repeat) return
    if (shortcutBlocked()) return
    event.preventDefault()
    openCurl()
}
async function handleNewFolder() {
    if (props.disabled || saving.value) return
    try {
      const { value: name } = await useMessageBox().prompt('请输入文件夹名称', '新建文件夹', {
        confirmButtonText: '创建',
        cancelButtonText: '取消',
        inputErrorMessage: '文件夹名称不能为空'
      })
      if (!name || !name.trim()) return
      createFolder(name.trim())
    } catch {
      // 用户点取消或按 Esc
    }
  }
onMounted(() => window.addEventListener('keydown', onShortcut))
onBeforeUnmount(() => window.removeEventListener('keydown', onShortcut))
const existing = computed(() => Boolean(form.id))
const existingCodes = computed(() => apis.value.map((asset) => asset.code))
// 分页只保存「第几页 + 每页几条」两项状态；越界收敛由 matrixPage 负责，
// 搜索后条目变少时页码会自动落到最后一页，不会留下空矩阵。
const page = ref(1)
const pageSize = ref(API_MATRIX_PAGE_SIZES[1])
const view = computed(() => matrixPage(filtered.value, page.value, pageSize.value))
watch(view, (next) => {
    if (next.page !== page.value) page.value = next.page
})
// 换关键字是从头找，不该停在上一轮的页码上。
watch(keyword, () => {
    page.value = 1
})
// `InstanceType<typeof CardMatrix>` 在这里不成立：`CardMatrix` 是 `generic="T"` 的组件，
// 它的类型是一个**泛型函数**而不是构造签名，`InstanceType` 的约束
// （`abstract new (...args: any) => any`）对不上，报 TS2344。
// 这里只需要根 DOM（下面按 `[data-asset-code]` 查卡片），所以按最小结构声明。
const matrix = ref<{ $el?: unknown } | null>(null)
// 分栏选中的条目可能在别的页：先翻到它所在的页，再滚到可见处。
// 只跟选中项与资产数量：跟着当前页 items 走会让用户一翻页就被弹回来。
watch([() => props.selectedCode, () => filtered.value.length], async ([code]) => {
    if (!code) return
    const index = filtered.value.findIndex((asset) => asset.code === code)
    if (index < 0) return
    const target = Math.floor(index / pageSize.value) + 1
    if (target !== page.value) page.value = target
    await nextTick()
    const element = matrix.value?.$el as HTMLElement | undefined
    const cards = Array.from(element?.querySelectorAll<HTMLElement>('[data-asset-code]') ?? [])
    cards.find((card) => card.dataset.assetCode === code)?.scrollIntoView({ block: 'nearest' })
})
</script>
<template>
    <section ref="libraryRoot" class="api-library">
        <header class="api-library__header">
            <h2>接口库</h2>
            <div class="api-library__actions">
                <UiSelect
                v-model:value="selectedFolderId"
                placeholder="全部接口"
                size="small"
                @change="selectFolder"
                class="api-library__folder-select"
              >
                <UiOption label="全部接口" :value="null" />
                <UiOption label="未分类" value="" />
                <UiOption
                  v-for="folder in folderList"
                  :key="folder.id"
                  :label="folder.name"
                  :value="folder.id"
                />
              </UiSelect>
              <UiButton
                :disabled="props.disabled || saving"
                @click="handleNewFolder"
                size="small"
              >新建文件夹</UiButton>
              <UiInput v-model="keyword" clearable placeholder="搜索名称、标识或 URL" />
                <UiButton v-if="syncAvailable" type="primary" plain
                    :loading="syncBusy"
                    :disabled="disabled || saving || syncBusy"
                    title="拉取后端实时 OpenAPI，只新建库里还没有的接口（不改动已存在、不删除）"
                    @click="syncFromBackend">同步后端 OpenAPI</UiButton>
                <UiButton :disabled="disabled || saving" @click="openImport">导入 OpenAPI</UiButton>
                <UiButton :disabled="disabled || saving" title="粘贴 curl 新建接口（⌘O / Ctrl+O）" @click="openCurl">粘贴
                    curl<span class="api-library__shortcut" aria-hidden="true">⌘O</span></UiButton>
                <UiButton type="primary" :disabled="disabled || saving" @click="openCreate">新建接口</UiButton>
            </div>
        </header>
        <div class="api-library__summary">
            <span v-if="selectedFolderId === null">共 {{ apis.length }} 个接口资产</span>
            <span v-else-if="selectedFolderId === ''">未分类：{{ filtered.length }} 个接口</span>
            <span v-else>{{ folderName(selectedFolderId) }}：{{ filtered.length }} 个接口</span>
            <span v-if="filtered.length !== apis.length">当前筛选命中 {{ filtered.length }} 个</span>
            <span v-if="syncSummary" class="api-library__sync" role="status">{{ syncSummary }}</span>
        </div>
        <div class="api-library__matrix">
            <!-- `CardMatrix` 只接受 `items` + 默认作用域槽（它自己没有 v-for）。 -->
            <CardMatrix v-if="view.items.length" ref="matrix" :items="view.items" :key-of="(asset) => asset.id"
                v-slot="{ item: asset }">
                <ApiAssetCard :asset="asset" :disabled="disabled || saving" :selected="asset.code === selectedCode"
                    :folders="folderList"
                    @edit="openEdit" @remove="remove"
                    @move="(folderId) => moveToFolder(asset, folderId)" />
            </CardMatrix>
            <UiEmpty v-else :description="keyword.trim() ? '没有匹配的接口资产' : '还没有接口资产'" />
        </div>
        <div v-if="view.pageCount > 1" class="api-library__pager">
            <span class="api-library__range">
                第 {{ view.start }}–{{ view.end }} 条 / 共 {{ view.total }} 条
            </span>
            <UiPagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="API_MATRIX_PAGE_SIZES"
                :total="view.total" layout="sizes, prev, pager, next" background />
        </div>
        <ApiImportDialog v-model="importVisible" :busy="importBusy" :existing="existingCodes" @commit="importOpenApi" />
        <CurlImportDialog v-model="curlVisible" :refine="ports.refineCurl" @fill="fillFromCurl" />
        <ApiEditDialog v-model="dialogVisible" :form="form" :methods="METHODS" :saving="saving" :testing="testing"
            :test-result="testResult" :test-error="testError" :existing="existing" :logic-editor="logicEditor"
            :logic-running="logicRunning" :logic-result="logicResult" :logic-error="logicError" :folders="folderList"
            @save="save()" @test="save(true)" @test-logic="runLogicTest()" />
    </section>
</template>
<style scoped>
/* 接口库：工具行 / 统计行 / 分页条固定，只有卡片矩阵滚动。
   原来整块 `overflow: auto` —— 接口一多，翻到第二屏时「新建接口」「同步后端 OpenAPI」
   已经滚出视口，而它们恰恰是这一屏的主要动作。父级（工作台 `.workshop-panel__body`）
   已经是定高，这里把剩余高度交给内层的 `.api-library__matrix`。 */
.api-library {
    display: flex;
    flex-direction: column;
    gap: 10px;
    height: 100%;
    min-height: 0;
    padding: 20px;
    overflow: hidden;
}
.api-library__matrix {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
}
.api-library__header {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    justify-content: space-between;
    align-items: center;
}
.api-library__header h2 {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
}
.api-library__actions {
    display: flex;
    flex-wrap: wrap;
    max-width: 100%;
    gap: 6px;
    align-items: center;
}
.api-library__actions .el-input {
    width: 260px;
    max-width: 100%;
}
.api-library__actions .el-button {
    margin-left: 0;
}
.api-library__shortcut {
    margin-left: 6px;
    padding: 0 3px;
    border: 1px solid var(--el-border-color);
    border-radius: 3px;
    font-size: 10px;
    line-height: 1.4;
    opacity: 0.7;
}
.api-library__summary {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    color: var(--el-text-color-secondary);
    font-size: 11px;
}
/* 同步摘要要能读完一整句：`flex-wrap` 让它在窄屏上独占一行，而不是把数字挤成两段。 */
.api-library__sync {
    flex: 1 1 100%;
    color: var(--el-text-color-regular);
}
.api-library__pager {
    display: flex;
    flex-wrap: wrap;
    flex: 0 0 auto;
    gap: 10px;
    justify-content: flex-end;
    align-items: center;
}
.api-library__range {
    color: var(--el-text-color-secondary);
    font-size: 11px;
}
</style>
