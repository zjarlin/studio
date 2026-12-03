<!--
  私有能力：这台产品/设备自己定义的属性 / 动作 / 事件。

  为什么不复用 `AssemblyModels` 的「发布」入口：模型库里的每一行都是一个**有版本、
  可被别的产品复用、删除前要查引用**的租户资产；私有能力恰恰相反 —— 只属于这一台，
  改了不许影响别人，也不该在别的产品的下拉里出现。所以这里只编辑三段定义，不发布。

  表格部分复用 `ThingModelGrid` 与 `thingModelDocument`：属性/动作/事件的列、键由名称
  派生、枚举与 schema 的校验，全都与物模型库同一套判据，避免出现「模型页能填、这里不能填」
  的两套行为。
-->
<template>
    <section class="private-panel">
        <div class="heading">
            <div>
                <strong>{{ t('iotSetup.privateAffordances') }}</strong>
                <span class="hint">{{ t('iotSetup.privateAffordancesHint') }}</span>
            </div>
        </div>
        <el-alert v-if="parseError" :title="parseError" type="error" :closable="false" />
        <el-alert v-if="conflicts.length" type="warning" :closable="false"
            :title="t('iotSetup.privateAffordancesConflict', { keys: conflicts.join('、') })" />
        <el-tabs v-model="activeTab" class="section-tabs">
            <el-tab-pane :label="t('iotSetup.privateProperties', { count: rows.properties.length })" name="properties">
                <ThingModelGrid ref="propertyGrid" :add-label="t('iotSetup.addProperty')" :columns="propertyColumns"
                    :rows="rows.properties" :context="gridContext" @add="addProperty"
                    @move="(row, delta) => moveSelected(rows.properties, row, delta)"
                    @remove="(row) => removeSelected(rows.properties, row)" @change="commit" />
            </el-tab-pane>
            <el-tab-pane :label="t('iotSetup.privateActions', { count: rows.actions.length })" name="actions">
                <ThingModelGrid ref="actionGrid" :add-label="t('iotSetup.addAction')" :columns="actionColumns"
                    :rows="rows.actions" :context="gridContext" @add="addAction"
                    @move="(row, delta) => moveSelected(rows.actions, row, delta)"
                    @remove="(row) => removeSelected(rows.actions, row)" @change="commit" />
            </el-tab-pane>
            <el-tab-pane :label="t('iotSetup.privateEvents', { count: rows.events.length })" name="events">
                <ThingModelGrid ref="eventGrid" :add-label="t('iotSetup.addEvent')" :columns="eventColumns"
                    :rows="rows.events" :context="gridContext" @add="addEvent"
                    @move="(row, delta) => moveSelected(rows.events, row, delta)"
                    @remove="(row) => removeSelected(rows.events, row)" @change="commit" />
            </el-tab-pane>
        </el-tabs>
    </section>
</template>
<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { coreConflicts, sectionsOf, serializeSections } from '../../../../../shared/private-model.ts'
import type { AssemblyContext } from '../shared/useAssembly.ts'
import ThingModelGrid from '../thing-model/ThingModelGrid.vue'
import { actionColumns, eventColumns, propertyColumns } from '../thing-model/thingModelColumns.ts'
import {
    buildThingModelDocument,
    createActionRow,
    createEventRow,
    createPropertyRow,
    emptyThingModelRows,
    keyForTitle,
    moveRow,
    parseThingModelRows,
    syncRowKey,
    validateThingModelRows,
    type ThingModelGridHandle,
    type ThingModelRows,
} from '../thing-model/thingModelDocument.ts'

const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
const config = computed(() => props.context.configuration.value)

const rows = ref<ThingModelRows>(emptyThingModelRows())
const parseError = ref('')
const activeTab = ref('properties')
const propertyGrid = ref<ThingModelGridHandle>()
const actionGrid = ref<ThingModelGridHandle>()
const eventGrid = ref<ThingModelGridHandle>()

/** 上一次写回去的文本：父级 ref 回灌时跳过，否则会把正在编辑的单元格悄悄重解析掉。 */
let emitted: string | null = null

/**
 * 键是否已经落库：库里已经有私有片段就锁定（它可能已被点位/告警按完整标识引用），
 * 反之跟着名称派生。`rows` 里的新行由 `createPropertyRow` 标成 `keyLocked=false`，
 * 所以「已保存的模型再加一行」仍然会按名称生成标识，不需要翻转这个开关。
 */
const keyLocked = computed(() => Boolean(props.context.view.value?.configuration.privateModel))

/** 与本体模型的同名能力：写侧会拒绝保存，这里提前把话说清楚。 */
const coreDocument = computed(() => {
    const id = config.value?.modelId
    if (id === undefined || id === null) return null
    return props.context.models.value.find((model) => model.id === id)?.document ?? null
})
const conflicts = computed(() => coreConflicts(coreDocument.value, config.value?.privateModel ?? null))

