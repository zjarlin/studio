<!-- 用 AG Grid 渲染并编辑 WoT Thing Model；未建模字段由 thingModelDocument.ts 无损保留。 -->
<template>
    <div class="thing-model-editor">
        <UiAlert v-if="parseError" :title="parseError" type="error" :closable="false" />

        <!-- 元数据：紧凑横向条，窄屏自动换行 -->
        <div class="meta-bar">
            <label class="meta-field meta-field--title">
                <span class="meta-label">模型标题</span>
                <!-- 标题用 `input` 而不是 `change`：模型标识由标题派生，用户敲字时就该看到标识跟着变，
                     否则「标识为什么是空的」会一直挂到失焦为止（这正是只读输入框最容易挨的疑惑）。 -->
                <UiInput v-model="rows.title" size="small" placeholder="例如 三相电表" @input="commit" />
            </label>
            <label class="meta-field meta-field--description">
                <span class="meta-label">描述</span>
                <UiInput v-model="rows.description" size="small" placeholder="可选，用于说明模型用途" @change="commit" />
            </label>
        </div>

        <UiTabs v-model="activeTab" class="section-tabs">
            <UiTabPane :label="`属性 (${rows.properties.length})`" name="properties">
                <ThingModelGrid ref="propertyGrid" add-label="添加属性" :columns="propertyColumns" :rows="rows.properties"
                    :context="gridContext" @add="addProperty"
                    @move="(row, delta) => moveSelected(rows.properties, row, delta)"
                    @remove="(row) => removeSelected(rows.properties, row)" @change="commit" />
            </UiTabPane>

            <UiTabPane :label="`动作 (${rows.actions.length})`" name="actions">
                <ThingModelGrid ref="actionGrid" add-label="添加动作" :columns="actionColumns" :rows="rows.actions"
                    :context="gridContext" @add="addAction"
                    @move="(row, delta) => moveSelected(rows.actions, row, delta)"
                    @remove="(row) => removeSelected(rows.actions, row)" @change="commit" />
            </UiTabPane>

            <UiTabPane :label="`事件 (${rows.events.length})`" name="events">
                <ThingModelGrid ref="eventGrid" add-label="添加事件" :columns="eventColumns" :rows="rows.events"
                    :context="gridContext" @add="addEvent" @move="(row, delta) => moveSelected(rows.events, row, delta)"
                    @remove="(row) => removeSelected(rows.events, row)" @change="commit" />
            </UiTabPane>
        </UiTabs>
    </div>
</template>
<script setup lang="ts">
import { UiAlert, UiInput, UiTabs, UiTabPane } from '@zjarlin/ui-overlay'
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
    keyForTitle,
    parseThingModelRows,
    syncRowKey,
    validateThingModelRows,
    type ThingModelGridHandle,
    type ThingModelRows
} from './thingModelDocument.ts';

const props = defineProps<{
    modelValue: string
    /**
     * 这份文档里的交互标识**是否已经落库**。`true`：编辑已有模型，键一个都不能动（画面上的点位、
     * 告警规则、组态全按它对齐）。`false`/省略：新建草稿或导入的文件，键还没进过库，
     * 所以跟着名称派生 —— 否则默认示例行（`温度`/`wenDu`）一改标题就露馅。
     */
    keyLocked?: boolean
}>()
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
            rows.value = parseThingModelRows(value, { lockKeys: props.keyLocked === true })
            parseError.value = ''
        } catch (error) {
            parseError.value = `无法解析当前文档：${(error as Error).message}`
        }
    },
    { immediate: true }
)

// 同一个实例可能从「新建草稿」变成「编辑已有模型」（反之亦然）：翻转时只改
// 「这一行还能不能重算」，**不重新解析文档** —— 表里可能有还没提交的编辑，
// 重解析会把它悄悄丢掉。键本身保留：锁定是「以后不许改」，不是「回到库里那份」。
watch(
    () => props.keyLocked,
    (locked) => {
        const next = locked === true
        let changed = false
        for (const table of [rows.value.properties, rows.value.actions, rows.value.events]) {
            for (const row of table) {
                if (row.keyLocked !== next) {
                    row.keyLocked = next
                    changed = true
                }
            }
        }
        if (changed) refreshAll()
    }
)

