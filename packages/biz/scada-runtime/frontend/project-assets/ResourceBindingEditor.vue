<script setup lang="ts">
import { useI18n } from '@scada-host/host/i18n.ts'
import { resourceFields, type DataSource } from '@scada-kernel/project-assets/data-binding.mjs'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ScadaRuntimeService } from '../../shared/index.ts'

const props = defineProps<{ source?: DataSource }>()
const emit = defineEmits<{ change: [source: DataSource] }>()
const { t } = useI18n()
const runtimeService = useService(ScadaRuntimeService)
const resources = ref<{ code: string; label: string }[]>([])
const code = ref(props.source?.kind === 'resource' ? props.source.code : '')
const mode = ref(props.source?.kind === 'resource' ? props.source.mode : 'field')
const field = ref(props.source?.kind === 'resource' ? props.source.field ?? '' : '')
const recordId = ref(props.source?.kind === 'resource' ? props.source.recordId ?? '' : '')
const fields = ref<{ key: string; label: string }[]>([])
const rows = ref<Record<string, unknown>[]>([])
const primaryKey = ref('id')
const page = ref(1)
const total = ref(0)
const busy = ref(false)
const error = ref('')
let generation = 0
let disposed = false
const selectedVisible = computed(() => rows.value.some((row) => String(row[primaryKey.value]) === recordId.value))
function publish() {
    emit('change', { kind: 'resource', code: code.value, mode: mode.value, field: field.value, recordId: recordId.value })
}
function chooseResource() {
    field.value = ''
    recordId.value = ''
    page.value = 1
    publish()
}
async function load() {
    const current = ++generation
    rows.value = []
    fields.value = []
    total.value = 0
    error.value = ''
    busy.value = Boolean(code.value)
    if (!code.value) { return }
    try {
        const selectedCode = code.value
        const metadata = await runtimeService.resourceMetadata(selectedCode)
        if (!metadata.permissions.read) { throw new Error(t('scada.dataBindingDenied')) }
        const result = await runtimeService.resourcePage(selectedCode, {
            pageNo: page.value,
            pageSize: 20
        })
        if (disposed || current !== generation) { return }
        fields.value = resourceFields(metadata)
        primaryKey.value = String(metadata.option.rowKey ?? 'id')
        rows.value = result.list as Record<string, unknown>[]
        total.value = Number(result.total ?? 0)
    } catch (cause) {
        if (!disposed && current === generation) { error.value = String(cause instanceof Error ? cause.message : cause) }
    } finally {
        if (!disposed && current === generation) { busy.value = false }
    }
}
function rowLabel(row: Record<string, unknown>) {
    return [row[primaryKey.value], ...fields.value.filter((item) => item.key !== primaryKey.value).slice(0, 2).map((item) => row[item.key])]
        .filter((value) => value !== undefined && value !== null).map(String).join(' · ')
}
watch([code, page], load, { immediate: true })
runtimeService.resources()
    .then((value) => { if (!disposed) { resources.value = value } })
    .catch((cause) => { if (!disposed) { error.value = String(cause.message ?? cause) } })
onBeforeUnmount(() => { disposed = true; generation++ })
</script>

<template>
    <div class="resource-binding">
        <label>{{ t('scada.bindingResource') }}
            <select v-model="code" data-testid="binding-resource" @change="chooseResource">
                <option value="">{{ t('scada.choose') }}</option>
                <option v-if="code && !resources.some((item) => item.code === code)" :value="code">{{ code }}</option>
                <option v-for="item in resources" :key="item.code" :value="item.code">{{ item.label }}</option>
            </select>
        </label>
        <label>{{ t('scada.bindingResult') }}
            <select v-model="mode" data-testid="binding-result" @change="publish">
                <option value="field">{{ t('scada.bindingResultField') }}</option>
                <option value="rows">{{ t('scada.bindingResultRows') }}</option>
                <option value="count">{{ t('scada.bindingResultCount') }}</option>
            </select>
        </label>
        <template v-if="mode === 'field'">
            <label>{{ t('scada.bindingRecord') }}
                <select v-model="recordId" data-testid="binding-record" :disabled="busy || !code" @change="publish">
                    <option value="">{{ t('scada.choose') }}</option>
                    <option v-if="recordId && !selectedVisible" :value="recordId">#{{ recordId }}</option>
                    <option v-for="row in rows" :key="String(row[primaryKey])" :value="String(row[primaryKey])">{{
                        rowLabel(row) }}</option>
                </select>
            </label>
            <div class="binding-pagination">
                <button type="button" :disabled="page <= 1 || busy" @click="page--">{{ t('scada.bindingPrevious')
                    }}</button>
                <span>{{ page }} · {{ total }}</span>
                <button type="button" :disabled="page * 20 >= total || busy" @click="page++">{{ t('scada.bindingNext')
                    }}</button>
            </div>
            <label>{{ t('scada.bindingField') }}
                <select v-model="field" data-testid="binding-field" :disabled="busy || !code" @change="publish">
                    <option value="">{{ t('scada.choose') }}</option>
                    <option v-for="item in fields" :key="item.key" :value="item.key">{{ item.label }}</option>
                </select>
            </label>
        </template>
        <p v-if="busy" role="status">{{ t('scada.loading') }}</p>
        <p v-if="error" role="alert">{{ error }}</p>
        <p v-if="mode === 'rows'">{{ t('scada.bindingRowsLimit') }}</p>
    </div>
</template>
