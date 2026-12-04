<script setup lang="ts">
import type { NodeDataRequest, SymbolNodeView } from '@zjarlin/canvas-kernel/plugin/types'
import {
    ElAlert, ElButton, ElCol, ElDatePicker, ElDialog, ElForm, ElFormItem, ElInput, ElInputNumber,
    ElOption, ElRow, ElSelect, ElSwitch, type FormInstance, type FormItemRule
} from 'element-plus'
import { computed, ref, useId, watch } from 'vue'
import {
    assetFormFields,
    formDefaults,
    normalizeFormValues,
    validateAssetFormField,
    withMetaConfig
} from './page-widgets.mjs'
import PagePanel from './PagePanel.vue'

const props = defineProps<{
    node: SymbolNodeView
    config: Record<string, unknown>
    data?: Record<string, unknown>
    editing?: boolean
}>()
const emit = defineEmits<{ request: [request: Omit<NodeDataRequest, 'nodeId'>] }>()

interface AssetField {
    key: string
    label: string
    type: 'text' | 'password' | 'number' | 'boolean' | 'select' | 'date' | 'datetime'
    required?: boolean
    readonly?: boolean
    maxLength?: number
    options?: Array<{ label: string; value: string }>
}

const source = computed(() => String(props.config.source ?? 'product'))
const effectiveConfig = computed<Record<string, unknown>>((previous) => {
    const next = withMetaConfig(props.config, { sourceDescriptor: props.data?.sourceDescriptor })
    // 画布刷新会重建配置对象；配置没变时保留引用和用户草稿。
    return previous && JSON.stringify(next) === JSON.stringify(previous) ? previous : next
})
const form = computed(() => (props.data?.form as Record<string, unknown>) ?? {})
const visible = computed(() => form.value.visible === true)
const mode = computed(() => (form.value.mode === 'edit' ? 'edit' : 'create'))
const saving = computed(() => form.value.saving === true)
const title = computed(() => String(props.config.title ?? '资产表单') + (mode.value === 'edit' ? ' · 编辑' : ' · 新建'))
const background = computed(() => String(props.config.panelBackground ?? '').trim())
const border = computed(() => String(props.config.panelBorder ?? '').trim())
const error = computed(() => String(form.value.error || props.data?.error || ''))
const errors = computed(() => Array.isArray(form.value.errors) ? form.value.errors : [])
const fields = computed<AssetField[]>(() => assetFormFields(source.value, effectiveConfig.value, mode.value))
const formRef = ref<FormInstance>()
const formId = useId()
const values = ref<Record<string, string | number | boolean | null>>({})

watch([visible, mode, () => form.value.id, effectiveConfig], () => {
    if (!visible.value) {
        return
    }
    const injected = form.value.values as Record<string, unknown> | undefined
    values.value = injected && Object.keys(injected).length
        ? normalizeFormValues(source.value, injected, effectiveConfig.value, mode.value)
        : formDefaults(source.value, effectiveConfig.value)
    formRef.value?.clearValidate()
}, { immediate: true })

const controls = {
    text: ElInput,
    password: ElInput,
    number: ElInputNumber,
    boolean: ElSwitch,
    select: ElSelect,
    date: ElDatePicker,
    datetime: ElDatePicker
}

function controlProps(field: AssetField) {
    const date = field.type === 'date' || field.type === 'datetime'
    const picker = date || field.type === 'select'
    return {
        disabled: field.readonly === true,
        placeholder: (picker ? '请选择' : '请输入') + field.label,
        ...(field.type === 'number' ? { controlsPosition: 'right' } : { clearable: true }),
        ...(field.type === 'password' ? { type: 'password', showPassword: true } : {}),
        ...(picker ? { popperClass: 'scada-select-popper' } : {}),
        ...(date ? { type: field.type, valueFormat: field.type === 'date' ? 'YYYY-MM-DD' : 'YYYY-MM-DD HH:mm:ss' } : {}),
        ...(field.maxLength ? { maxlength: field.maxLength, showWordLimit: true } : {}),
        ...(field.type === 'boolean' ? {} : { style: { width: '100%' } })
    }
}

function fieldRule(field: AssetField): FormItemRule | undefined {
    if (field.readonly) {
        return undefined
    }
    return {
        required: field.required,
        trigger: ['blur', 'change'],
        validator: (_rule, value) => {
            const invalid = validateAssetFormField(field, value)
            return invalid ? new Error(invalid) : true
        }
    }
}

async function submit() {
    if (!visible.value || saving.value || !formRef.value || props.editing) {
        return
    }
    await formRef.value.validate((valid) => {
        if (valid && visible.value && !saving.value) {
            emit('request', {
                kind: 'action',
                params: {
                    source: source.value,
                    action: 'submit',
                    payload: { values: { ...values.value } }
                }
            })
        }
    })
}

function cancel() {
    if (visible.value && !saving.value) {
        emit('request', { kind: 'action', params: { source: source.value, action: 'cancel' } })
    }
}
</script>

<template>
    <PagePanel v-if="editing" kind="asset-form" :title="String(config.title ?? '资产表单')"
        :background="background" :border="border">
        <p class="asset-form-hint">从列表选择「新增」或「修改」后打开表单。</p>
    </PagePanel>
    <ElDialog v-else :model-value="visible" :title="title" width="min(800px, calc(100% - 32px))"
        class="page-asset-form-dialog" :style="{ background: background || undefined, border: border || undefined }"
        align-center append-to-body destroy-on-close :close-on-click-modal="false"
        :close-on-press-escape="!saving" :show-close="!saving" :before-close="cancel">
        <div class="asset-form-body" data-page-widget="asset-form">
            <ElAlert v-if="error || errors.length" type="error" :title="error || errors.join('；')"
                :closable="false" show-icon class="asset-form-error" />
            <ElForm v-if="visible" :id="formId" ref="formRef" :model="values" :disabled="saving"
                label-width="96px" label-position="right" scroll-to-error @submit.prevent="submit">
                <ElRow :gutter="20">
                    <ElCol v-for="field in fields" :key="field.key" :xs="24" :sm="12">
                        <ElFormItem :prop="[field.key]" :label="field.label" :rules="fieldRule(field)">
                            <component :is="controls[field.type]" v-model="values[field.key]" v-bind="controlProps(field)">
                                <template v-if="field.type === 'select'" #default>
                                    <ElOption v-for="item in field.options" :key="item.value" :label="item.label"
                                        :value="item.value" />
                                </template>
                            </component>
                        </ElFormItem>
                    </ElCol>
                </ElRow>
            </ElForm>
        </div>
        <template #footer>
            <ElButton :disabled="saving" @click="cancel">取消</ElButton>
            <ElButton type="primary" native-type="submit" :form="formId" :loading="saving">保存</ElButton>
        </template>
    </ElDialog>
</template>

<style scoped>
.asset-form-hint {
    color: var(--scada-widget-muted);
    margin: 6px 0 0;
}

.asset-form-body {
    max-height: calc(100dvh - 128px);
    overflow: auto;
    padding-inline: 10px;
}

.asset-form-error {
    margin-bottom: 16px;
}
</style>
