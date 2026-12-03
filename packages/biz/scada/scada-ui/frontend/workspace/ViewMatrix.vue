<script setup lang="ts">
import { Loading, Picture, Plus, Search, StarFilled } from '@element-plus/icons-vue'
import { useI18n } from '@scada-host/host/i18n'
import { canvasIdentityRevision } from '@scada-host/host/identity'
import { scadaClient } from '@scada-host/workspace/desktop'
import type { ScadaView } from '@scada-host/workspace/view-store'
import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import type { CanvasPlugin } from '@zjarlin/canvas-kernel/plugin/types'
import CardMatrix from '@ui-kit/components/high-level/card-matrix/CardMatrix.vue'
import ContentCard from '@ui-kit/components/high-level/content-card/ContentCard.vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { drawingPreviewSvg } from './drawing-preview.mjs'
import type { ViewCommand } from './useProjectWorkspace'

const props = defineProps<{
    views: ScadaView[]
    startViewId: string
    disabled?: boolean
    canRecycle?: boolean
    plugins?: CanvasPlugin[]
}>()
defineEmits<{
    open: [id: string]
    create: []
    recycle: []
    command: [command: ViewCommand, view: ScadaView]
}>()
const { t } = useI18n()
const keyword = ref('')
const filtered = computed(() => {
    const query = keyword.value.trim().toLocaleLowerCase()
    return props.views.filter((view) => view.name.toLocaleLowerCase().includes(query))
})
// 每次进入矩阵读取最新资产，不把旧租户或保存前的预览留在全局缓存中。
const previews = ref<Record<string, { src?: string; error?: string }>>({})
let requestVersion = 0
async function loadPreviews() {
    const version = ++requestVersion
    const views = props.views.filter((view) => view.editor === 'drawing')
    previews.value = {}
    if (!views.length) return
    try {
        const { assets = [] } = await scadaClient.scadaViews({ action: 'assets' })
        if (version !== requestVersion) return
        let cursor = 0
        // HTTP 资产库已带完整图纸；其他存储按需补读，最多三个请求并发。
        await Promise.all(
            Array.from({ length: Math.min(3, views.length) }, async () => {
                while (cursor < views.length && version === requestVersion) {
                    const view = views[cursor++]
                    try {
                        const asset = assets.find((item) => item.kind === 'SCREEN' && item.code === view.id)
                        const saved = asset?.content?.scadaDrawing as DrawingScene | undefined
                        const state = saved
                            ? { document: saved, assets }
                            : await scadaClient.scadaViews({ action: 'read-drawing', id: view.id })
                        if (version !== requestVersion) return
                        if (!state.document) throw new Error(t('scada.drawingUnavailable'))
                        const svg = drawingPreviewSvg(state.document, state.assets ?? assets, props.plugins)
                        previews.value[view.id] = {
                            src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
                        }
                    } catch (cause) {
                        if (version !== requestVersion) return
                        previews.value[view.id] = {
                            error: cause instanceof Error ? cause.message : String(cause)
                        }
                    }
                }
            })
        )
    } catch (cause) {
        if (version !== requestVersion) return
        const error = cause instanceof Error ? cause.message : String(cause)
        previews.value = Object.fromEntries(views.map((view) => [view.id, { error }]))
    }
}
function previewFailed(id: string) {
    previews.value[id] = { error: t('scada.previewUnavailable') }
}
watch([() => props.views, () => props.plugins, canvasIdentityRevision()], loadPreviews, {
    immediate: true
})
onBeforeUnmount(() => {
    requestVersion++
})
</script>

