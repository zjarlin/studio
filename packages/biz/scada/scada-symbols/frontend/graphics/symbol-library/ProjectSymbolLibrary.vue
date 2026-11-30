<script setup lang="ts">
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import { computed, ref } from 'vue'
import SymbolEditorDialog from './SymbolEditorDialog.vue'
import SymbolLibraryList from './SymbolLibraryList.vue'
import SymbolRecycleDialog from './SymbolRecycleDialog.vue'
import { useSymbolLibrary } from './use-symbol-library.ts'

// 全局图元的唯一入口：列表、导入、编辑（含绘制）和回收站。
// 宿主只提供资产数组与权限禁用态，不再复制保存/校验逻辑。
const props = withDefaults(
    defineProps<{
        assets: ScadaResource[]
        disabled?: boolean
        /** inline：画布侧栏可折叠块；page：工作台「图元工坊」整页。 */
        variant?: 'inline' | 'page'
        /** 左侧分栏选中的图元标识：列表里高亮同一条。 */
        selectedCode?: string
    }>(),
    { variant: 'inline', selectedCode: '' }
)
const emit = defineEmits<{
    assets: [assets: ScadaResource[]]
    dirty: [value: boolean]
    saving: [value: boolean]
}>()

const fileInput = ref<HTMLInputElement>()
// 模板图元在工坊里要能一眼辨认：它们有 template 配方，参数可按节点覆盖。
const templateCount = computed(
    () => catalog.value.filter((symbol) => Boolean(symbol.template?.source)).length
)
const editorDialog = ref<InstanceType<typeof SymbolEditorDialog>>()
const {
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
    groups,
    editorDraft,
    importFile,
    openEditor,
    saveDraft,
    restoreVersion,
    archive,
    openRecycle,
    loadArchived,
    restore
} = useSymbolLibrary({
    assets: () => props.assets,
    disabled: () => Boolean(props.disabled),
    onAssets: (assets) => emit('assets', assets),
    onDirty: (value) => emit('dirty', value),
    onSaving: (value) => emit('saving', value),
    reloadChanges: () => editorDialog.value?.reloadChanges()
})
</script>

<template>
    <!-- 同一份列表、导入、编辑与回收站逻辑：侧栏是折叠块，工坊是整页，不复制第二套保存链路。 -->
    <section v-if="variant === 'page'" class="symbol-workshop">
        <header class="symbol-workshop__header">
            <h2>图元工坊</h2>
            <div class="symbol-workshop__actions">
                <ElButton type="primary" :disabled="disabled || saving" @click="openEditor()">新建图元</ElButton>
                <ElButton :disabled="disabled || saving" @click="fileInput?.click()">导入图标</ElButton>
                <ElButton :disabled="disabled || saving" @click="openRecycle">回收站</ElButton>
                <slot name="summary-actions" />
            </div>
        </header>
        <div class="symbol-workshop__summary">
            <span>共 {{ symbols.length }} 个全局图元</span>
            <span>{{ groups.length }} 个分类</span>
            <span>{{ templateCount }} 个模板图元</span>
        </div>
        <input ref="fileInput" hidden type="file" accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
            @change="importFile" />
        <!-- 整页工坊按「分类 › 设备族」分小节：579 个图元平铺成一屏网格，找一类只能靠搜索。 -->
        <SymbolLibraryList class="symbol-workshop__list" variant="page" :items="items" :groups="groups"
            :catalog="catalog" :disabled="disabled" :busy="saving" :selected-code="selectedCode"
            @edit="openEditor" @archive="archive" />
    </section>

    <details v-else class="project-symbols">
        <summary>
            <span class="project-symbols__title">共享图库</span>
            <span class="project-symbols__level">全局共享</span>
            <span class="project-symbols__count">{{ symbols.length }}</span>
            <span class="project-symbols__summary-actions">
                <slot name="summary-actions" />
            </span>
        </summary>
        <div class="project-symbols__body">
            <div class="project-symbols__actions">
                <ElButton size="small" type="primary" :disabled="disabled || saving" @click="fileInput?.click()">导入图标
                </ElButton>
                <ElButton size="small" :disabled="disabled || saving" @click="openEditor()">新建图元</ElButton>
                <ElButton size="small" :disabled="disabled || saving" @click="openRecycle">回收站</ElButton>
                <input ref="fileInput" hidden type="file"
                    accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml" @change="importFile" />
            </div>
            <!-- 侧栏空间小：不插小节头，保持一条紧凑清单。 -->
            <SymbolLibraryList :items="items" :catalog="catalog" :disabled="disabled" :busy="saving"
                :selected-code="selectedCode" @edit="openEditor" @archive="archive" />
        </div>
    </details>

    <SymbolEditorDialog ref="editorDialog" v-model="editorVisible" :form="form" :draft="editorDraft" :assets="assets"
        :disabled="disabled" :saving="saving" @save="saveDraft" @restore="restoreVersion" />
    <SymbolRecycleDialog v-model="recycleVisible" :items="archived" :total="archivedTotal" :page="archivedPage"
        :busy="recycleBusy" :error="recycleError" :disabled="disabled" :saving="saving" @page="loadArchived"
        @restore="restore" />
</template>

<style scoped>
.symbol-workshop {
    display: flex;
    flex-direction: column;
    gap: 10px;
    height: 100%;
    min-height: 0;
    padding: 14px 16px;
    overflow: auto;
}

.symbol-workshop__header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    justify-content: space-between;
}

.symbol-workshop__header h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
}

.symbol-workshop__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.symbol-workshop__summary {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    color: var(--el-text-color-secondary);
    font-size: 11px;
}

.symbol-workshop__list {
    flex: 1 1 auto;
    min-height: 0;
}

.project-symbols {
    flex: 0 0 auto;
    border: 0;
    border-radius: 0;
    padding: 0;
    background: transparent;
}

.project-symbols>summary {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 24px;
    padding: 2px 2px;
    cursor: pointer;
    font-size: 11px;
    font-weight: 600;
    color: var(--el-text-color-regular);
    list-style: none;
}

.project-symbols>summary::-webkit-details-marker {
    display: none;
}

.project-symbols>summary::before {
    content: '▸';
    color: var(--el-text-color-secondary);
    font-size: 9px;
    flex: 0 0 9px;
}

.project-symbols[open]>summary::before {
    content: '▾';
}

.project-symbols__title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.project-symbols__level {
    flex: 0 0 auto;
    padding: 0 3px;
    border-radius: 3px;
    background: var(--el-fill-color-light);
    color: var(--el-text-color-secondary);
    font-size: 9px;
    font-weight: 400;
}

.project-symbols__count {
    color: var(--el-text-color-secondary);
    font: 9px monospace;
}

.project-symbols__summary-actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 4px;
    font-weight: 400;
}

.project-symbols__body {
    max-height: 180px;
    overflow-y: auto;
    padding: 4px 2px 6px 13px;
}

.project-symbols__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 2px 0 6px;
}

.project-symbols__actions .el-button {
    margin-left: 0;
}
</style>
