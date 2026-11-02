<!--
  设备分类维护页：与产品分类共用 `iot/category/CategoryManager.vue` 这一份实现。
  这里只声明种类（走 device-category 接口、没有排序字段）。
-->
<template>
  <CategoryManager kind="device" />
</template>

<script setup lang="ts">
import CategoryManager from '@iot/views/iot/category/CategoryManager.vue'

defineOptions({ name: 'IotDeviceCategory' })
</script>
