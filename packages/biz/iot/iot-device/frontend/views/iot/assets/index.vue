<script setup lang="ts">
import DeviceWorkspace from './DeviceWorkspace.vue';

defineOptions({ name: 'IotAssets' })
</script>

<template>
    <DeviceWorkspace v-meta:id="'assets'" v-meta="{ parentName: '物联网', name: '设备中心', path: '/iot/device' }" />
</template>
