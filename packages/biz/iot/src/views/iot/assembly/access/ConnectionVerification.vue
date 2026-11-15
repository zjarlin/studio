<template>
  <section class="verification" :aria-label="t('iotSetup.verify')">
    <el-alert
      :title="t(dirty ? 'iotSetup.validationChanged' : 'iotSetup.saved')"
      :type="dirty ? 'warning' : 'success'"
      :closable="false"
    />
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <el-button
      v-if="driver?.operations.includes('READ')"
      :disabled="dirty"
      :loading="busy"
      @click="emit('read')"
      >{{ t('iotSetup.read') }}</el-button
    >
    <el-alert
      v-else
      :title="
        t(
          driver?.subscriptionBased || driver?.operations.includes('OBSERVE')
            ? 'iotSetup.waiting'
            : 'iotSetup.noRead'
        )
      "
      type="info"
      :closable="false"
    />
    <el-table v-if="samples.length" :data="samples">
      <el-table-column prop="key" :label="t('iotSetup.property')" min-width="200" />
      <el-table-column prop="value" :label="t('iotSetup.value')" min-width="120" />
      <el-table-column :label="t('iotSetup.quality')" width="130"
        ><template #default="{ row }"
          ><el-tag :type="row.quality === 'OK' ? 'success' : 'danger'">{{
            row.quality
          }}</el-tag></template
        ></el-table-column
      >
      <el-table-column prop="error" :label="t('iotAssembly.error')" min-width="180" />
    </el-table>
  </section>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { DriverDescriptor, PropertySample } from '../shared/types'
defineProps<{
  driver?: DriverDescriptor
  dirty: boolean
  busy: boolean
  samples: PropertySample[]
  error: string
}>()
const emit = defineEmits<{ read: [] }>()
const { t } = useI18n()
</script>
<style scoped>
.verification {
  display: grid;
  gap: 16px;
}
.el-button {
  justify-self: start;
}
</style>
