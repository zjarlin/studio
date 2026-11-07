<script setup lang="ts">
import SecurityScopePanel from '../../../capabilities/security-scope/SecurityScopePanel.vue'
</script>

<template>
  <SecurityScopePanel
    v-meta:id="'scada-security'"
    v-meta="{ page: true, name: '安全设置', path: '/scada/security', parent: '/scada', group: '组态' }" />
</template>
