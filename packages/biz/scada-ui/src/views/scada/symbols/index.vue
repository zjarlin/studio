<script setup lang="ts">
import GlobalSymbolLibrary from '../../../graphics/symbol-library/GlobalSymbolLibrary.vue'

defineOptions({ name: 'ScadaGlobalSymbols' })
</script>

<template>
  <GlobalSymbolLibrary
    v-meta="{
      parent: '/scada',
      parentName: '组态',
      name: '共享图库',
      path: '/scada/symbols',
      permission: 'scada:symbol:access',
      keepAlive: false
    }"
  />
</template>
