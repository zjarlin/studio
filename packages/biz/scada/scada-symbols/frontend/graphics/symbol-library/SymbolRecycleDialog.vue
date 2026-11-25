<script setup lang="ts">
import type { ScadaArchivedAsset } from '@scada-host/api/scadaApi';

// 回收站只做列表与恢复；分页状态在 use-symbol-library 里，避免两处页码。
defineProps<{
    modelValue: boolean
    items: ScadaArchivedAsset[]
    total: number
    page: number
    busy?: boolean
    error?: string
    disabled?: boolean
    saving?: boolean
}>()
const emit = defineEmits<{
    'update:modelValue': [value: boolean]
    page: [page: number]
    restore: [asset: ScadaArchivedAsset]
}>()
</script>

<template>
    <ElDialog :model-value="modelValue" title="共享图库回收站" width="min(620px, 94vw)" :close-on-click-modal="!busy"
        @update:model-value="emit('update:modelValue', $event)">
        <ElAlert v-if="error" :title="error" type="error" :closable="false" />
        <ElTable v-loading="busy" :data="items" size="small" max-height="360">
            <ElTableColumn prop="name" label="名称" min-width="150" />
            <ElTableColumn prop="code" label="标识" min-width="160" />
            <ElTableColumn label="操作" width="90">
                <template #default="{ row }">
                    <ElButton link type="primary" :disabled="disabled || saving || busy" @click="emit('restore', row)">
                        恢复</ElButton>
                </template>
            </ElTableColumn>
        </ElTable>
        <ElPagination v-if="total > 20" :current-page="page" :page-size="20" :total="total" layout="prev, pager, next"
            @current-change="emit('page', $event)" />
    </ElDialog>
</template>
