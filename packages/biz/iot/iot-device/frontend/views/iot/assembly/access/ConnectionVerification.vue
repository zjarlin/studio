<template>
  <section class="verification" :aria-label="t('iotSetup.verify')">
    <UiAlert
      :title="t(dirty ? 'iotSetup.validationChanged' : 'iotSetup.saved')"
      :type="dirty ? 'warning' : 'success'"
      :closable="false"
    />
    <UiAlert v-if="error" :title="error" type="error" :closable="false" />
    <UiButton
      v-if="driver?.operations.includes('READ')"
      :disabled="dirty"
      :loading="busy"
      @click="emit('read')"
      >{{ t('iotSetup.read') }}</UiButton
    >
    <UiAlert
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
    <UiTable v-if="samples.length" :data="samples">
      <UiTableColumn prop="key" :label="t('iotSetup.property')" min-width="200" />
      <UiTableColumn prop="value" :label="t('iotSetup.value')" min-width="120" />
      <UiTableColumn :label="t('iotSetup.quality')" width="130"
        ><template #default="{ row }"
          ><UiTag :type="row.quality === 'OK' ? 'success' : 'danger'">{{
            row.quality
          }}</UiTag></template
        ></UiTableColumn
      >
      <UiTableColumn prop="error" :label="t('iotAssembly.error')" min-width="180" />
    </UiTable>
  </section>
</template>
<script setup lang="ts">
import { UiAlert, UiButton, UiTable, UiTableColumn, UiTag } from '@zjarlin/ui-overlay'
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
