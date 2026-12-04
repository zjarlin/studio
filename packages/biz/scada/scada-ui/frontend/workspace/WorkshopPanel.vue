<script setup lang="ts">
import MonacoTemplateEditor from '@scada-symbols/graphics/symbol-editor/MonacoTemplateEditor.vue'
import GlobalSymbolLibrary from '@scada-symbols/graphics/symbol-library/GlobalSymbolLibrary.vue'
import { archiveScadaAsset, saveScadaAsset } from '@scada-host/api/scadaApi.ts'
import { canvasIdentity, canvasIdentityRevision } from '@scada-host/host/identity.ts'
import { prepareApiLogic, runApiLogic } from '@scada-host/project-assets/api-logic.ts'
import { invokeProjectApi } from '@scada-host/project-assets/api-polling.ts'
import { fetchOpenApiDocument } from '@scada-host/api/http'
import type { WorkshopTab } from '@scada-host/workspace/contracts.ts'
import {
    applyScadaAssets,
    loadScadaAssets,
    resetScadaAssets,
    scadaAssetsState
} from '@scada-host/workspace/scada-asset-cache.ts'
import type { ScadaResource } from '@scada-host/workspace/view-store.ts'
import { apiLibraryAssets } from '@scada-symbols/graphics/symbol-library/global-symbols.ts'
import type { SymbolCategoryDisplayName } from '@scada-symbols/graphics/symbol-library/symbol-library-types.ts'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { ApiLibraryPanel, type ApiLibraryPorts } from '@zjarlin/online-openapi-ui'
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { ScadaWorkshopService } from '../../shared/index.ts'

// 模型素材页只在这一屏打开时才下载 three + GLTFLoader（约 700 KB）；
// 静态 import 会让每张组态画面都为它付首屏代价。
const ModelLibrary = defineAsyncComponent(() => import('@scada-3d/graphics/model-library/ModelLibrary.vue'))

// 「工作台」正文：图元工坊、接口库与模型素材的页签切换已经上移到宿主顶栏，
// 这里只按当前页签展示对应实现，不再自己画一条页签栏（同一动作只留一个可见入口）。
// 图元从全局目录取数；接口仍从租户读取，回写时只替换各自负责的资产分区。
//
// 资产清单来自 `scada-asset-cache`：左侧分栏树与这里共用同一份数据，
// 进工作台只发一次整库 GET，保存后两边同时刷新。
const props = defineProps<{
    tab: WorkshopTab
    disabled?: boolean
    symbolLibrary?: boolean
    apiLibrary?: boolean
    /** 左侧分栏选中的图元/接口标识：对应页签滚到并高亮该条。 */
    selectedCode?: string
    /**
     * 分栏要求打开某个图元的编辑器（点图元即打开）。
     *
     * 带 `seq` 而不是只有 `code`：同一条图元再点一次（编辑器已关闭）也必须重新打开，
     * 只比标识的话第二次点击看不出变化。序号还在面板重挂载之间（切工具再回来、
     * 换租户后 `generation` 变化）保持有效 —— 那是「请求」而不是「状态」。
     */
    openSymbol?: { code: string; seq: number }
    categoryDisplayName?: SymbolCategoryDisplayName
}>()
const emit = defineEmits<{
    dirty: [value: boolean]
    saving: [value: boolean]
    /** 分栏发来的「打开图元」已处理：宿主据此清空请求。 */
    opened: [seq: number]
}>()
// AI 整理是宿主能力：agentCode 与端点都归 backend，页面只说「把这段 curl 变结构化」。
const workshopService = useService(ScadaWorkshopService)

/** 接口库草稿的上下文：租户切换（登录/切换租户）时自动关闭对话框并清空草稿。 */
const contextId = computed(() => {
    void canvasIdentityRevision().value
    const tenantId = canvasIdentity().tenantId
    return tenantId == null ? '' : String(tenantId)
})

/**
 * 接口库端口：租户资产库的保存/删除 + 后端 HTTP_REQUEST 动作 + 宿主的 AI 整理。
 *
 * 调用逻辑的编译与执行都在宿主侧（typescript 6.x + opaque-origin iframe 沙箱），
 * 包本身既不依赖 TypeScript 也不执行作者代码；这里只是把两者接上。
 */
const apiPorts: ApiLibraryPorts = {
    invoke: ({ code, variables }) => invokeProjectApi(code, variables),
    prepareLogic: (source) => prepareApiLogic(source),
    runLogic: (source, input) => runApiLogic(source, input),
    save: (write) =>
        saveScadaAsset(write).then((state) => {
            setAssets(state.assets ?? [])
            return scadaAssetsState.assets
        }),
    archive: (input) =>
        archiveScadaAsset(input).then((state) => {
            setAssets(state.assets ?? [])
            return scadaAssetsState.assets
        }),
    refineCurl: (curl) => workshopService.refineCurl(curl),
    // 后端实时 OpenAPI：接口库的「同步后端」按钮靠它。
    //
    // 走 `fetchOpenApiDocument()`（`@scada-host/api/http`）而不是
    // `canvasRequest().get(...)`：后者是策略层，要求 `{code,data,msg}` 信封，而
    // 文档端点是裸 JSON —— 实测会抛「API 响应缺少业务状态码 code。」（那条读取
    // 走 `HOST_NETWORK_FETCH` 物理跳，理由写在 `fetchOpenApiDocument` 的注释里）。
    fetchOpenApi: () => fetchOpenApiDocument()
}

const assets = computed(() => scadaAssetsState.assets)

