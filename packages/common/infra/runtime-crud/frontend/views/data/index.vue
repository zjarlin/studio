<template>
    <ContentWrap v-meta:id="'runtime-data'" v-meta="{ parentName: '基础设施', parent: '/infra', name: '数据管理' }">
        <el-alert v-if="error" :title="error" type="error" :closable="false" />
        <el-form v-if="!routeResource" :inline="true">
            <el-form-item :label="t('resource')">
                <el-select :model-value="resource" :placeholder="t('choose')" :loading="loading"
                    style="min-width: 240px" @update:model-value="choose">
                    <el-option v-for="entry in resources" :key="entry.code" :label="entry.label" :value="entry.code" />
                </el-select>
            </el-form-item>
        </el-form>
        <RuntimeCrud v-if="resource" :key="resource" :resource="resource"
            :metadata-editable="resourceEntry?.metadataEditable === true" />
        <el-empty v-else-if="!loading" :description="t('empty')" />
    </ContentWrap>
</template>
<script setup lang="ts">
import ContentWrap from '@ui-kit/components/high-level/content-wrap/ContentWrap.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import type { RuntimeResourceEntry } from '../../../shared/index.ts'
import RuntimeCrud from '../../RuntimeCrud.vue'
import { messages } from '../../messages.ts'
import { useRuntimeCrudService } from '../../service.ts'

defineOptions({ name: 'RuntimeData' })
const { t } = useI18n({ useScope: 'local', messages })
const route = useRoute()
const router = useRouter()
// 资源清单也是数据：页面只拿 token，前缀与传输留在 backend 实现。
const service = useRuntimeCrudService()
const resources = ref<RuntimeResourceEntry[]>([])
const loading = ref(true)
const error = ref('')
let active = true
const routeResource = computed(() => typeof route.meta.runtimeResource === 'string' ? route.meta.runtimeResource : '')
const resource = computed(() => {
    if (routeResource.value) return routeResource.value
    return resources.value.some((entry) => entry.code === route.query.resource) ? String(route.query.resource) : ''
})
const resourceEntry = computed(() => resources.value.find((entry) => entry.code === resource.value))
const choose = (code: string) => router.replace({ query: { ...route.query, resource: code } })
onBeforeUnmount(() => { active = false })
onMounted(async () => {
    try {
        const result = await service.listResources()
        if (!active) { return }
        resources.value = result
        if (!routeResource.value && !resource.value && result.length) { await choose(result[0].code) }
    } catch (failure) {
        if (active) { error.value = failure instanceof Error ? failure.message : t('failed') }
    } finally { if (active) { loading.value = false } }
})
</script>
