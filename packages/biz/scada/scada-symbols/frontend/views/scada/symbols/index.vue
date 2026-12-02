<script setup lang="ts">
import GlobalSymbolLibrary from '../../../graphics/symbol-library/GlobalSymbolLibrary.vue'

defineOptions({ name: 'ScadaGlobalSymbols', keepAlive: false })
</script>

<template>
  <GlobalSymbolLibrary
    v-meta="{ parentName: '组态', name: '共享图库', permission: 'scada:symbol:access' }"
  />
</template>
