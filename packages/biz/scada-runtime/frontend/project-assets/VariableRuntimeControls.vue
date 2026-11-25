<script setup lang="ts">
import { useI18n } from '@scada-host/host/i18n.ts';
import { useService } from '@zjarlin/cordis-ext/frontend/vue';
import { reactive, ref, watch } from 'vue';
import { ScadaRuntimeService, type VariableRuntime } from '../../shared/index.ts';

const props = defineProps<{ state?: VariableRuntime; disabled: boolean }>()
const emit = defineEmits<{
    updated: [state: VariableRuntime]
    dirty: [value: boolean]
    saving: [value: boolean]
}>()
const { t } = useI18n()
const runtimeService = useService(ScadaRuntimeService)
const saving = ref(false)
const edited = ref(false)
const error = ref('')
const revision = ref('')
const form = reactive({ intervalMillis: 1000, historyEnabled: true, retentionDays: 30 })
watch(edited, (value) => emit('dirty', value))
watch(saving, (value) => emit('saving', value))
watch(
    () => props.state,
    (state) => {
        if (!state || edited.value || saving.value) return
        revision.value = state.revision
        Object.assign(form, state)
    },
    { immediate: true }
)

function reload() {
    edited.value = false
    revision.value = props.state?.revision ?? ''
    Object.assign(form, props.state)
    error.value = ''
}

async function save(enabled: boolean) {
    if (!props.state || saving.value) return
    saving.value = true
    error.value = ''
    try {
        const state = await runtimeService.saveRuntime({
            expectedRevision: revision.value,
            enabled,
            intervalMillis: form.intervalMillis,
            historyEnabled: form.historyEnabled,
            retentionDays: form.retentionDays
        })
        edited.value = false
        revision.value = state.revision
        emit('updated', state)
    } catch (cause) {
        error.value = String((cause as Error).message ?? cause)
    } finally {
        saving.value = false
    }
}
</script>

<template>
    <section class="variable-runtime" :aria-label="t('scada.variableRuntime')">
        <header>
            <strong>{{ t('scada.variableRuntime') }}</strong>
            <ElTag :type="state?.status === 'RUNNING' ? 'success' : 'info'">{{
                t('scada.runtime' + (state?.status ?? 'WAITING'))
                }}</ElTag>
            <span v-if="state?.lastRunAt">{{ t('scada.lastRunAt') }} {{ new Date(state.lastRunAt).toLocaleString()
                }}</span>
        </header>
        <p>{{ t('scada.variableRuntimeHint') }}</p>
        <div class="runtime-settings">
            <label>{{ t('scada.scanInterval') }}
                <ElInputNumber v-model="form.intervalMillis" :aria-label="t('scada.scanInterval')" :min="1000"
                    :max="3600000" :step="1000" :disabled="saving || disabled" @change="edited = true" />
            </label>
            <ElCheckbox v-model="form.historyEnabled" :disabled="saving || disabled" @change="edited = true">{{
                t('scada.recordHistory') }}</ElCheckbox>
            <label>{{ t('scada.historyRetention') }}
                <ElInputNumber v-model="form.retentionDays" :aria-label="t('scada.historyRetention')" :min="1"
                    :max="365" :disabled="saving || disabled" @change="edited = true" />
            </label>
            <ElButton type="primary" :disabled="disabled || !state" :loading="saving" @click="save(true)">{{
                t(state?.enabled ? 'scada.applyRuntime' : 'scada.startRuntime') }}</ElButton>
            <ElButton v-if="state?.enabled" :disabled="disabled" :loading="saving" @click="save(false)">{{
                t('scada.stopRuntime')
                }}</ElButton>
            <ElButton v-if="edited" :disabled="saving" @click="reload">{{ t('scada.reload') }}</ElButton>
        </div>
        <ElAlert v-if="error" :title="error" type="error" :closable="false" />
    </section>
</template>

<style scoped>
.variable-runtime {
    padding: 12px 0;
    border-bottom: 1px solid var(--el-border-color);
}

header,
.runtime-settings {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
}

header span,
p {
    font-size: 12px;
    color: var(--el-text-color-secondary);
}

label {
    display: flex;
    align-items: center;
    gap: 8px;
}

.el-alert {
    margin-top: 12px;
}
</style>
