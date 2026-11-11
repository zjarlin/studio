<!-- 接入页的实例导航：本体 + 各组件实例。组件再多只是多一行，不新增页签。 -->
<template>
  <nav class="instance-list" :aria-label="label">
    <button
      v-for="item in slots"
      :key="item.slot"
      type="button"
      class="instance"
      :class="{ active: item.slot === modelValue }"
      :aria-current="item.slot === modelValue ? 'true' : undefined"
      @click="emit('update:modelValue', item.slot)"
    >
      <span class="title">{{ item.title }}</span>
      <span class="key">{{ item.subtitle }}</span>
      <el-tag v-if="!item.connectionId" size="small" type="warning" effect="plain">
        {{ t('iotAssembly.unbound') }}
      </el-tag>
      <el-tag v-else size="small" type="success" effect="plain">{{ item.connectionName }}</el-tag>
    </button>
  </nav>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n'

interface AccessSlotView {
  slot: string
  title: string
  subtitle: string
  connectionId: string | null
  connectionName?: string
}

defineProps<{ slots: AccessSlotView[]; modelValue: string; label: string }>()
const emit = defineEmits<{ 'update:modelValue': [slot: string] }>()
const { t } = useI18n()
</script>
<style scoped>
.instance-list {
  display: grid;
  gap: 4px;
  align-content: start;
}
.instance {
  display: grid;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  text-align: left;
  cursor: pointer;
  font: inherit;
  color: inherit;
}
.instance:hover {
  background: var(--el-fill-color-light);
}
.instance:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}
.instance.active {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.title {
  font-weight: 600;
}
.key {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow-wrap: anywhere;
}
.instance :deep(.el-tag) {
  justify-self: start;
  margin-top: 2px;
}
</style>