<template>
    <section class="view-matrix">
        <header class="view-matrix__header">
            <h2>
                {{ t('scada.views') }} <small>{{ views.length }}</small>
            </h2>
            <div class="view-matrix__tools">
                <ElInput v-model="keyword" :prefix-icon="Search" :placeholder="t('scada.searchViews')"
                    :aria-label="t('scada.searchViews')" clearable />
                <ElButton v-if="canRecycle" :disabled="disabled" @click="$emit('recycle')">{{
                    t('scada.viewRecycleShort')
                }}</ElButton>
                <ElButton type="primary" :icon="Plus" :disabled="disabled" @click="$emit('create')">{{
                    t('scada.viewCreate')
                }}</ElButton>
            </div>
        </header>
        <!-- 标题行钉在顶部，只有卡片区滚动：画面一多（几十张）时搜索框不该被滚走。 -->
        <div class="view-matrix__body">
            <!-- `CardMatrix` 的契约是「给 items，自己在默认作用域槽里画」；它没有 v-for，
                 也不读子节点。按老写法（直接塞 ContentCard）渲染出的是空网格。 -->
            <CardMatrix v-if="filtered.length" :items="filtered" :key-of="(view) => view.id"
                v-slot="{ item: view }">
                <ContentCard>
                    <template #preview>
                        <button class="view-matrix__preview" :disabled="disabled"
                            :aria-label="`${t('scada.openView')} ${view.name}`" @click="$emit('open', view.id)">
                            <img v-if="previews[view.id]?.src" :src="previews[view.id].src"
                                :alt="`${view.name} · ${t('scada.viewPreview')}`" @error="previewFailed(view.id)" />
                            <span v-else class="view-matrix__preview-state" :title="previews[view.id]?.error">
                                <template v-if="previews[view.id]?.error || view.editor !== 'drawing'">
                                    <ElIcon>
                                        <Picture />
                                    </ElIcon>{{ t('scada.previewUnavailable') }}
                                </template>
                                <template v-else>
                                    <ElIcon class="is-loading">
                                        <Loading />
                                    </ElIcon>{{ t('scada.loadingPreview') }}
                                </template>
                            </span>
                        </button>
                    </template>
                    <strong class="view-matrix__name" :title="view.name">{{ view.name }}</strong>
                    <span class="view-matrix__meta">
                        <template v-if="view.id === startViewId">
                            <ElIcon>
                                <StarFilled />
                            </ElIcon> {{ t('scada.startupView') }}
                        </template>
                        <template v-else>{{ view.width }} × {{ view.height }}</template>
                    </span>
                    <template #actions>
                        <ElButton v-if="previews[view.id]?.error" text :disabled="disabled" @click="loadPreviews">{{
                            t('scada.retry') }}</ElButton>
                        <ElDropdown trigger="click" :disabled="disabled" @command="$emit('command', $event, view)">
                            <ElButton text :disabled="disabled" :aria-label="`${view.name} · ${t('scada.moreActions')}`">{{
                                t('scada.moreActions') }}</ElButton>
                            <template #dropdown>
                                <ElDropdownMenu>
                                    <ElDropdownItem command="rename">{{ t('scada.viewRename') }}</ElDropdownItem>
                                    <ElDropdownItem command="duplicate" :disabled="view.editor !== 'drawing'">{{
                                        t('scada.viewDuplicate')
                                    }}</ElDropdownItem>
                                    <ElDropdownItem command="startup" :disabled="view.editor !== 'drawing'">{{
                                        t('scada.setStartupView')
                                    }}</ElDropdownItem>
                                    <ElDropdownItem command="delete" divided>{{
                                        t('scada.viewDelete')
                                    }}</ElDropdownItem>
                                </ElDropdownMenu>
                            </template>
                        </ElDropdown>
                        <ElButton type="primary" plain :disabled="disabled" @click="$emit('open', view.id)">{{
                            t('scada.openView')
                        }}</ElButton>
                    </template>
                </ContentCard>
            </CardMatrix>
            <ElEmpty v-else :description="t(keyword.trim() ? 'scada.noMatchingViews' : 'scada.noViews')" />
        </div>
    </section>
</template>

<style scoped>
/* 画面矩阵：标题行固定，只有卡片区滚动。
   父级 `.editor-content` 已经是定高（`flex: 1; min-height: 0`），这里要同时给出
   `min-height: 0` 与 `height: 100%`：只写 `flex: 1; overflow: auto` 时，
   内容比一屏高就由父级滚动 —— 标题和搜索框一起被滚走，翻到第二屏就不知道自己在看什么。
   `overflow: hidden` 交给内层 `.view-matrix__body`，工具行才能一直钉在顶部。 */
.view-matrix {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    height: 100%;
    padding: 20px;
    overflow: hidden;
}

.view-matrix__body {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
}

.view-matrix__header,
.view-matrix__tools {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
}

.view-matrix__header {
    justify-content: space-between;
    margin-bottom: 20px;
}

h2 {
    margin: 0;
    font-size: 18px;
}

h2 small {
    margin-left: 8px;
    color: var(--el-text-color-secondary);
    font-size: 13px;
    font-weight: 400;
}

.view-matrix__tools .el-input {
    width: 240px;
    max-width: 100%;
}

.view-matrix__tools .el-button {
    margin-left: 0;
}

.view-matrix__preview {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    width: 100%;
    height: 100%;
    border: 0;
    color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
    cursor: pointer;
}

.view-matrix__preview img {
    width: 100%;
    height: 100%;
    object-fit: contain;
}

.view-matrix__preview-state {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.view-matrix__preview:focus-visible {
    outline: 2px solid var(--el-color-primary);
    outline-offset: -4px;
}

.view-matrix__preview:disabled {
    cursor: not-allowed;
    opacity: 0.5;
}

.view-matrix__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 14px;
}

.view-matrix__meta {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
}
</style>
