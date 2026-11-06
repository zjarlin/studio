<template>
  <WorkOrderList
    v-meta:id="'iot-workorder-maintenance'"
    v-meta="{ page: true, name: '保养工单', path: '/iot/workorder/maintenance', parent: '/iot', group: '物联网', componentName: 'IotWorkOrderMaintenance' }" :type="WorkOrderTypeEnum.MAINTENANCE" title="保养工单" />
</template>

<script setup lang="ts">
import WorkOrderList from '../components/WorkOrderList.vue'
import { WorkOrderTypeEnum } from '@iot-workorder/api/iot/workorder'

defineOptions({ name: 'IotWorkOrderMaintenance' })
</script>
