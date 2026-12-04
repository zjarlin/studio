<script setup lang="ts">
import type { ScadaAction } from '@scada-kernel/types/scada'
import { ElOption, ElSelect } from 'element-plus'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages'
import PanelInput from './PanelInput.vue'

// HTTP 动作的地址来源：接口资产（Postman 配方）或直接 URL，二选一。
const props = defineProps<{
    action: ScadaAction
    apiAssets: { code: string; name: string }[]
    editing: boolean
}>()
const emit = defineEmits<{ update: [patch: Partial<ScadaAction>] }>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

function select(value: string | number | boolean | undefined) {
    const next = typeof value === 'string' ? value : ''
    emit('update', {
        apiKey: next || undefined,
        target: next ? undefined : (props.action.target || '')
    })
}

function changeTarget(value: string | undefined) {
    emit('update', { target: (value ?? '').trim() })
}
</script>

<template>
    <ElSelect filterable size="small" :model-value="action.apiKey ?? ''" :disabled="!editing"
        :aria-label="t('actionApiAsset')" popper-class="scada-select-popper" @change="select">
        <ElOption value="" :label="t('actionApiDirect')" />
        <ElOption v-for="api in apiAssets" :key="api.code" :value="api.code"
            :label="api.name + ' · ' + api.code" />
    </ElSelect>
    <PanelInput v-if="!action.apiKey" :model-value="action.target ?? ''" :disabled="!editing"
        :placeholder="t('actionHttpTarget')" @change="changeTarget" />
    <label v-else class="http-action__hint">
        {{ t('actionResponseLogic') }}
        <PanelInput type="textarea" :rows="5" :maxlength="2000" :model-value="action.expression ?? ''"
            :disabled="!editing" :aria-label="t('actionResponseLogic')"
            @change="value => emit('update', { expression: value.trim() || undefined })" />
    </label>
</template>

<style scoped>
.http-action__hint {
    grid-column: 1 / -1;
    color: var(--scada-text-dim);
    font-size: 11px;
}
</style>
