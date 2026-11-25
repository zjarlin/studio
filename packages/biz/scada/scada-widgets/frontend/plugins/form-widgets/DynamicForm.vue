<script setup lang="ts">
import FormCreate from '@form-create/element-ui';
import type {
    EventPayload,
    NodeDataRequest,
    SymbolNodeView
} from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs';
import { computed, reactive, ref, watch } from 'vue';
import { formSchemaRules, formSubmitText } from './form-widgets.mjs';

// 运行态表单图元：结构来自 `config.schema`（form-create 规则数组），
// 值只存在本组件与宿主 formStore 里，不写回画面文档。
// 设计态同样渲染（所见即所得），但不接指针事件——选择与拖拽归 Leafer 编辑器。
const props = defineProps<{
    node: SymbolNodeView
    config: Record<string, unknown>
    data?: Record<string, unknown>
    editing?: boolean
}>()
const emit = defineEmits<{
    event: [payload: Omit<EventPayload, 'nodeId'>]
    request: [request: Omit<NodeDataRequest, 'nodeId'>]
}>()

const schemaError = ref('')
const rules = computed(() => {
    try {
        const next = formSchemaRules(props.config?.schema)
        schemaError.value = ''
        return next
    } catch (cause) {
        schemaError.value = cause instanceof Error ? cause.message : String(cause)
        return []
    }
})
const submitText = computed(() => formSubmitText(props.config))
const values = reactive<Record<string, unknown>>({})

/** 配置里给了初始值就用它打底；换 schema 或改初始值时整体重置，不残留上一张表单的字段。 */
watch(
    () => JSON.stringify([props.config?.schema ?? null, props.config?.initialValues ?? null]),
    () => {
        for (const key of Object.keys(values)) delete values[key]
        const initial = props.config?.initialValues
        if (initial && typeof initial === 'object' && !Array.isArray(initial)) {
            Object.assign(values, initial)
        }
    },
    { immediate: true }
)

/**
 * 运行态回填：图元被显示条件隐藏后重建时，值从宿主 formStore 回来。
 * 仓库是唯一事实源，组件只做镜像；回填不再触发 CHANGE，否则会和仓库写入互相推动。
 */
watch(
    () => props.data,
    (data) => {
        if (!data || typeof data !== 'object' || Array.isArray(data)) return
        if (JSON.stringify(data) === JSON.stringify(values)) return
        for (const key of Object.keys(values)) {
            if (!Object.hasOwn(data, key)) delete values[key]
        }
        Object.assign(values, data)
    },
    { deep: true }
)

const option = computed(() => ({
    form: {
        labelPosition: props.config?.labelPosition === 'left' ? 'left' : 'top',
        labelWidth: 'auto'
    },
    // 提交按钮由图元自己声明：宿主通过 `visibleWhen` 控制整块表单是否出现，
    // 不再让 form-create 的默认按钮绕开这条链路。
    submitBtn: {
        show: Boolean(submitText.value),
        innerText: submitText.value || '提交',
        type: 'primary',
        disabled: props.editing === true
    },
    resetBtn: { show: false }
}))

function onChange(value: Record<string, unknown> | undefined) {
    if (!value || typeof value !== 'object') return
    // 移除的字段也要从本地值表里消失，否则「清空某字段」在提交时仍会被带上。
    for (const key of Object.keys(values)) {
        if (!Object.hasOwn(value, key)) delete values[key]
    }
    Object.assign(values, value)
    if (props.editing === true) return
    emit('event', {
        type: 'CHANGE',
        value: { source: 'form', values: snapshot() }
    })
}

/** 值的深拷贝：运行态仓库与组件之间不共享引用，避免两边同时改同一个数组。 */
function snapshot(): Record<string, unknown> {
    try {
        return JSON.parse(JSON.stringify(values))
    } catch {
        return { ...values }
    }
}

function submit(formData?: Record<string, unknown>) {
    if (props.editing === true) return
    if (formData && typeof formData === 'object') {
        Object.assign(values, formData)
    }
    if (!rules.value.length) return
    const payload = snapshot()
    emit('event', { type: 'CHANGE', value: { source: 'form', values: payload } })
    emit('request', {
        kind: 'submit',
        params: { source: 'form', values: payload }
    })
}
</script>

<template>
    <section class="dynamic-form">
        <header v-if="config.title" class="dynamic-form__head">{{ String(config.title) }}</header>
        <p v-if="!rules.length && !schemaError" class="dynamic-form__hint">
            在右侧属性面板的「表单结构」里填 form-create 规则 JSON。
        </p>
        <p v-if="schemaError" class="dynamic-form__error" role="alert">{{ schemaError }}</p>
        <FormCreate v-else-if="rules.length" :model-value="values" :rule="rules" :option="option"
            :disabled="editing === true" @update:model-value="onChange" @submit="submit" />
    </section>
</template>

<style scoped>
.dynamic-form {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    height: 100%;
    padding: 8px 12px;
    overflow: auto;
    box-sizing: border-box;
    border: 1px solid var(--el-border-color, #2b3a46);
    border-radius: 4px;
    background: var(--el-bg-color, #0f1b28);
    color: var(--el-text-color-primary, #d8e7f0);
}

.dynamic-form__head {
    font-size: 14px;
    font-weight: 600;
}

.dynamic-form__hint {
    margin: 0;
    color: var(--el-text-color-secondary, #8aa0b2);
    font-size: 12px;
    line-height: 1.6;
}

.dynamic-form__error {
    margin: 0;
    color: var(--el-color-danger, #f56c6c);
    font-size: 12px;
}
</style>
