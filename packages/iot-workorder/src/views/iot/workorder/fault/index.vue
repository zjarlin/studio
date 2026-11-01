<template>
  <WorkOrderList :type="WorkOrderTypeEnum.FAULT_REPORT" title="故障上报" fault />
</template>

<script setup lang="ts">
import WorkOrderList from '../components/WorkOrderList.vue'
import { WorkOrderTypeEnum } from '@iot-workorder/api/iot/workorder'

defineOptions({ name: 'IotFaultReport' })
</script>
