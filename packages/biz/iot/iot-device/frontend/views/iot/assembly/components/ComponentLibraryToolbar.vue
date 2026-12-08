<!-- 成套清单 / 装配的工具栏：只负责搜索组件库条目；新建与编辑在独立「组件库」入口，不在这里重复。 -->
<template>
  <div class="toolbar">
    <div class="heading">
      <span class="label">{{ title }}</span>
    </div>
    <div class="actions">
      <el-input
        :model-value="query"
        clearable
        :placeholder="t('iotSetup.searchComponent')"
        class="search"
        @update:model-value="emit('update:query', $event)"
      />
    </div>
  </div>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n'
defineProps<{ title: string; query: string }>()
const emit = defineEmits<{ 'update:query': [value: string] }>()
const { t } = useI18n()
</script>
<style scoped>
.toolbar,
.actions,
.heading {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.toolbar {
  justify-content: space-between;
}
.heading {
  align-items: baseline;
  gap: 10px;
}
.label {
  font-size: 13px;
  font-weight: 600;
}
.search {
  width: 220px;
}
</style>
