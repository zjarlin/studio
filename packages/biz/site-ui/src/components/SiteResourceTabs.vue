<template>
  <div class="site-resource-tabs">
    <el-tabs v-model="activeKey">
      <el-tab-pane
        v-for="resource in resources"
        :key="resource.key"
        :label="resource.label"
        :name="resource.key"
      />
    </el-tabs>

    <SiteCrudWorkspace v-if="activeResource" :key="activeResource.key" :resource="activeResource" />
  </div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import SiteCrudWorkspace from './SiteCrudWorkspace.vue'
import type { SiteResourceSpec } from '../types/site'

const props = defineProps<{
  resources: SiteResourceSpec[]
}>()

const activeKey = ref(props.resources[0]?.key ?? '')

const activeResource = computed(() =>
  props.resources.find((resource) => resource.key === activeKey.value)
)

watch(
  () => props.resources,
  (resources) => {
    if (!resources.some((resource) => resource.key === activeKey.value)) {
      activeKey.value = resources[0]?.key ?? ''
    }
  }
)
</script>

<style scoped>
.site-resource-tabs {
  min-width: 0;
}

.site-resource-tabs :deep(.el-tabs__header) {
  margin: 0 0 16px;
  padding: 0 20px;
  background: var(--el-bg-color);
  border-bottom: 1px solid var(--el-border-color-lighter);
}
</style>