/**
 * 全局图元库回写的**整份**清单。
 *
 * `GlobalSymbolLibrary` 交上来的已经是「租户资产 + 刚取到的全局图元」合并好的结果
 * （它自己调 `mergeGlobalSymbols(props.assets, symbols)`），所以这里直接整份替换。
 *
 * 曾经它和接口库共用下面那个 `setAssets`，而那条分支的语义是「保留**缓存里**的图元」——
 * 于是刚取到的 579 个图元被当作「不是缓存的」全部丢掉：右侧卡片有内容，
 * 左侧分栏却永远显示「（空）」。合并方向相反的坑，只有分开两个入口才守得住。
 */
function applySymbolLibraryAssets(next: ScadaResource[]) {
    applyScadaAssets(next)
}

/**
 * 接口库回写的资产清单（保存/删除后的整租户状态）与租户资产同一形状；
 * 这里只做类型收敛，不复制一份结构。
 * 图元的真源是全局图元接口（`GET /iot/scada-asset/symbols`），租户清单里没有图元分区，
 * 所以回写时必须把缓存里已有的图元拼回去，避免一次接口保存把整库图元清空。
 */
function setAssets(
    next: {
        id: string
        code: string
        name: string
        kind: string
        revision: string
        content: Record<string, unknown>
    }[]
) {
    applyScadaAssets(apiLibraryAssets(scadaAssetsState.assets, next as ScadaResource[]))
}

// 两个页签都保持挂载、只切换可见性：切回来时未保存草稿与对话框状态仍在。
const loaded = computed(() => scadaAssetsState.loaded)
const loading = computed(() => scadaAssetsState.loading)
const error = computed(() => scadaAssetsState.error)
const busy = ref(0)
// 两个页签各自有未保存状态：只要任一侧脏就算脏，单独关掉一个对话框不能清掉另一侧。
const dirty = ref<Record<WorkshopTab, boolean>>({
    symbols: false,
    apis: false,
    // 模型素材只读：永远不脏，进这份记录只是为了页面标签状态形状完整。
    models: false
})

/**
 * 模型素材是否已经打开过一次。
 *
 * 另外两个页签共用租户资产缓存，进工作台本来就要拉；模型素材只读静态文件，
 * 没有理由为「用户只想看图元」付它的载入代价（列表 chunk + 99 条 glob 注册）。
 * 打开过一次就保持挂载：再切回来时筛选与选中项都还在，和另外两个页签的手感一致。
 */
const modelsVisited = computed(() => visited.value.models)
const visited = ref<Record<WorkshopTab, boolean>>({ symbols: false, apis: false, models: false })
watch(
    () => props.tab,
    (tab) => {
        if (visited.value[tab]) return
        visited.value = { ...visited.value, [tab]: true }
    },
    { immediate: true }
)

function setDirty(tab: WorkshopTab, value: boolean) {
    if (dirty.value[tab] === value) return
    dirty.value = { ...dirty.value, [tab]: value }
    emit('dirty', dirty.value.symbols || dirty.value.apis)
}

function onSaving(value: boolean) {
    busy.value = Math.max(0, busy.value + (value ? 1 : -1))
    emit('saving', busy.value > 0)
}

function load(force = false) {
    if (props.apiLibrary === false) return
    // 失败由缓存记错误，模板里的重试按钮再点一次即可。
    void loadScadaAssets(force).catch(() => undefined)
}

watch(
    canvasIdentityRevision(),
    () => {
        resetScadaAssets()
        dirty.value = { symbols: false, apis: false, models: false }
        // 租户切换后模型素材没有需要重取的东西（静态文件），保留「已访问」即可；
        // 但把它一起复位，避免有人后来给它接上租户数据时忘了这里。
        visited.value = { symbols: false, apis: false, models: false }
        busy.value = 0
        emit('dirty', false)
        emit('saving', false)
        load()
    },
    { flush: 'sync' }
)
watch(
    () => props.tab,
    () => {
        if (!loaded.value) load()
    },
    { immediate: true }
)
</script>

<template>
    <section class="workshop-panel">
        <div v-show="tab === 'symbols'" class="workshop-panel__body">
            <ElAlert v-if="symbolLibrary === false" type="info" :closable="false" title="当前宿主未提供共享图库。" />
            <GlobalSymbolLibrary v-else :assets="assets" :disabled="disabled" :selected-code="selectedCode"
                :open-symbol="openSymbol" :category-display-name="categoryDisplayName"
                @assets="applySymbolLibraryAssets" @dirty="setDirty('symbols', $event)" @saving="onSaving"
                @opened="emit('opened', $event)" />
        </div>
        <!-- 只在访问过之后才挂载：见 `modelsVisited` 的注释。 -->
        <div v-if="modelsVisited" v-show="tab === 'models'" class="workshop-panel__body">
            <ModelLibrary :selected-id="tab === 'models' ? selectedCode : undefined" />
        </div>
        <div v-show="tab === 'apis'" class="workshop-panel__body" :aria-busy="loading">
            <ElAlert v-if="apiLibrary === false || error" type="error" :closable="false"
                :title="error || '当前宿主没有提供租户资产库，接口库不可用。'">
                <ElButton :disabled="loading" @click="load(true)">重试</ElButton>
            </ElAlert>
            <ApiLibraryPanel v-else-if="loaded" :context-id="contextId" :assets="assets" :ports="apiPorts"
                :logic-editor="MonacoTemplateEditor" :disabled="disabled || loading" :selected-code="selectedCode"
                :shortcut-active="tab === 'apis'" @assets="setAssets" @dirty="setDirty('apis', $event)"
                @saving="onSaving" />
        </div>
    </section>
</template>

<style scoped>
.workshop-panel {
    flex: 1;
    min-width: 0;
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.workshop-panel__body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
}
</style>
