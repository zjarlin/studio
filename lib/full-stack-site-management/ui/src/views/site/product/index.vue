<template>
  <SiteCrudWorkspace :resource="productResource" />
</template>

<script lang="ts" setup>
import SiteCrudWorkspace from '../../../components/SiteCrudWorkspace.vue'
import { productResource } from '../../../resources/siteResources'

defineOptions({ name: 'SiteProductManagement' })
</script>
