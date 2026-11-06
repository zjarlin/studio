<template>
  <WorkOrderList
    v-meta:id="'iot-workorder-patrol'"
    v-meta="{ page: true, name: '巡检工单', path: '/iot/workorder/patrol', parent: '/iot', group: '物联网', componentName: 'IotWorkOrderPatrol' }" :type="WorkOrderTypeEnum.PATROL" title="巡检工单" />
</template>

<script setup lang="ts">
import WorkOrderList from '../components/WorkOrderList.vue'
import { WorkOrderTypeEnum } from '@iot-workorder/api/iot/workorder'

defineOptions({ name: 'IotWorkOrderPatrol' })
</script>
