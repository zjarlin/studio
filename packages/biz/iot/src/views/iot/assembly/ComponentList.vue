<template>
  <el-table :data="components" border :empty-text="t('iotSetup.noModel')">
    <el-table-column :label="t('iotSetup.component')" min-width="170"
      ><template #default="{ row }"
        ><strong>{{ row.title }}</strong>
        <div class="key">{{ row.key }}.{{ row.instanceKey }}</div></template
      ></el-table-column
    >
    <el-table-column :label="t('iotSetup.model')" min-width="180"
      ><template #default="{ row }">{{ modelTitle(row.modelId) }}</template></el-table-column
    >
    <el-table-column :label="t('iotAssembly.protocol')" min-width="160"
      ><template #default="{ row }">{{ protocolTitle(row) }}</template></el-table-column
    >
    <el-table-column :label="t('iotSetup.mapping')" width="110"
      ><template #default="{ row }">{{
        row.protocol?.properties.length ?? 0
      }}</template></el-table-column
    >
    <el-table-column :label="t('iotAssembly.operation')" width="150"
      ><template #default="{ $index }">
        <el-button link type="primary" @click="emit('edit', $index)">{{
          t('iotSetup.edit')
        }}</el-button>
        <el-button link type="danger" @click="emit('remove', $index)">{{
          t('iotSetup.remove')
        }}</el-button>
      </template></el-table-column
    >
  </el-table>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { ComponentInstance, DriverDescriptor, ModelDocument } from './types'
const props = defineProps<{
  components: ComponentInstance[]
  models: ModelDocument[]
  drivers: DriverDescriptor[]
}>()
const emit = defineEmits<{ edit: [index: number]; remove: [index: number] }>()
const { t } = useI18n()
function modelTitle(id: string) {
  const model = props.models.find((item) => item.id === id)
  return model ? `${model.title} · v${model.version}` : id
}
function protocolTitle(component: ComponentInstance) {
  return (
    props.drivers.find((driver) => driver.driverId === component.protocol?.driverId)?.name ||
    component.protocol?.protocolCode ||
    '—'
  )
}
</script>
<style scoped>
.key {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
