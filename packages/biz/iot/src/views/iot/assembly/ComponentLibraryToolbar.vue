<!-- 组件库工具条：标题/说明在左，搜索、刷新、新建在右；页面只做取数与装配编排。 -->
<template>
  <div class="toolbar">
    <div class="heading">
      <span class="label">{{ title }}</span>
      <span class="hint">{{ hint }}</span>
    </div>
    <div class="actions">
      <el-input
        :model-value="query"
        clearable
        :placeholder="t('iotSetup.searchComponent')"
        class="search"
        @update:model-value="emit('update:query', $event)"
      />
      <el-button :icon="Refresh" @click="emit('reload')">
        {{ t('iotSetup.reloadLibrary') }}
      </el-button>
      <el-button type="primary" :icon="Plus" @click="emit('create')">
        {{ t('iotSetup.newComponent') }}
      </el-button>
    </div>
  </div>
</template>
<script setup lang="ts">
import { Plus, Refresh } from '@element-plus/icons-vue'
import { useI18n } from 'vue-i18n'
defineProps<{ title: string; hint: string; query: string }>()
const emit = defineEmits<{
  'update:query': [value: string]
  reload: []
  create: []
}>()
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
.hint {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.search {
  width: 220px;
}
</style>
