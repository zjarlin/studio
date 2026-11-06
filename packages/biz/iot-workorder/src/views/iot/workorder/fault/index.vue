<template>
  <WorkOrderList
    v-meta:id="'iot-workorder-fault'"
    v-meta="{ page: true, name: '故障上报', path: '/iot/workorder/fault', parent: '/iot', group: '物联网', componentName: 'IotFaultReport' }" :type="WorkOrderTypeEnum.FAULT_REPORT" title="故障上报" fault />
</template>

<script setup lang="ts">
import WorkOrderList from '../components/WorkOrderList.vue'
import { WorkOrderTypeEnum } from '@iot-workorder/api/iot/workorder'

defineOptions({ name: 'IotFaultReport' })
</script>
