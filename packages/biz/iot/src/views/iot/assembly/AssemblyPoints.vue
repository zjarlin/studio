<template>
  <ModbusMappingTable
    v-if="modbusOnly && config"
    ref="mapping"
    v-model="config.properties"
    :properties="properties"
    :connections="config.connections"
    :drivers="context.drivers.value"
  />
  <GenericPoints v-else :context="context" />
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { AssemblyContext } from './useAssembly'
import GenericPoints from './GenericPoints.vue'
import ModbusMappingTable from './ModbusMappingTable.vue'
const props = defineProps<{ context: AssemblyContext }>()
const config = computed(() => props.context.configuration.value)
const properties = computed(() =>
  props.context.affordances.value.filter((p) => p.kind === 'PROPERTY')
)
const modbusOnly = computed(
  () =>
    config.value?.connections.length &&
    config.value.connections.every((c) => c.protocolCode.startsWith('modbus-'))
)
const mapping = ref<{ validate: () => boolean; dirty: boolean }>()
defineExpose({
  validate: () => mapping.value?.validate() ?? true,
  dirty: computed(() => mapping.value?.dirty ?? false)
})
</script>
