<!-- 协议选择：一个可搜索的下拉，替代整屏协议卡片网格；只有当前选中的协议才展开细节。 -->
<template>
  <section class="protocol-select" :aria-label="t('iotSetup.protocol')">
    <el-select
      :model-value="modelValue"
      filterable
      :placeholder="t('iotSetup.search')"
      class="picker"
      @update:model-value="(value: string) => emit('update:modelValue', value)"
    >
      <el-option v-for="driver in drivers" :key="driver.driverId" :value="driver.driverId" :label="driver.name">
        <span class="option">
          <strong>{{ driver.name }}</strong>
          <span class="meta">{{ (driver.transports || []).join(' / ') }}</span>
          <span class="ops">{{ driver.operations.map((item) => t(`iotSetup.${item}`)).join(' · ') }}</span>
        </span>
      </el-option>
    </el-select>
    <p v-if="selected" class="details">
      {{ t('iotSetup.addressExample') }}：{{ selected.addressExample || '—' }}
    </p>
  </section>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { DriverDescriptor } from '../shared/types'
const props = defineProps<{ drivers: DriverDescriptor[]; modelValue?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const { t } = useI18n()
const selected = computed(() =>
  props.drivers.find((driver) => driver.driverId === props.modelValue)
)
</script>
<style scoped>
.protocol-select {
  display: grid;
  gap: 6px;
}
.picker {
  width: min(100%, 420px);
}
.option {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.meta,
.ops,
.details {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.details {
  margin: 0;
}
</style>
