<script setup lang="ts">
import FormCreate from '@form-create/element-ui'
import type { NodeDataRequest, SymbolNodeView } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'
import { computed, reactive, watch } from 'vue'
import {
    formCreateRules,
    formDefaults,
    normalizeFormValues,
    validateFormValues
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
const form = computed(() => (props.data?.form as Record<string, unknown>) ?? {})
const visible = computed(() => form.value.visible === true)
const mode = computed(() => (form.value.mode === 'edit' ? 'edit' : 'create'))
const errors = computed(() => (Array.isArray(form.value.errors) ? form.value.errors : []) as string[])
const saving = computed(() => form.value.saving === true)
const rules = computed(() => formCreateRules(source.value))

const values = reactive<Record<string, unknown>>(formDefaults(source.value))
const localErrors = reactive<string[]>([])

watch(source, (next) => {
    Object.assign(values, formDefaults(next))
}, { immediate: true })

watch(
    () => form.value.values,
    (injected) => {
        Object.assign(values, formDefaults(source.value), normalizeFormValues(source.value, injected ?? {}))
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
    const payload = normalizeFormValues(source.value, values)
    localErrors.splice(0, localErrors.length, ...validateFormValues(source.value, values))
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
    <PagePanel kind="asset-form" :title="String(config.title ?? '资产表单') + (mode === 'edit' ? ' · 编辑' : ' · 新建')"
        :status="String(data?.status ?? (visible ? 'ready' : 'idle'))" :error="data?.error ? String(data.error) : ''">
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
