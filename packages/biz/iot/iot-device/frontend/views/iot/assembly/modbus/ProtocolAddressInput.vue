<template>
    <UiInput v-model="model" :disabled="disabled" :placeholder="placeholder">
        <template v-if="supported" #append><UiTooltip :content="`配置${label}`"><UiButton :icon="'ep:setting'"
                    :disabled="disabled || !connection" :aria-label="`配置${label}`"
                    @click="open" /></UiTooltip></template>
    </UiInput>
    <UiDialog v-model="visible" :title="`${label} · ${propertyTitle}`" width="min(640px, calc(100vw - 24px))" top="6vh"
        class="protocol-address-dialog" append-to-body destroy-on-close>
        <div v-if="connection" class="address-body">
            <div class="address-context"><strong>{{ connection.name }}</strong><UiTag size="small">{{
                connection.protocolCode }}</UiTag><UiTag size="small" type="info">{{ connection.driverId
                    }}</UiTag>
            </div>
            <div v-if="schema" class="property-context">
                <span class="property-context-label">物模型</span>
                <UiTag size="small" effect="plain">{{ schema.type || '未声明类型' }}</UiTag>
                <UiTag v-if="schema.unit" size="small" effect="plain">单位 {{ schema.unit }}</UiTag>
                <UiTag v-if="schema.enum" size="small" effect="plain">枚举 {{ schema.enum.length }} 项</UiTag>
                <UiTag v-if="schema.minimum !== undefined || schema.maximum !== undefined" size="small"
                    effect="plain">范围
                    {{ schema.minimum ?? '−∞' }} ~ {{ schema.maximum ?? '+∞' }}</UiTag>
                <UiTag size="small" effect="plain">{{ schema.writeOnly ? '只写' : schema.readOnly ? '只读' : '可读写'
                    }}</UiTag>
            </div>
            <UiSegmented v-if="supported" v-model="mode"
                :options="[{ label: '结构化地址', value: 'structured' }, { label: '原始地址', value: 'raw' }]" class="mode"
                @change="switchMode" />
            <UiForm v-if="mode === 'structured' && fields" label-width="120px" class="address-form">
                <ProtocolAddressFields v-model="fields" :connection="connection" :writable="!!writable" />
            </UiForm>
            <UiInput v-else v-model="raw" type="textarea" :rows="3" :placeholder="placeholder" />
            <!-- 预览是**该协议规范的地址串**（`%DB1.DBW0:INT` / `D100:INT` / `holding-register:1:INT`），
                 不是我们的中间表示：现场就是这个写法，能直接对着编程软件核对。
                 「给驱动的那串」只在排障时才需要，收在下面一行，默认折叠。 -->
            <UiAlert v-if="preview.error" :title="preview.error" type="error" :closable="false" class="preview" />
            <UiForm v-else label-width="120px" class="preview">
                <UiFormItem :label="t('iotAssembly.connectionAddress')"><UiInput
                        :model-value="preview.address" readonly /></UiFormItem>
                <UiFormItem v-if="preview.driverAddress !== preview.address"
                    :label="t('iotAssembly.driverAddress')"><UiInput
                        :model-value="preview.driverAddress" readonly /></UiFormItem>
            </UiForm>
        </div>
        <template #footer><UiButton @click="visible = false">取消</UiButton><UiButton type="primary"
                :disabled="!!preview.error" @click="apply">确定</UiButton></template>
    </UiDialog>
</template>
<script setup lang="ts">
import { UiInput, UiTooltip, UiButton, UiDialog, UiTag, UiSegmented, UiForm, UiAlert, UiFormItem } from '@zjarlin/ui-overlay'
import { convertPlc4xAddress, normalizeProtocolName } from '@zjarlin/plc4x-ts/shared'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ConnectionConfiguration } from '../shared/types.ts'
import type { ProtocolAddress } from './protocolAddress.ts'
import { defaultAddress, parseProtocolAddress, renderProtocolAddress } from './protocolAddress.ts'
import ProtocolAddressFields from './ProtocolAddressFields.vue'

