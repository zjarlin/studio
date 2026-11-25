<script setup lang="ts">
import type { ScadaAction } from '@scada-kernel/types/scada';
import { useI18n } from 'vue-i18n';
import { graphicsMessages } from './messages';

// HTTP 动作的地址来源：接口资产（Postman 配方）或直接 URL，二选一。
const props = defineProps<{
    action: ScadaAction
    apiAssets: { code: string; name: string }[]
    editing: boolean
}>()
const emit = defineEmits<{ update: [patch: Partial<ScadaAction>] }>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

function select(value: string) {
    emit('update', {
        apiKey: value || undefined,
        target: value ? undefined : (props.action.target || '')
    })
}

function changeTarget(event: Event) {
    emit('update', { target: (event.target as HTMLInputElement).value })
}
</script>

<template>
    <select :value="action.apiKey ?? ''" :disabled="!editing" :aria-label="t('actionApiAsset')"
        @change="select(($event.target as HTMLSelectElement).value)">
        <option value="">{{ t('actionApiDirect') }}</option>
        <option v-for="api in apiAssets" :key="api.code" :value="api.code">
            {{ api.name }} · {{ api.code }}
        </option>
    </select>
    <input v-if="!action.apiKey" :value="action.target ?? ''" :disabled="!editing" :placeholder="t('actionHttpTarget')"
        @change="changeTarget" />
    <span v-else class="http-action__hint">{{ t('actionApiPick') }}</span>
</template>

<style scoped>
.http-action__hint {
    grid-column: 1 / -1;
    color: var(--el-text-color-secondary);
    font-size: 11px;
}
</style>
