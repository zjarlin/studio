<template>
  <section class="protocol-picker" :aria-label="t('iotSetup.protocol')">
    <el-input
      v-model="search"
      clearable
      :placeholder="t('iotSetup.search')"
      :aria-label="t('iotSetup.search')"
    />
    <el-empty v-if="!filtered.length" :description="t('iotSetup.noProtocol')" />
    <div v-else class="protocols">
      <button
        v-for="driver in filtered"
        :key="driver.driverId"
        type="button"
        class="protocol"
        :class="{ selected: modelValue === driver.driverId }"
        :aria-pressed="modelValue === driver.driverId"
        @click="emit('update:modelValue', driver.driverId)"
      >
        <span class="title"
          ><strong>{{ driver.name }}</strong
          ><span class="installed">{{ t('iotSetup.installed') }}</span></span
        >
        <span class="transports">{{ driver.transports?.join(' / ') }}</span>
        <span class="operations"
          ><span v-for="operation in driver.operations" :key="operation">{{
            t(`iotSetup.${operation}`)
          }}</span></span
        >
      </button>
    </div>
    <details v-if="selected">
      <summary>{{ t('iotSetup.details') }}</summary>
      <dl>
        <dt>{{ t('iotSetup.driver') }}</dt>
        <dd>{{ selected.driverId }}</dd>
        <dt>{{ t('iotSetup.example') }}</dt>
        <dd>{{ selected.addressExample || '—' }}</dd>
      </dl>
    </details>
  </section>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { DriverDescriptor } from './types'
const props = defineProps<{
  drivers: DriverDescriptor[]
  modelValue?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const { t } = useI18n()
const search = ref('')
const filtered = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  return props.drivers.filter((driver) =>
    [driver.name, driver.code, ...(driver.transports || [])]
      .join(' ')
      .toLocaleLowerCase()
      .includes(query)
  )
})
const selected = computed(() =>
  props.drivers.find((driver) => driver.driverId === props.modelValue)
)
</script>
<style scoped>
.protocol-picker {
  display: grid;
  gap: 16px;
}
.protocols {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
  gap: 10px;
  max-height: 360px;
  overflow-y: auto;
  padding: 3px;
}
.protocol {
  display: grid;
  gap: 10px;
  text-align: left;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding: 14px;
  color: var(--el-text-color-primary);
  background: var(--el-bg-color);
  cursor: pointer;
  font: inherit;
}
.protocol:hover,
.selected {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.protocol:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}
.title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.installed,
.transports,
details {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.installed {
  white-space: nowrap;
}
.operations {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  color: var(--el-color-primary);
}
summary {
  cursor: pointer;
}
dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 8px 16px;
}
dd {
  margin: 0;
  overflow-wrap: anywhere;
}
</style>
