<template>
  <WorkOrderList :type="WorkOrderTypeEnum.REPAIR" title="维修工单" />
</template>

<script setup lang="ts">
import WorkOrderList from '../components/WorkOrderList.vue'
import { WorkOrderTypeEnum } from '@iot-workorder/api/iot/workorder'

defineOptions({ name: 'IotWorkOrderRepair' })
</script>
