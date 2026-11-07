<script setup lang="ts">
import AddressFamilyPanel from '../../../capabilities/address-family/AddressFamilyPanel.vue'
</script>

<template>
  <AddressFamilyPanel
    v-meta:id="'scada-address-family'"
    v-meta="{ page: true, name: '地址族', path: '/scada/address-family', parent: '/scada', group: '组态' }" />
</template>
