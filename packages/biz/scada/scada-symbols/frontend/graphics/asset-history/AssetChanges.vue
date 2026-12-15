<script setup lang="ts">
import { ScadaHostApiService, type ScadaAssetChange } from '@scada-host/api/scadaApi';
import { useService } from '@zjarlin/cordis-ext/frontend/vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

type LoadChanges = (params: { assetId: string; pageNo: number; pageSize: number }) => Promise<{ list: ScadaAssetChange[]; total: number | string }>

const props = defineProps<{ assetId: string; currentRevision: string; disabled?: boolean; loadChanges?: LoadChanges }>()
const emit = defineEmits<{ restore: [changeId: string] }>()
const { t } = useI18n({ useScope: 'global' })
const api = useService(ScadaHostApiService)

const rows = ref<ScadaAssetChange[]>([])
const total = ref(0)
const loading = ref(false)
const error = ref('')
let sequence = 0

async function load() {
    const current = ++sequence
    if (!props.assetId) {
        loading.value = false
        rows.value = []
        total.value = 0
        return
    }
    loading.value = true
    error.value = ''
    try {
        const page = await (props.loadChanges ?? ((params) => api.getAssetChanges(params)))({
            assetId: props.assetId,
            pageNo: 1,
            pageSize: 20
        })
        if (current !== sequence) return
        rows.value = page.list ?? []
        total.value = Number(page.total ?? 0)
    } catch (cause) {
        if (current !== sequence) return
        error.value = String((cause as Error).message ?? cause)
        rows.value = []
        total.value = 0
    } finally {
        if (current === sequence) loading.value = false
    }
}

// 修订号变化（保存成功）后重新拉取，保证面板与「资产修订」一致。
watch(() => [props.assetId, props.loadChanges], load, { immediate: true })
onBeforeUnmount(() => { sequence++ })
defineExpose({ reload: load })

const stamp = (value: string) => (value ? value.replace('T', ' ').slice(0, 19) : '—')
const actionLabel = (action: string) => t('scada.changeAction' + action)
const actionType = (action: string) =>
    action === 'CREATE' ? 'success' : action === 'DELETE' ? 'danger' : 'warning'

/**
 * 内容是否真的变过：与更早一条（列表按时间倒序，所以是下一项）比对摘要。
 * 摘要相同说明这次只改了名称；第一次提交（无更早记录）不做判断。
 */
const contentChanged = (index: number) => {
    const current = rows.value[index]
    const previous = rows.value[index + 1]
    if (!current?.digest || !previous?.digest) return null
    return current.digest !== previous.digest
}

/** 内容体积的可读展示：只在有值时给出，单位 KB 起。 */
const size = (bytes?: number | null) =>
    typeof bytes === 'number' && bytes > 0 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : '—'

const summary = computed(() =>
    total.value > rows.value.length
        ? t('scada.changeMore', { shown: rows.value.length, total: total.value })
        : t('scada.changeTotal', { total: total.value })
)
</script>

<template>
    <section class="asset-changes" :aria-label="t('scada.assetChanges')" v-loading="loading">
        <div class="change-head">
            <h3>{{ t('scada.assetChanges') }}</h3>
            <small>{{ summary }}</small>
        </div>
        <p class="change-hint">{{ t('scada.assetChangesHint') }}</p>
        <ElAlert v-if="error" :title="error" type="warning" :closable="false" show-icon />
        <ElTable v-if="rows.length" :data="rows" size="small">
            <ElTableColumn :label="t('scada.changeTime')" min-width="170">
                <template #default="{ row }">{{ stamp(row.changedAt) }}</template>
            </ElTableColumn>
            <ElTableColumn :label="t('scada.changeAction')" width="90">
                <template #default="{ row }">
                    <ElTag :type="actionType(row.action)" size="small">{{ actionLabel(row.action) }}</ElTag>
                </template>
            </ElTableColumn>
            <ElTableColumn :label="t('scada.assetRevision')" width="80" prop="revision" />
            <ElTableColumn :label="t('scada.changeOperator')" min-width="110">
                <template #default="{ row }">{{ row.operatorId ?? t('scada.changeSystem') }}</template>
            </ElTableColumn>
            <ElTableColumn :label="t('scada.changeContent')" min-width="150">
                <template #default="{ row, $index }">
                    <span class="change-digest mono">{{ row.digest ?? '—' }}</span>
                    <ElTag v-if="contentChanged($index) === false" size="small" type="info" class="change-name-only">{{
                        t('scada.changeNameOnly') }}</ElTag>
                    <span v-else-if="contentChanged($index) === true" class="change-size">{{
                        size(row.contentBytes)
                        }}</span>
                </template>
            </ElTableColumn>
            <ElTableColumn :label="t('scada.changeRestore')" width="110">
                <template #default="{ row }">
                    <ElButton link type="primary"
                        :disabled="disabled || !row.restorable || row.revision === currentRevision"
                        :title="row.restorable ? t('scada.changeRestore') : t('scada.changeUnavailable')"
                        @click="emit('restore', row.id)">{{ t('scada.changeRestore') }}</ElButton>
                </template>
            </ElTableColumn>
        </ElTable>
        <p v-else-if="!loading && !error" class="change-empty">{{ t('scada.changeEmpty') }}</p>
    </section>
</template>

<style scoped>
.asset-changes {
    margin-top: 16px;
    padding-top: 12px;
    border-top: 1px solid var(--el-border-color);
}

.change-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
}

.change-head h3 {
    margin: 0;
    font-size: 14px;
}

.change-head small,
.change-hint,
.change-empty {
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.change-hint {
    margin: 4px 0 8px;
}

.change-empty {
    margin: 0;
}

.change-digest {
    font-size: 12px;
    color: var(--el-text-color-secondary);
}

.change-name-only {
    margin-left: 6px;
}

.change-size {
    margin-left: 6px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
}
</style>
