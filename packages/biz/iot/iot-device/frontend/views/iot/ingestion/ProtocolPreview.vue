<template>
    <UiCollapse>
        <UiCollapseItem :title="t('iotIngestion.preview')" name="preview">
            <UiForm label-position="top" class="preview-form">
                <UiFormItem :label="t('iotIngestion.channel')"><UiInput v-model="channel" /></UiFormItem>
                <UiFormItem :label="t('iotIngestion.encoding')"><UiSegmented v-model="encoding"
                        :options="['TEXT', 'HEX', 'BASE64']" /></UiFormItem>
                <UiFormItem :label="t('iotIngestion.payload')" class="wide">
                    <UiInput v-model="payload" type="textarea" :rows="4" />
                    <UiButton v-if="sample !== undefined" text size="small" @click="fillSample">{{
                        t('iotIngestion.fillSample') }}</UiButton>
                </UiFormItem>
                <UiButton :loading="busy" :disabled="!canDecode" @click="preview('decode')">{{
                    t('iotIngestion.decode')
                }}</UiButton>
                <p v-if="!canDecode" class="wide decode-hint">{{ t('iotIngestion.decodeNeedsMapping') }}</p>
                <UiDivider class="wide" />
                <UiFormItem :label="t('iotIngestion.identifier')"><UiInput v-model="identifier" /></UiFormItem>
                <UiFormItem :label="t('iotIngestion.parameters')"><UiInput v-model="parameters" type="textarea"
                        :rows="3" /></UiFormItem>
                <UiButton :loading="busy" @click="preview('encode')">{{
                    t('iotIngestion.encode')
                }}</UiButton>
                <UiAlert v-if="error" :title="error" type="error" :closable="false" class="wide" />
                <pre v-else-if="result" class="wide preview-result"
                    :aria-label="t('iotIngestion.result')">{{ result }}</pre>
            </UiForm>
        </UiCollapseItem>
    </UiCollapse>
</template>
<script setup lang="ts">
import { UiForm, UiFormItem, UiInput, UiButton, UiDivider, UiAlert, UiCollapse, UiCollapseItem, UiSegmented } from '@zjarlin/ui-overlay'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
    IotIngestionService,
    type IngestionPreviewInput,
    type IngestionPreviewMode
} from '../../../../shared/assembly.ts'
import { parseJsonObject } from './schema.ts'
import type { ConnectionDraft } from './types.ts'
const props = defineProps<{
    connection: ConnectionDraft
    record?: Record<string, unknown>
    sample?: unknown
    sampleEncoding?: string
    config?: Record<string, unknown>
    context?: Record<string, unknown> | null
    /** 通用映射在尚无字段映射配置时不可解码，禁用按钮并提示先配置。 */
    canDecode?: boolean
}>()
const { t } = useI18n()
// 预览是一次纯计算：解码这包报文 / 编码这个属性，落不落库都由服务实现决定。
const ingestion = useService(IotIngestionService)
const channel = ref(''),
    payload = ref(''),
    encoding = ref('TEXT'),
    identifier = ref(''),
    parameters = ref('{}')
const busy = ref(false),
    error = ref(''),
    result = ref('')
let sequence = 0
watch(
    () => JSON.stringify(props.connection),
    () => {
        sequence++
        result.value = ''
        error.value = ''
    }
)
/** 从异常文本里取第一条有效信息；去掉 requestId 行和堆栈帧。 */
function briefError(cause: unknown): string {
    const raw = cause instanceof Error ? cause.message : String(cause)
    const line = raw
        .split('\n')
        .map((item) => item.trim())
        .find((item) => item && !/^(at\s|Caused by:|请求标识:)/.test(item))
    return line || t('iotIngestion.loadFailed')
}
function fillSample() {
    if (props.sample === undefined) return
    payload.value =
        typeof props.sample === 'string' ? props.sample : JSON.stringify(props.sample, null, 2)
    encoding.value = props.sampleEncoding || 'TEXT'
    result.value = ''
    error.value = ''
}
async function preview(mode: IngestionPreviewMode) {
    if (mode === 'decode' && props.canDecode === false) {
        error.value = t('iotIngestion.decodeNeedsMapping')
        result.value = ''
        return
    }
    const current = ++sequence
    busy.value = true
    error.value = ''
    result.value = ''
    try {
        const key = props.record?.gatewayDeviceKey || props.record?.deviceKey
        const input: IngestionPreviewInput = {
            capabilityKey: props.connection.capabilityKey || null,
            config: props.config || props.connection.configuration,
            context: props.context || null,
            attributes: key ? { gatewayDeviceKey: String(key) } : {},
            ...(mode === 'decode'
                ? {
                    channel: channel.value,
                    payload: payload.value,
                    payloadEncoding: encoding.value
                }
                : {
                    thingIdentifier: identifier.value,
                    parameters: parseJsonObject(parameters.value, t('iotIngestion.parameters'))
                })
        }
        const response = await ingestion.preview(mode, input)
        if (current === sequence) result.value = JSON.stringify(response, null, 2)
    } catch (cause) {
        // 后端异常可能含完整堆栈，只保留首个有意义的行，避免错误区刷屏。
        if (current === sequence) error.value = briefError(cause)
    } finally {
        busy.value = false
    }
}
</script>
<style scoped>
.preview-form {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
    gap: 8px 20px;
}

.wide {
    grid-column: 1 / -1;
}

.preview-form>.el-button {
    justify-self: start;
    margin: 0;
}

.preview-result {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 320px;
    overflow: auto;
}

.decode-hint {
    margin: 0;
    font-size: 12px;
    color: var(--el-text-color-secondary);
}
</style>