watch(
    () => config.value?.privateModel ?? null,
    (value) => {
        if (value === emitted) return
        try {
            rows.value = parseThingModelRows(value ?? '{}', { lockKeys: keyLocked.value })
            parseError.value = ''
        } catch (error) {
            parseError.value = t('iotSetup.privateParseError', { message: (error as Error).message })
        }
    },
    { immediate: true }
)

const gridContext = { onInlineChange }

/** 内联字典/枚举单元格已直接改写行数据；只回写，不强制刷新网格以免打断打开中的下拉。 */
function onInlineChange() {
    if (parseError.value) return
    write()
}

/**
 * 名称 → 标识。只动本会话新增（未锁定）的行：已落库的键再重算会让点位绑定失联，
 * 那是物模型库与这里共同的一条纪律（判据在 `thingModelDocument.syncRowKey`）。
 */
function syncKeys() {
    let changed = false
    for (const table of [rows.value.properties, rows.value.actions, rows.value.events]) {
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

/**
 * 把表格写回 `configuration.privateModel`。
 *
 * 存的是**三段定义**而不是整份 WoT 文档：`@context` / `@type` / `title` 只对「可发布的
 * 模型」有意义，私有能力不是可发布模型。剥壳这一步与后端读侧同一口径
 * （`shared/private-model.ts` 的 `sectionsOf` / `serializeSections`），
 * 否则保存后读回的文本与写进去的差一个键，页面会立刻显示「有未保存的修改」。
 */
function write() {
    if (!config.value) return
    const sections = sectionsOf(buildThingModelDocument(rows.value))
    const text = serializeSections(sections)
    emitted = text
    config.value.privateModel = text
}

function commit() {
    if (parseError.value) return
    const keysChanged = syncKeys()
    write()
    if (keysChanged) refreshAll()
    else propertyGrid.value?.refreshCells()
}

function nextKey(list: { key: string }[], base: string): string {
    return keyForTitle(base, list.map((row) => row.key))
}

// AG Grid 按引用比较 rowData，增删必须整体替换数组才刷新。
function addProperty() {
    rows.value.properties = [...rows.value.properties, createPropertyRow(nextKey(rows.value.properties, 'property'))]
    commit()
}
function addAction() {
    rows.value.actions = [...rows.value.actions, createActionRow(nextKey(rows.value.actions, 'action'))]
    commit()
}
function addEvent() {
    rows.value.events = [...rows.value.events, createEventRow(nextKey(rows.value.events, 'event'))]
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
    replaceList(list, list.filter((_, position) => position !== index))
    commit()
}
function replaceList<T>(list: T[], next: T[]) {
    if (rows.value.properties === list) rows.value.properties = next as never
    else if (rows.value.actions === list) rows.value.actions = next as never
    else if (rows.value.events === list) rows.value.events = next as never
}

/** 结束单元格编辑并把 pending 值写回；校验/保存前必须先提交，否则「刚敲的名称没生效」。 */
function flushEdits() {
    propertyGrid.value?.stopEditing()
    actionGrid.value?.stopEditing()
    eventGrid.value?.stopEditing()
    if (syncKeys()) refreshAll()
    write()
}

defineExpose({
    /**
     * 校验三段定义。`validateThingModelRows` 会要求「模型标题」，而私有能力没有标题 ——
     * 传一份带占位标题的副本借用它的其余判据（键形状、重复、只读+只写、枚举、schema），
     * 比在这里再抄一份规则更不容易漂。
     */
    validate: () => {
        flushEdits()
        if (parseError.value) {
            ElMessage.error(parseError.value)
            return false
        }
        const errors = validateThingModelRows({ ...rows.value, title: t('iotSetup.privateAffordances') })
        const clash = conflicts.value
        if (clash.length > 0) errors.unshift(t('iotSetup.privateAffordancesConflict', { keys: clash.join('、') }))
        if (errors.length > 0) {
            ElMessage.error(errors[0]!)
            return false
        }
        return true
    },
    beforeLeave: () => Promise.resolve(true),
    load: () => Promise.resolve(),
})
</script>
<style scoped>
.private-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
}

.heading {
    display: flex;
    align-items: baseline;
    gap: 12px;
    flex-wrap: wrap;
}

.hint {
    display: block;
    margin-top: 4px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
}

/* 方向由 Element Plus 的 .el-tabs--top 自己决定（见 DeviceDetail 的样式注释），
   这里只分配高度。 */
.section-tabs {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
}

.section-tabs :deep(.el-tabs__content),
.section-tabs :deep(.el-tab-pane) {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
}

.section-tabs :deep(.el-tabs__content) {
    overflow: auto;
}
</style>
