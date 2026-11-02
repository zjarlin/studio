<!--
  产品分类维护页：实现只有一份，在 `iot/category/CategoryManager.vue`。

  这个文件保留下来是因为菜单/路由按 `generated/IotProductCategory/index` 解析组件路径，
  删掉会让菜单指向空。它只声明「这是产品分类」，不再自己写树、表单与删除逻辑；
  设备分类页是同一种封装，两者只有 kind 不同。
-->
<template>
  <CategoryManager kind="product" />
</template>

<script setup lang="ts">
import CategoryManager from '@iot/views/iot/category/CategoryManager.vue'

defineOptions({ name: 'IotProductCategory' })
</script>
