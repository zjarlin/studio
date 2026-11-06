<template>
  <WorkOrderList
    v-meta:id="'iot-workorder-repair'"
    v-meta="{ page: true, name: '维修工单', path: '/iot/workorder/repair', parent: '/iot', group: '物联网', componentName: 'IotWorkOrderRepair' }" :type="WorkOrderTypeEnum.REPAIR" title="维修工单" />
</template>

<script setup lang="ts">
import WorkOrderList from '../components/WorkOrderList.vue'
import { WorkOrderTypeEnum } from '@iot-workorder/api/iot/workorder'

defineOptions({ name: 'IotWorkOrderRepair' })
</script>
