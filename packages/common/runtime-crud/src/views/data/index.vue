<template>
  <ContentWrap
    v-meta:id="'runtime-data'"
    v-meta="{ page: true, name: '数据管理', path: '/infra/data', parent: '/infra', group: '基础设施', componentName: 'RuntimeData' }"
  >
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <el-form :inline="true">
      <el-form-item :label="t('resource')">
        <el-select :model-value="resource" :placeholder="t('choose')" :loading="loading" style="min-width: 240px" @update:model-value="choose">
          <el-option v-for="entry in resources" :key="entry.code" :label="entry.label" :value="entry.code" />
        </el-select>
      </el-form-item>
    </el-form>
    <RuntimeCrud v-if="resource" :key="resource" :resource="resource" />
    <el-empty v-else-if="!loading" :description="t('empty')" />
  </ContentWrap>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { ContentWrap } from '@ui-kit/components/ContentWrap'
import request from '@ui-kit/http'
import RuntimeCrud from '../../RuntimeCrud.vue'
import { messages } from '../../messages'

defineOptions({ name: 'RuntimeData' })
const { t } = useI18n({ useScope: 'local', messages })
const route = useRoute()
const router = useRouter()
const resources = ref<{ code: string; label: string }[]>([])
const loading = ref(true)
const error = ref('')
let active = true
const resource = computed(() => resources.value.some((entry) => entry.code === route.query.resource) ? String(route.query.resource) : '')
const choose = (code: string) => router.replace({ query: { ...route.query, resource: code } })
onBeforeUnmount(() => { active = false })
onMounted(async () => {
  try {
    const result = await request.get<{ code: string; label: string }[]>({ url: '/runtime-crud/resources', mode: 'api' })
    if (!active) { return }
    resources.value = result
    if (!resource.value && result.length) { await choose(result[0].code) }
  } catch (failure) {
    if (active) { error.value = failure instanceof Error ? failure.message : t('failed') }
  } finally { if (active) { loading.value = false } }
})
</script>
