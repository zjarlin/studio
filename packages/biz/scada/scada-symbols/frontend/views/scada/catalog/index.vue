<script setup lang="ts">
import SymbolCatalog from '../../../graphics/symbol-catalog/SymbolCatalog.vue'

// 组件库：只读浏览图元与它的最小可用源码。
// 与「共享图库」（`scada/symbols`）分工：那边是图元工坊的入口（新建 / 编辑 / 归档 / 回收站），
// 这里是同一份图元的「说明书」页——选中一个图元就能拿走一份普通 Vue 工程能直接 import 的 SFC。
defineOptions({ name: 'ScadaSymbolCatalog', keepAlive: false })
</script>

<template>
  <SymbolCatalog
    v-meta="{ parentName: '组态', name: '组件库', permission: 'scada:symbol:access' }"
  />
</template>
