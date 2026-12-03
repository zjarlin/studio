<script setup lang="ts">
import type { VisibleSource, VisibleWhen } from '@scada-kernel/graphics/runtime-state.mjs'
import { formKeyPrefix, isVisibleKey } from '@scada-kernel/graphics/runtime-state.mjs'
import { ElButton, ElOption, ElSelect } from 'element-plus'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages'
import PanelInput from './PanelInput.vue'

// 显示条件只编辑「取值来源 + 键 + 比较方式 + 比较值」四个字段，
// 真正的求值在 runtime-state.mjs；这里不重复实现比较逻辑。
// 控件统一走 Element Plus：组态工作台里原生 select 会按浏览器配色画出弹层，
// 深色皮肤下会掉出一块白底，和页面其它控件也不一致。
const props = defineProps<{
    node: { id?: string; visibleWhen?: VisibleWhen }
    editing: boolean
    update: (patch: { visibleWhen?: VisibleWhen }) => void
}>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

const condition = computed(() => props.node.visibleWhen)
const operator = computed(() => condition.value?.operator ?? 'truthy')
// 缺省来源是画面状态总线：旧文档没有 source 字段，面板仍显示「画面状态」。
const source = computed<VisibleSource>(() => condition.value?.source ?? 'state')
// 表单键是「图元 id#字段名」，上限 120 + 1 + 64；状态键仍是 64。
const keyLimit = computed(() => (source.value === 'form' ? 185 : 64))
const keyHint = computed(() =>
    source.value === 'form'
        ? `${formKeyPrefix(props.node.id)}${t('visibilityFormKeyHint')}`
        : ''
)

function readValue(raw: string): boolean | number | string | null {
    const value = raw.trim()
    if (value === '') return null
    if (value === 'true') return true
    if (value === 'false') return false
    if (value === 'null') return null
    const number = Number(value)
    return Number.isFinite(number) ? number : value
}

function enable() {
    if (props.editing) props.update({ visibleWhen: { key: 'visible', operator: 'truthy' } })
}

function patch(next: Partial<VisibleWhen>) {
    if (!props.editing || !condition.value) return
    const merged = { ...condition.value, ...next } as VisibleWhen
    // 真值判断不接受比较值；切换方式时一并清掉，避免留下互相矛盾的字段。
    if (merged.operator === 'truthy' || merged.operator === 'falsy') delete merged.value
    else if (merged.value === undefined) merged.value = true
    props.update({ visibleWhen: merged })
}

function clear() {
    if (props.editing) props.update({ visibleWhen: undefined })
}

function setValue(value: string | number | undefined) {
    patch({ value: readValue(String(value ?? '')) })
}

function setOperator(value: string | number | boolean | undefined) {
    if (typeof value === 'string') patch({ operator: value as VisibleWhen['operator'] })
}

function setSource(value: string | number | boolean | undefined) {
    const current = condition.value
    if (!props.editing || !current || typeof value !== 'string') return
    const next = value as VisibleSource
    if (next === source.value) return
    // 键必须按新来源重写：`id#字段` 不是合法状态键，反过来同理。
    const key = isVisibleKey(next, current.key)
        ? current.key
        : next === 'form'
            ? `${formKeyPrefix(props.node.id)}value`
            : 'visible'
    patch({ source: next, key })
}
</script>

<template>
    <section class="visibility-condition">
        <div class="visibility-condition__heading">
            <strong>{{ t('visibility') }}</strong>
            <ElButton v-if="!condition" size="small" type="primary" :disabled="!editing" @click="enable">
                {{ t('addEvent') }}
            </ElButton>
            <ElButton v-else size="small" type="danger" plain :disabled="!editing" @click="clear">
                {{ t('visibilityClear') }}
            </ElButton>
        </div>
        <p v-if="!condition" class="visibility-condition__hint">{{ t('visibilityHint') }}</p>
        <template v-else>
            <label class="visibility-condition__row">
                {{ t('visibilitySource') }}
                <ElSelect size="small" :model-value="source" :disabled="!editing" :aria-label="t('visibilitySource')"
                    popper-class="scada-select-popper" @change="setSource">
                    <ElOption value="state" :label="t('visibilitySourceState')" />
                    <ElOption value="form" :label="t('visibilitySourceForm')" />
                </ElSelect>
            </label>
            <label class="visibility-condition__row">
                {{ t('visibilityKey') }}
                <PanelInput :model-value="condition.key" :disabled="!editing" :maxlength="keyLimit"
                    :placeholder="keyHint" :aria-label="t('visibilityKey')"
                    @change="(value: string) => patch({ key: value })" />
            </label>
            <label class="visibility-condition__row">
                {{ t('visibilityOperator') }}
                <ElSelect size="small" :model-value="operator" :disabled="!editing"
                    :aria-label="t('visibilityOperator')" popper-class="scada-select-popper" @change="setOperator">
                    <ElOption value="truthy" label="真值" />
                    <ElOption value="falsy" label="假值" />
                    <ElOption value="eq" label="等于" />
                    <ElOption value="ne" label="不等于" />
                    <ElOption value="gt" label="大于" />
                    <ElOption value="gte" label="大于等于" />
                    <ElOption value="lt" label="小于" />
                    <ElOption value="lte" label="小于等于" />
                </ElSelect>
            </label>
            <label v-if="operator !== 'truthy' && operator !== 'falsy'" class="visibility-condition__row">
                {{ t('visibilityValue') }}
                <PanelInput
                    :model-value="condition.value === null ? 'null' : String(condition.value ?? '')"
                    :disabled="!editing" :aria-label="t('visibilityValue')" @change="setValue" />
            </label>
        </template>
    </section>
</template>

<style scoped>
.visibility-condition {
    display: grid;
    gap: 4px;
    padding: 6px 0;
    border-top: 1px solid var(--scada-edge);
}

.visibility-condition__heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.visibility-condition__heading strong {
    color: var(--scada-text-strong);
    font-size: 11px;
}

.visibility-condition__hint {
    margin: 0;
    font-size: 11px;
    color: var(--scada-text-dim);
}

.visibility-condition__row {
    display: grid;
    grid-template-columns: 88px minmax(0, 1fr);
    align-items: center;
    gap: 6px;
    min-width: 0;
    margin: 0;
    font-size: 12px;
    color: var(--scada-text-dim);
}

.visibility-condition__row :deep(.el-select),
.visibility-condition__row :deep(.el-input) {
    min-width: 0;
}
</style>
