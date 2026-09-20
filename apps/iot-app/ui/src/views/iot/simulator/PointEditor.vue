<template>
  <el-table :data="points" border class="points" max-height="500">
    <el-table-column :label="t('row')" width="68"><template #default="{ $index }">#{{ $index + 1 }}</template></el-table-column>
    <el-table-column :label="t('key')" min-width="155"><template #default="{ row }"><el-input v-model="row.identifier" :disabled="disabled" /></template></el-table-column>
    <el-table-column :label="t('name')" min-width="200"><template #default="{ row }"><el-input v-model="row.name" :disabled="disabled" /><el-input v-model="row.description" :placeholder="t('description')" :disabled="disabled" /></template></el-table-column>
    <el-table-column :label="t('address')" min-width="240"><template #default="{ row }"><el-input v-model="row.address" :disabled="disabled" :placeholder="protocol?.addressExample" /></template></el-table-column>
    <el-table-column v-if="protocol?.code === 'mqtt'" :label="t('writeAddress')" min-width="240"><template #default="{ row }"><el-input v-model="row.writeAddress" :disabled="disabled || !row.writable" :placeholder="row.writable ? 'device/command#/field' : '—'" /></template></el-table-column>
    <el-table-column :label="t('type')" width="150"><template #default="{ row }"><el-select v-model="row.dataType" :disabled="disabled" @change="changeType(row)"><el-option v-for="type in protocol?.dataTypes" :key="type" :value="type" :label="type" /></el-select></template></el-table-column>
    <el-table-column :label="t('initial')" min-width="170"><template #default="{ row }"><ValueEditor v-model="row.value" :schema="valueSchema(row)" :disabled="disabled" /></template></el-table-column>
    <el-table-column :label="t('writable')" width="115"><template #default="{ row }"><el-switch v-model="row.writable" :disabled="disabled || isInput(row)" /></template></el-table-column>
    <el-table-column width="75"><template #default="{ $index }"><el-button link type="danger" :disabled="disabled" @click="$emit('remove', $index)">{{ t('remove') }}</el-button></template></el-table-column>
  </el-table>
</template>
<script setup lang="ts">
import ValueEditor from '../assembly/ValueEditor.vue'
import type { SimulatorPoint, SimulatorProtocol } from './types'
import { valueSchema } from './values'
import { useSimulatorMessages } from './messages'
defineProps<{ points: SimulatorPoint[]; protocol?: SimulatorProtocol; disabled: boolean }>()
defineEmits<{ remove: [index: number] }>()
const { t } = useSimulatorMessages()
const isInput = (p: SimulatorPoint) => /^(discrete-input|input-register):/.test(p.address)
function changeType(p: SimulatorPoint) {
  if (p.address.startsWith('%') || /^(coil|discrete-input|holding-register|input-register):/.test(p.address)) p.address = p.address.replace(/:[A-Za-z]+(\[\d+\])?$/, `:${p.dataType}`)
  const schema = valueSchema(p)
  p.value = schema?.type === 'boolean' ? false : schema?.type === 'string' ? '' : 0
}
</script>
<style scoped>
.points :deep(.el-input + .el-input) { margin-top: 5px; }
</style>
