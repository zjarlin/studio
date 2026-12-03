<script setup lang="ts">
import type { DrawingNode } from '@scada-kernel/graphics/scene.mjs'
import type { SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import { normalizeSymbolConfig } from '@zjarlin/canvas-kernel/plugin/config'
import { ElButton, ElSwitch } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import PanelInput from './PanelInput.vue'
import type { Field } from './types.ts'

// 组件参数面板：先给「作者声明过的字段」直接渲染输入框，再留一段 JSON 兜底。
// 字段表来自图元入口 SFC 的 defineProps / withDefaults（props-contract.mjs），
// 与运行时 iframe 里那份契约同源；解析不出来的复杂类型（对象、数组、外部类型）
// 仍然只能走 JSON，但简单标量不该逼用户手写 JSON。

const props = defineProps<{ node: DrawingNode; editing: boolean; definition?: SymbolDefinition }>()
const emit = defineEmits<{ update: [patch: Partial<DrawingNode>] }>()
const { t } = useI18n({
    useScope: 'local', fallbackLocale: 'zh',
    messages: {
        zh: {
            title: '组件参数（JSON）',
            apply: '应用组件参数',
            hint: '参数保存在当前图元配置中；应用后可撤销。运行态只读。',
            invalid: '组件参数必须是合法 JSON 对象',
            object: '组件参数必须是 JSON 对象，不能是数组或空值',
            fields: '组件参数',
            fieldsHint: '字段来自入口组件的 defineProps；改一项即时生效，可撤销。',
            required: '必填',
            fallback: '其它参数（含嵌套结构）请用下面的 JSON 编辑。'
        },
        en: {
            title: 'Component props (JSON)',
            apply: 'Apply component props',
            hint: 'Props are saved in this node configuration and can be undone. Read-only at runtime.',
            invalid: 'Component props must be a valid JSON object',
            object: 'Component props must be a JSON object, not an array or null',
            fields: 'Component props',
            fieldsHint: 'Fields come from the entry component defineProps; each edit applies immediately and can be undone.',
            required: 'required',
            fallback: 'Use the JSON editor below for nested or complex props.'
        }
    }
})
const draft = ref('')
const error = ref('')
const contract = ref<Field[]>([])
const fields = computed(() => contract.value.filter((field) => field.type !== 'unknown'))
let contractToken = 0

// 契约只依赖图元定义，与节点无关；解析在宿主侧做，失败就退回全 JSON。
watch(
    () => props.definition?.html,
    async (html) => {
        const token = ++contractToken
        if (!html?.sourcePackage && !html?.vueSource) {
            contract.value = []
            return
        }
        try {
            const module = await import('@scada-symbols/graphics/symbol-source-package/props-contract.mjs')
            if (token !== contractToken) return
            contract.value = module.sourceComponentProps(html).filter(
                (field): field is Field => Boolean(field) && typeof field.name === 'string'
            )
        } catch {
            if (token === contractToken) contract.value = []
        }
    },
    { immediate: true }
)

function componentProps(): Record<string, unknown> {
    const value = props.node.config?.componentProps
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

// 节点切换与历史回放跟随文档；其它配置键变化不覆盖未应用的参数草稿。
watch([() => props.node.id, () => props.node.symbol, () => JSON.stringify(props.node.config?.componentProps ?? {}), () => props.editing], () => {
    draft.value = JSON.stringify(props.node.config?.componentProps ?? {}, null, 2)
    error.value = ''
}, { immediate: true })

function apply(componentPropsValue: Record<string, unknown>) {
    if (!props.editing) return
    try {
        const config = normalizeSymbolConfig(props.node.symbol, { ...props.node.config, componentProps: componentPropsValue })
        error.value = ''
        emit('update', { config })
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
    }
}

function applyDraft() {
    if (!props.editing) return
    try {
        let value: unknown
        try { value = JSON.parse(draft.value) } catch { throw new Error(t('invalid')) }
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(t('object'))
        // 不在应用前重排草稿：被拒绝的输入必须原样留在框里（用户才能看出哪儿错了）。
        // 应用成功后节点配置变化会经上面的 watch 写回规范化的 JSON。
        apply(value as Record<string, unknown>)
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
    }
}

function valueOf(field: Field): unknown {
    const configured = componentProps()
    return Object.hasOwn(configured, field.name) ? configured[field.name] : field.default
}

function textOf(field: Field): string {
    const value = valueOf(field)
    return value === undefined || value === null ? '' : String(value)
}

/** 标量字段写回：数字先拦非法值，布尔由开关直接给 true/false。 */
function setField(field: Field, raw: string) {
    if (!props.editing) return
    let value: unknown = raw
    if (field.type === 'number') {
        // 空输入/非法字符经 Number 会变 NaN，写进配置后校验不过；直接忽略这次输入。
        if (raw.trim() === '' || !Number.isFinite(Number(raw))) return
        value = Number(raw)
    }
    apply({ ...componentProps(), [field.name]: value })
}

function setBooleanField(field: Field, value: string | number | boolean) {
    if (!props.editing) return
    apply({ ...componentProps(), [field.name]: value === true })
}

/**
 * JSON 兜底编辑器：内容由 v-model 走本地草稿，失焦时才解析。
 * 和事件绑定里的动作值一样，`el-input` 受控，必须保留草稿态，否则边输边被重置。
 */
function applyDraftValue(value: string) {
    draft.value = value
}
</script>

<template>
    <section class="source-component-props">
        <template v-if="fields.length">
            <header class="source-component-props__head">{{ t('fields') }}</header>
            <label v-for="field in fields" :key="field.name" class="source-component-props__field">
                <span>
                    {{ field.name }}
                    <em v-if="field.required" class="source-component-props__required">{{ t('required') }}</em>
                </span>
                <ElSwitch v-if="field.type === 'boolean'" size="small" :aria-label="field.name"
                    :model-value="Boolean(valueOf(field))" :disabled="!editing"
                    @update:model-value="(value: string | number | boolean) => setBooleanField(field, value)" />
                <PanelInput v-else :type="field.type === 'number' ? 'number' : 'text'" :aria-label="field.name"
                    :model-value="textOf(field)" :disabled="!editing"
                    @change="(value: string) => setField(field, value)" />
            </label>
            <p class="source-component-props__hint">{{ t('fieldsHint') }}</p>
        </template>
        <label class="source-component-props__json">
            {{ t('title') }}<PanelInput type="textarea" :rows="7" :model-value="draft" :aria-label="t('title')"
                :readonly="!editing" @change="applyDraftValue" />
        </label>
        <p class="source-component-props__hint">{{ fields.length ? t('fallback') : t('hint') }}</p>
        <p v-if="error" class="source-component-props__error" role="alert">{{ error }}</p>
        <ElButton type="primary" :disabled="!editing" @click="applyDraft">{{ t('apply') }}</ElButton>
    </section>
</template>

<style scoped>
.source-component-props {
    display: grid;
    gap: 6px;
}

.source-component-props__head {
    font-size: 12px;
    font-weight: 600;
    color: var(--scada-text-strong);
}

.source-component-props__field {
    display: grid;
    gap: 4px;
}

.source-component-props__field>span {
    display: flex;
    gap: 6px;
    align-items: baseline;
}

.source-component-props__required {
    font-style: normal;
    font-size: 11px;
    color: var(--el-color-warning, #e6a23c);
}

.source-component-props__field input {
    box-sizing: border-box;
    width: 100%;
    color: var(--scada-text-strong);
    background: var(--scada-bg-input);
    border: 1px solid var(--scada-border);
    border-radius: 4px;
    padding: 5px 6px;
}

.source-component-props__field input[type='checkbox'] {
    width: auto;
}

.source-component-props__json {
    display: grid;
    gap: 4px;
}

textarea {
    box-sizing: border-box;
    width: 100%;
    resize: vertical;
    font-family: monospace;
    color: var(--scada-text-strong);
    background: var(--scada-bg-input);
    border: 1px solid var(--scada-border);
    border-radius: 4px;
    padding: 6px;
}

p {
    margin: 0;
    font-size: 12px;
    color: var(--scada-text-dim);
}

.source-component-props__error {
    color: var(--el-color-danger, #f56c6c);
}
</style>
