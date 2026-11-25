<script setup lang="ts">
import { archiveScadaAsset, saveScadaAsset } from '@scada-host/api/scadaApi.ts'
import { canvasIdentity, canvasIdentityRevision } from '@scada-host/host/identity.ts'
import { prepareApiLogic, runApiLogic } from '@scada-host/project-assets/api-logic.ts'
import { invokeProjectApi } from '@scada-host/project-assets/api-polling.ts'
import type { WorkshopTab } from '@scada-host/workspace/contracts.ts'
import {
    applyScadaAssets,
    loadScadaAssets,
    resetScadaAssets,
    scadaAssetsState
} from '@scada-host/workspace/scada-asset-cache.ts'
import type { ScadaResource } from '@scada-host/workspace/view-store.ts'
import MonacoTemplateEditor from '@scada-symbols/graphics/symbol-editor/MonacoTemplateEditor.vue'
import GlobalSymbolLibrary from '@scada-symbols/graphics/symbol-library/GlobalSymbolLibrary.vue'
import { mergeGlobalSymbols } from '@scada-symbols/graphics/symbol-library/global-symbols.ts'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { ApiLibraryPanel, type ApiLibraryPorts } from '@zjarlin/online-openapi-ui'
import { computed, ref, watch } from 'vue'
import { ScadaWorkshopService } from '../../shared/index.ts'

// 「工作台」正文：图元工坊与接口库的页签切换已经上移到宿主顶栏，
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
}>()
const emit = defineEmits<{
    dirty: [value: boolean]
    saving: [value: boolean]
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
    refineCurl: (curl) => workshopService.refineCurl(curl)
}

const assets = computed(() => scadaAssetsState.assets)

/**
 * 接口库回写的资产清单与租户资产同一形状；这里只做类型收敛，不复制一份结构。
 * 图元分区由全局图元接口维护，回写时保留缓存里已有的图元，避免被租户清单覆盖。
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
    applyScadaAssets(
        mergeGlobalSymbols(
            next as ScadaResource[],
            scadaAssetsState.assets.filter((asset) => asset.kind === 'SYMBOL')
        )
    )
}

// 两个页签都保持挂载、只切换可见性：切回来时未保存草稿与对话框状态仍在。
const loaded = computed(() => scadaAssetsState.loaded)
const loading = computed(() => scadaAssetsState.loading)
const error = computed(() => scadaAssetsState.error)
const busy = ref(0)
// 两个页签各自有未保存状态：只要任一侧脏就算脏，单独关掉一个对话框不能清掉另一侧。
const dirty = ref<Record<WorkshopTab, boolean>>({
    symbols: false,
    apis: false
})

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
        dirty.value = { symbols: false, apis: false }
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
                @assets="setAssets" @dirty="setDirty('symbols', $event)" @saving="onSaving" />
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
