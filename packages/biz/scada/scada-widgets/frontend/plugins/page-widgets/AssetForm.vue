<script setup lang="ts">
import { FormCreate } from '../form-create'
import type { NodeDataRequest, SymbolNodeView } from '@zjarlin/canvas-kernel/plugin/types'
import { computed, reactive, watch } from 'vue'
import {
    formCreateRules,
    formDefaults,
    normalizeFormValues,
    validateFormValues,
    withMetaConfig
} from './page-widgets.mjs'
import PagePanel from './PagePanel.vue'

// 资产表单控件：来源字段映射为 form-create rule，渲染成画布里的动态表单。
// 校验在控件层先给出即时反馈，提交后仍由宿主与服务端复核。
const props = defineProps<{
    node: SymbolNodeView
    config: Record<string, unknown>
    data?: Record<string, unknown>
    editing?: boolean
}>()
const emit = defineEmits<{ request: [request: Omit<NodeDataRequest, 'nodeId'>] }>()

const source = computed(() => String(props.config.source ?? 'product'))
/**
 * 节点配置 + 来源登记声明：表单字段、必填、只读位全都从这一份配置派生。
 *
 * 登记声明来自 `runtime-crud/<code>/metadata`，宿主拆好后放进 `data.sourceDescriptor`。
 * 表单是**唯一**需要它的一等消费者：没有登记时字段表只能来自手抄配置，
 * 于是「登记里必填、画布上不校验」这类分叉会一路静默到写库失败。
 */
const effectiveConfig = computed<Record<string, unknown>>((previous) => {
    const next = withMetaConfig(props.config, { sourceDescriptor: props.data?.sourceDescriptor })
    // 画布刷新会重建配置对象。字段没改时保留引用，避免表单重建控件并清掉用户的输入。
    return previous && JSON.stringify(next) === JSON.stringify(previous) ? previous : next
})
const form = computed(() => (props.data?.form as Record<string, unknown>) ?? {})
const visible = computed(() => form.value.visible === true)
const mode = computed(() => (form.value.mode === 'edit' ? 'edit' : 'create'))
const errors = computed(() => (Array.isArray(form.value.errors) ? form.value.errors : []) as string[])
const saving = computed(() => form.value.saving === true)
const rules = computed(() => formCreateRules(source.value, effectiveConfig.value))

// 初值也用同一份配置：登记里写了 `defaultFrom` 的字段（状态、租户）必须有落点，
// 否则表单第一帧是空的，用户一提交就把后端默认值覆盖成空串。
const values = reactive<Record<string, unknown>>(formDefaults(source.value, effectiveConfig.value))
const localErrors = reactive<string[]>([])

// 来源或登记声明变化（切来源、登记刚拉到）都要重算默认值：
// 只盯 `source` 会让「登记后到」的画面永远停在空表单上。
watch([source, effectiveConfig], ([next, config]) => {
    Object.assign(values, formDefaults(next, config))
}, { immediate: true })

watch(
    () => form.value.values,
    (injected) => {
        Object.assign(
            values,
            formDefaults(source.value, effectiveConfig.value),
            normalizeFormValues(source.value, injected ?? {}, effectiveConfig.value)
        )
    },
    { deep: true, immediate: true }
)

const option = computed(() => ({
    form: {
        className: 'asset-form-create',
        labelPosition: 'top',
        labelWidth: 'auto'
    },
    row: { gutter: 12 },
    col: { span: 12 },
    submitBtn: {
        innerText: '保存',
        type: 'primary',
        loading: saving.value,
        disabled: props.editing === true
    },
    // 「取消」不是清空表单：保留宿主的 cancel 动作，避免 resetFields 悄悄改掉表单值。
    resetBtn: {
        show: true,
        innerText: '取消',
        disabled: props.editing === true,
        click: () => cancel()
    }
}))

function updateValues(value: Record<string, unknown>) {
    Object.assign(values, value)
}

function submit(formData?: Record<string, unknown>) {
    if (props.editing === true) return
    if (formData) {
        Object.assign(values, formData)
    }
    const payload = normalizeFormValues(source.value, values, effectiveConfig.value)
    localErrors.splice(0, localErrors.length, ...validateFormValues(source.value, values, effectiveConfig.value))
    if (localErrors.length) {
        return
    }
    emit('request', {
        kind: 'action',
        params: {
            source: source.value,
            action: 'submit',
            payload: { mode: mode.value, values: payload, id: form.value.id ?? null }
        }
    })
}

function cancel() {
    if (props.editing === true) return
    emit('request', { kind: 'action', params: { source: source.value, action: 'cancel' } })
}
</script>

<template>
    <!--
        平铺到画布上时，表单是一块**按需出现**的面板：没有打开新增/编辑之前它不该占一块地方 ——
        那样整页上会永远挂着一个「从列表选择『新增』或『编辑』后在此填写」的空框。
        设计态仍要渲染：编排页面时要能看到它、能选中它、能调位置与大小。
    -->
    <PagePanel v-if="editing === true || visible" kind="asset-form" :background="String(config.panelBackground ?? '')"
        :border="String(config.panelBorder ?? '')"
        :title="String(config.title ?? '资产表单') + (mode === 'edit' ? ' · 编辑' : ' · 新建')"
        :status="String(data?.status ?? (visible ? 'ready' : 'idle'))" :error="String(form.error || data?.error || '')">
        <p v-if="!visible" class="form-hint">从列表选择「新增」或「编辑」后在此填写。</p>
        <FormCreate v-else :model-value="values" :rule="rules" :option="option" :disabled="editing === true"
            @update:model-value="updateValues" @submit="submit" />
        <ul v-if="visible && (localErrors.length || errors.length)" class="form-errors" role="alert">
            <li v-for="item in (localErrors.length ? localErrors : errors)" :key="item">{{ item }}</li>
        </ul>
    </PagePanel>
</template>

<style scoped>
.form-hint {
    color: var(--scada-widget-muted);
    margin: 6px 0 0;
}

.asset-form-create :deep(.el-form-item) {
    margin-bottom: 10px;
}

.asset-form-create :deep(.el-form-item__label) {
    color: var(--scada-widget-muted);
    line-height: 20px;
    padding-bottom: 2px;
}

.asset-form-create :deep(.fc-form-footer) {
    margin-top: 2px;
}

.form-errors {
    color: var(--scada-danger);
    margin: 6px 0 0;
    padding-left: 18px;
}
</style>