/**
 * 把「名称」的变化同步到「标识」。**只动本会话新增（未锁定）的行**：
 * 已落库的键再重算会让点位绑定全部失联 —— 那是「标识只读」要防的唯一事故。
 *
 * 在写文档前统一跑一次，所以表格编辑、导入与将来任何新增入口都走同一条规则，
 * 不会出现「某条路径忘了派生」。
 */
function syncKeys() {
    // 三张表各自去重（同表内键唯一）；跨表同名是合法的，属性 `wenDu` 与事件 `wenDu`
    // 在文档里本就住不同的对象。
    const tables = [rows.value.properties, rows.value.actions, rows.value.events]
    let changed = false
    for (const table of tables) {
        for (const row of table) {
            const others = table.filter((item) => item !== row).map((item) => item.key)
            if (syncRowKey(row, others)) changed = true
        }
    }
    return changed
}

function refreshAll() {
    propertyGrid.value?.refreshCells()
    actionGrid.value?.refreshCells()
    eventGrid.value?.refreshCells()
}

function commit() {
    if (parseError.value) return
    const keysChanged = syncKeys()
    emitted = buildThingModelDocument(rows.value)
    emit('update:modelValue', emitted)
    // 类型变化影响最小值/最大值的可编辑性；键变化影响三张表的显示。
    if (keysChanged) refreshAll()
    else propertyGrid.value?.refreshCells()
}

/** 内联字典/枚举单元格已直接改写行数据；这里只回写文档，不强制刷新网格以免打断打开中的下拉。 */
function onInlineChange() {
    if (parseError.value) return
    emitted = buildThingModelDocument(rows.value)
    emit('update:modelValue', emitted)
}

const gridContext = { onInlineChange }

/**
 * 新行的临时键：`property`、`property2`…（按表别去重）。
 *
 * 为什么还要给临时键而不是留空：表格行与文档是同一次 commit 的两半，空键行会被
 * `buildThingModelDocument()` 丢掉，于是「加了一行、表格里有、JSON 里没有」——
 * 切到 JSON 看一眼再切回来，那行就没了。临时键保证往返无损；它随名称第一次编辑
 * 就被换掉（`syncKeys()` 只改未锁定的行），发布校验再拦住「有键无名」的残留。
 */
function nextKey(list: { key: string }[], base: string): string {
    return keyForTitle(base, list.map((row) => row.key))
}

// AG Grid 按引用比较 rowData，必须整体替换数组才能刷新显示。
function addProperty() {
    rows.value.properties = [
        ...rows.value.properties,
        createPropertyRow(nextKey(rows.value.properties, 'property'))
    ]
    commit()
    propertyGrid.value?.focusTitleOfLastRow()
}
function addAction() {
    rows.value.actions = [
        ...rows.value.actions,
        createActionRow(nextKey(rows.value.actions, 'action'))
    ]
    commit()
    actionGrid.value?.focusTitleOfLastRow()
}
function addEvent() {
    rows.value.events = [
        ...rows.value.events,
        createEventRow(nextKey(rows.value.events, 'event'))
    ]
    commit()
    eventGrid.value?.focusTitleOfLastRow()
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

/**
 * 结束所有网格里正在进行的单元格编辑，并把「模型标题」这类元数据条的 pending 输入写回文档。
 *
 * 返回值是**当前这份文档字符串**：调用方（`ThingModelDraft`）要立刻用它派生模型标识。
 * 不能指望 `props.modelValue` 在这之后已经更新 —— 它是父级 prop，emit 之后再读要等一次渲染，
 * 而校验/发布就在同一个同步流程里，读到旧值就会把标识算成上一版标题的拼音。
 */
function flushEdits(): string {
    propertyGrid.value?.stopEditing()
    actionGrid.value?.stopEditing()
    eventGrid.value?.stopEditing()
    // 最后一个单元格的 `change` 与「点下一步」谁先到不保证，所以在这里再同步一次
    // 名称→标识：`stopEditing()` 已经把 pending 值写回行，此时重算才是完整的一份。
    if (syncKeys()) refreshAll()
    // 点「下一步」在部分浏览器里不保证先失焦，所以这里按「当前行数据」重算一份，
    // 与已发出的一致就不重复 emit。
    const current = buildThingModelDocument(rows.value)
    if (current !== emitted) {
        emitted = current
        emit('update:modelValue', current)
    }
    return current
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
    /* 方向由 Element Plus 的 .el-tabs--top 自己决定（2.10.7 起 column + order:-1），
       这里只分配高度。手写 column-reverse 在 2.14 上会把页签头翻到内容下方。 */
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
