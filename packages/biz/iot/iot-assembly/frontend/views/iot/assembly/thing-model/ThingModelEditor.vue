<!-- 用 AG Grid 渲染并编辑 WoT Thing Model；未建模字段由 thingModelDocument.ts 无损保留。 -->
<template>
    <div class="thing-model-editor">
        <el-alert v-if="parseError" :title="parseError" type="error" :closable="false" />

        <!-- 元数据：紧凑横向条，窄屏自动换行 -->
        <div class="meta-bar">
            <label class="meta-field meta-field--title">
                <span class="meta-label">模型标题</span>
                <el-input v-model="rows.title" size="small" placeholder="例如 三相电表" @change="commit" />
            </label>
            <label class="meta-field meta-field--description">
                <span class="meta-label">描述</span>
                <el-input v-model="rows.description" size="small" placeholder="可选，用于说明模型用途" @change="commit" />
            </label>
        </div>

        <el-tabs v-model="activeTab" class="section-tabs">
            <el-tab-pane :label="`属性 (${rows.properties.length})`" name="properties">
                <ThingModelGrid ref="propertyGrid" add-label="添加属性" :columns="propertyColumns" :rows="rows.properties"
                    :context="gridContext" @add="addProperty"
                    @move="(row, delta) => moveSelected(rows.properties, row, delta)"
                    @remove="(row) => removeSelected(rows.properties, row)" @change="commit" />
            </el-tab-pane>

            <el-tab-pane :label="`动作 (${rows.actions.length})`" name="actions">
                <ThingModelGrid ref="actionGrid" add-label="添加动作" :columns="actionColumns" :rows="rows.actions"
                    :context="gridContext" @add="addAction"
                    @move="(row, delta) => moveSelected(rows.actions, row, delta)"
                    @remove="(row) => removeSelected(rows.actions, row)" @change="commit" />
            </el-tab-pane>

            <el-tab-pane :label="`事件 (${rows.events.length})`" name="events">
                <ThingModelGrid ref="eventGrid" add-label="添加事件" :columns="eventColumns" :rows="rows.events"
                    :context="gridContext" @add="addEvent" @move="(row, delta) => moveSelected(rows.events, row, delta)"
                    @remove="(row) => removeSelected(rows.events, row)" @change="commit" />
            </el-tab-pane>
        </el-tabs>
    </div>
</template>
<script setup lang="ts">
import { ref, watch } from 'vue';
import ThingModelGrid from './ThingModelGrid.vue';
import { actionColumns, eventColumns, propertyColumns } from './thingModelColumns.ts';
import {
    buildThingModelDocument,
    createActionRow,
    createEventRow,
    createPropertyRow,
    emptyThingModelRows,
    moveRow,
    parseThingModelRows,
    uniqueKey,
    validateThingModelRows,
    type ThingModelGridHandle,
    type ThingModelRows
} from './thingModelDocument.ts';

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const rows = ref<ThingModelRows>(emptyThingModelRows())
const parseError = ref('')
const activeTab = ref('properties')
let emitted = ''

const propertyGrid = ref<ThingModelGridHandle>()
const actionGrid = ref<ThingModelGridHandle>()
const eventGrid = ref<ThingModelGridHandle>()

watch(
    () => props.modelValue,
    (value) => {
        if (value === emitted) return
        try {
            rows.value = parseThingModelRows(value)
            parseError.value = ''
        } catch (error) {
            parseError.value = `无法解析当前文档：${(error as Error).message}`
        }
    },
    { immediate: true }
)

function commit() {
    if (parseError.value) return
    emitted = buildThingModelDocument(rows.value)
    emit('update:modelValue', emitted)
    // 类型变化会影响最小值/最大值的可编辑性与其它派生列。
    propertyGrid.value?.refreshCells()
}

/** 内联字典/枚举单元格已直接改写行数据；这里只回写文档，不强制刷新网格以免打断打开中的下拉。 */
function onInlineChange() {
    if (parseError.value) return
    emitted = buildThingModelDocument(rows.value)
    emit('update:modelValue', emitted)
}

const gridContext = { onInlineChange }

/** 生成不与现有行冲突的标识；基名固定，便于新行一眼看出表别。 */
function nextKey(list: { key: string }[], base: string): string {
    return uniqueKey(
        list.map((row) => row.key),
        base
    )
}

// AG Grid 按引用比较 rowData，必须整体替换数组才能刷新显示。
function addProperty() {
    rows.value.properties = [
        ...rows.value.properties,
        createPropertyRow(nextKey(rows.value.properties, 'property'))
    ]
    commit()
}
function addAction() {
    rows.value.actions = [
        ...rows.value.actions,
        createActionRow(nextKey(rows.value.actions, 'action'))
    ]
    commit()
}
function addEvent() {
    rows.value.events = [
        ...rows.value.events,
        createEventRow(nextKey(rows.value.events, 'event'))
    ]
    commit()
}

function moveSelected<T>(list: T[], row: T, delta: number) {
    const index = list.indexOf(row)
    if (index < 0) return
    const next = [...list]
    moveRow(next, index, delta)
    replaceList(list, next)
    commit()
}
function removeSelected<T>(list: T[], row: T) {
    const index = list.indexOf(row)
    if (index < 0) return
    replaceList(
        list,
        list.filter((_, position) => position !== index)
    )
    commit()
}
/** 把新数组写回 rows 中对应的列表字段，保持引用变化以触发网格刷新。 */
function replaceList<T>(list: T[], next: T[]) {
    if (rows.value.properties === list) rows.value.properties = next as never
    else if (rows.value.actions === list) rows.value.actions = next as never
    else if (rows.value.events === list) rows.value.events = next as never
}

/** 结束所有网格中正在进行的单元格编辑，保证取值前 pending 输入已提交。 */
function flushEdits() {
    propertyGrid.value?.stopEditing()
    actionGrid.value?.stopEditing()
    eventGrid.value?.stopEditing()
}

defineExpose({
    /** 先提交正在编辑的单元格，再返回校验错误列表。 */
    validate: () => {
        flushEdits()
        return validateThingModelRows(rows.value)
    },
    flushEdits
})
</script>
<style scoped>
.thing-model-editor {
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: 1;
    min-height: 0;
}

.meta-bar {
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
}

.meta-field {
    display: flex;
    align-items: center;
    gap: 8px;
}

.meta-field--title {
    flex: 0 1 320px;
}

.meta-field--description {
    flex: 1 1 360px;
}

.meta-field :deep(.el-input) {
    flex: 1;
}

.meta-label {
    font-size: 13px;
    color: var(--el-text-color-regular);
    white-space: nowrap;
}

.section-tabs {
    flex: 1;
    min-height: 0;
    display: flex;
    /* 与 .el-tabs--top 同向：Element Plus 用 column-reverse 让页签头在内容上方。 */
    flex-direction: column-reverse;
}

.section-tabs :deep(.el-tabs__header) {
    margin-bottom: 8px;
}

.section-tabs :deep(.el-tabs__content),
.section-tabs :deep(.el-tab-pane) {
    flex: 1;
    min-height: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
}

/* 网格保留最小可用高度；容器更矮时让页签内容区滚动，避免表格被裁掉。 */
.section-tabs :deep(.el-tabs__content) {
    overflow: auto;
}
</style>
