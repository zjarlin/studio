<!--
  产品/设备一页化后的薄壳：产品与设备同页，入口不再是两张互相独立的列表页。
  保留原组件路径，避免改菜单迁移与角色夹具；实现见 views/iot/assets/index.vue。
-->
<template>
  <IotAssets />
</template>

<script setup lang="ts">
import IotAssets from '@iot/views/iot/assets/index.vue'

defineOptions({ name: 'IotDevice' })
</script>