const { t } = useI18n()
const props = defineProps<{ connection?: ConnectionConfiguration; disabled?: boolean; placeholder?: string; propertyTitle: string; label: string; writable?: boolean; schema?: Record<string, any> }>()
const model = defineModel<string | undefined>()
const visible = ref(false)
const mode = ref<'structured' | 'raw'>('structured')
const fields = ref<ProtocolAddress>()
const raw = ref('')
const supported = computed(() => !!defaultAddress(props.connection?.protocolCode || ''))
/**
 * 预览：地址串 + （必要时）驱动真正收到的那串。
 *
 * 第二串只在两者不同时出现（PLC4X 语法 → 驱动写法：`holding-register:1` → `holding:0`、
 * `%DB1.DBW0` → `DB1.0`）。平时不需要看它 —— 它是排障时「平台地址换算错了吗」的判据，
 * 而不是配置项。换算失败只警告，不拦保存：某些复杂语法本来就只有驱动认得，
 * 强拦会把可用的点位挡在门外。
 */
const preview = computed(() => {
    if (mode.value === 'raw') {
        return { address: raw.value.trim(), driverAddress: '', error: '' }
    }
    try {
        if (!fields.value || !props.connection) {
            throw new Error(t('iotAssembly.addressNeedsConnection'))
        }
        const address = renderProtocolAddress(fields.value, props.connection.driverId, props.writable)
        return { address, driverAddress: driverAddressOf(address), error: '' }
    } catch (error) {
        return { address: '', driverAddress: '', error: error instanceof Error ? error.message : String(error) }
    }
})
/** 平台地址 → 驱动地址；协议没有换算实现或语法不认识时返回空串（不显示这一行）。 */
function driverAddressOf(address: string) {
    try {
        return convertPlc4xAddress(address, normalizeProtocolName(props.connection?.protocolCode ?? '')).address
    } catch {
        return ''
    }
}
function parse(text: string) {
    const connection = props.connection!
    return parseProtocolAddress(connection.protocolCode, connection.driverId, text)
}
function open() {
    if (!props.connection || props.disabled) {
        return
    }
    raw.value = model.value || ''
    fields.value = raw.value ? parse(raw.value) : defaultAddress(props.connection.protocolCode, addressSchema(props.schema, props.writable))
    mode.value = fields.value ? 'structured' : 'raw'
    visible.value = true
}
function switchMode(value: string | number | boolean | undefined) {
    if (value === 'raw') {
        if (fields.value) {
            try {
                raw.value = renderProtocolAddress(fields.value, props.connection!.driverId, props.writable)
            } catch {
                // 无效草稿不覆盖先前的原始地址。
            }
        }
        return
    }
    fields.value = parse(raw.value)
    if (!fields.value && !raw.value) {
        fields.value = defaultAddress(props.connection!.protocolCode, addressSchema(props.schema, props.writable))
    }
    if (!fields.value) {
        mode.value = 'raw'
    }
}
function apply() {
    if (!preview.value.error) {
        model.value = preview.value.address || undefined
        visible.value = false
    }
}
watch(() => [props.connection?.id, props.connection?.driverId, props.connection?.protocolCode, props.disabled], () => { visible.value = false })

function addressSchema(schema: Record<string, any> | undefined, writable: boolean | undefined) {
    if (!schema) return undefined
    // 地址编辑器需要值语义，仅凭 JSON 类型不够。
    return [
        schema.type,
        schema.format,
        schema.unit,
        schema.enum ? `enum(${schema.enum.length})` : '',
        schema.minimum !== undefined ? `min=${schema.minimum}` : '',
        schema.maximum !== undefined ? `max=${schema.maximum}` : '',
        writable ? 'writable' : 'readable'
    ].filter(Boolean).join(';')
}
</script>
<style scoped>
.address-context {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-bottom: 16px;
    overflow-wrap: anywhere;
}

.property-context {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin: -8px 0 16px;
}

.property-context-label {
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.mode {
    margin-bottom: 20px;
}

.preview {
    margin-top: 16px;
}

.address-form :deep(.el-select),
.address-form :deep(.el-input-number) {
    width: 100%;
}

.address-body {
    max-height: calc(88vh - 150px);
    overflow-y: auto;
    padding-right: 4px;
}

@media (max-width: 600px) {
    .address-form :deep(.el-form-item) {
        display: block;
    }

    .address-form :deep(.el-form-item__label) {
        width: auto !important;
        justify-content: flex-start;
    }

    .address-form :deep(.el-form-item__content) {
        margin-left: 0 !important;
    }

    .address-form :deep(.el-segmented) {
        width: 100%;
    }

    .address-form :deep(.el-segmented__item-label) {
        white-space: normal;
    }

    .address-form :deep(.context) {
        margin-left: 0;
    }
}
</style>
