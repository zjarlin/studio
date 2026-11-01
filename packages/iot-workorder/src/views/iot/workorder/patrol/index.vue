<template>
  <WorkOrderList :type="WorkOrderTypeEnum.PATROL" title="巡检工单" />
</template>

<script setup lang="ts">
import WorkOrderList from '../components/WorkOrderList.vue'
import { WorkOrderTypeEnum } from '@iot-workorder/api/iot/workorder'

defineOptions({ name: 'IotWorkOrderPatrol' })
</script>
