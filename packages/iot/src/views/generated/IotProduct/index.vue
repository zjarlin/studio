<!--
  产品/设备一页化后的薄壳：保留原组件路径，避免改菜单迁移与角色夹具；
  页面实现统一在 views/iot/assets/index.vue（左产品、右设备）。
-->
<template>
  <IotAssets />
</template>

<script setup lang="ts">
import IotAssets from '@iot/views/iot/assets/index.vue'

defineOptions({ name: 'IotProduct' })
</script>
