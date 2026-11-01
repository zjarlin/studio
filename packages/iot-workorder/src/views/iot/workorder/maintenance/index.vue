<template>
  <WorkOrderList :type="WorkOrderTypeEnum.MAINTENANCE" title="保养工单" />
</template>

<script setup lang="ts">
import WorkOrderList from '../components/WorkOrderList.vue'
import { WorkOrderTypeEnum } from '@iot-workorder/api/iot/workorder'

defineOptions({ name: 'IotWorkOrderMaintenance' })
</script>
