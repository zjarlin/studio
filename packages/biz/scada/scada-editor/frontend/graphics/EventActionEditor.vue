<script setup lang="ts">
import { SCADA_ACTION_TYPES } from '@scada-kernel/graphics/events.mjs'
import type { JsonValue, ScadaAction, ScadaActionType } from '@scada-kernel/types/scada.ts'
import { ElButton, ElOption, ElSelect } from 'element-plus'
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AssetReferenceField from './AssetReferenceField.vue'
import DialogActionFields from './DialogActionFields.vue'
import HttpActionFields from './HttpActionFields.vue'
import { graphicsMessages } from './messages.ts'
import PanelInput from './PanelInput.vue'
import type { ScadaAssetChoice } from './types.ts'

const props = withDefaults(
    defineProps<{
        action: ScadaAction
        editing: boolean
        /** 接口资产：HTTP 动作引用 Postman 式配方，而不是在节点里散落 URL。 */
        apiAssets?: ScadaAssetChoice[]
        /** 画面资产：切换画面只能选当前租户里真实存在的画面，而不是手填标识。 */
        screens: ScadaAssetChoice[]
        /** 流程资产：运行流程的标识由宿主注入，作者看不到它就无从填起。 */
        flows: ScadaAssetChoice[]
        /** 脚本资产：同流程，脚本标识也只能从当前租户里选。 */
        scripts: ScadaAssetChoice[]
    }>(),
    { apiAssets: () => [] }
)
const emit = defineEmits<{
    update: [patch: Partial<ScadaAction>]
    'change-type': [type: ScadaActionType]
    remove: []
}>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

// 草稿只保留「正在输入且还没解析成功」的 JSON；提交后动作对象仍是唯一真相源。
const draft = ref<string | null>(null)
const invalid = ref(false)

watch(
    () => [props.action.type, props.action.value],
    () => {
        draft.value = null
        invalid.value = false
    }
)

function hasValue(type: ScadaActionType) {
    return ['SET_VARIABLE', 'WRITE_DEVICE', 'RUN_FLOW', 'RUN_SCRIPT', 'HTTP_REQUEST'].includes(type)
}

function actionValue() {
    return draft.value ?? (props.action.value === undefined ? '' : JSON.stringify(props.action.value))
}

function updateValue(next: string | undefined) {
    const text = next ?? ''
    draft.value = text
    // JSON.parse 的结果一定是 JSON 值；声明成 JsonValue 让动作协议保持类型一致。
    let value: JsonValue | undefined
    try {
        value = text.trim() ? (JSON.parse(text) as JsonValue) : undefined
    } catch {
        invalid.value = true
        return
    }
    invalid.value = false
    draft.value = null
    emit('update', { value })
}

function targetPlaceholder(type: ScadaActionType) {
    if (type === 'WRITE_DEVICE') return t('actionDeviceTarget')
    if (type === 'SET_VARIABLE') return t('actionVariableTarget')
    return t('actionHttpTarget')
}

function changeType(value: string | number | boolean | undefined) {
    if (typeof value === 'string') emit('change-type', value as ScadaActionType)
}
</script>

<template>
    <div class="event-action">
        <ElSelect class="event-action__type" size="small" :model-value="action.type" :disabled="!editing"
            :aria-label="t('actionType')" popper-class="scada-select-popper" @change="changeType">
            <ElOption v-for="actionType in SCADA_ACTION_TYPES" :key="actionType" :value="actionType"
                :label="t('actions.' + actionType)" />
        </ElSelect>
        <PanelInput v-if="action.type === 'SHOW_MESSAGE'" :model-value="action.message ?? ''"
            :disabled="!editing" :placeholder="t('actionMessage')"
            @change="(value: string) => emit('update', { message: value })" />
        <DialogActionFields v-else-if="action.type === 'SHOW_DIALOG'" :action="action" :editing="editing"
            @update="emit('update', $event)" />
        <!-- key 只用来在切换动作类型时重建选区状态（手填模式不跟着串到下一个动作）。 -->
        <AssetReferenceField v-else-if="action.type === 'RUN_FLOW'" :key="'flow'" :value="action.flowKey"
            :choices="flows" :disabled="!editing" :label="t('actionFlow')" :placeholder="t('actionFlowPlaceholder')"
            :hint="t('actionFlowHint')" @update="emit('update', { flowKey: $event })" />
        <AssetReferenceField v-else-if="action.type === 'RUN_SCRIPT'" :key="'script'" :value="action.scriptCode"
            :choices="scripts" :disabled="!editing" :label="t('actionScript')"
            :placeholder="t('actionScriptPlaceholder')" :hint="t('actionScriptHint')"
            @update="emit('update', { scriptCode: $event })" />
        <AssetReferenceField v-else-if="action.type === 'OPEN_SCREEN'" :key="'screen'" :value="action.screenKey"
            :choices="screens" :disabled="!editing" :label="t('actionScreen')"
            :placeholder="t('actionScreenPlaceholder')" :hint="t('actionScreenHint')"
            @update="emit('update', { screenKey: $event })" />
        <template v-else-if="action.type === 'SET_STATE'">
            <div class="event-action__state">
                <PanelInput :model-value="action.stateKey ?? ''" :disabled="!editing"
                    :placeholder="t('actionStateKeyPlaceholder')" :aria-label="t('actionStateKey')"
                    @change="(value: string) => emit('update', { stateKey: value })" />
                <ElSelect size="small" :model-value="action.operator ?? 'set'" :disabled="!editing"
                    :aria-label="t('actionStateOperator')" popper-class="scada-select-popper"
                    @change="(value: string | number | boolean | undefined) => emit('update', { operator: value === 'toggle' ? 'toggle' : 'set' })">
                    <ElOption value="set" :label="t('actionStateSet')" />
                    <ElOption value="toggle" :label="t('actionStateToggle')" />
                </ElSelect>
                <PanelInput v-if="(action.operator ?? 'set') === 'set'"
                    :model-value="action.value === undefined ? 'true' : JSON.stringify(action.value)"
                    :disabled="!editing" :placeholder="t('actionValue')" :aria-label="t('actionValue')"
                    @change="updateValue" />
            </div>
        </template>
        <PanelInput v-else-if="action.type === 'DELAY'" class="event-action__wide" type="number" :min="0"
            :max="86400000" :model-value="String(action.delayMillis ?? 0)" :disabled="!editing"
            :placeholder="t('actionDelay')"
            @change="(value: string) => emit('update', { delayMillis: Number(value) })" />
        <HttpActionFields v-else-if="action.type === 'HTTP_REQUEST'" :action="action" :api-assets="apiAssets"
            :editing="editing" @update="emit('update', $event)" />
        <PanelInput v-else class="event-action__wide" :model-value="action.target ?? ''" :disabled="!editing"
            :placeholder="targetPlaceholder(action.type)"
            @change="(value: string) => emit('update', { target: value })" />
        <label v-if="hasValue(action.type)" class="event-action__value">
            {{ t('actionValue') }}
            <PanelInput type="textarea" :rows="3" :model-value="actionValue()" :disabled="!editing"
                :placeholder="t('actionValuePlaceholder', { objectExample: JSON.stringify({ key: 'value' }) })"
                :aria-label="t('actionValue')" :aria-invalid="invalid || false" @change="updateValue" />
            <span v-if="invalid" role="alert">{{ t('actionValueInvalid') }}</span>
        </label>
        <ElButton class="event-action__remove" size="small" type="danger" plain :disabled="!editing"
            @click="emit('remove')">
            {{ t('removeAction') }}
        </ElButton>
    </div>
</template>

<style scoped src="./event-bindings.css"></style>
