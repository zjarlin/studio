<template>
  <SiteCrudWorkspace
    v-meta:id="'site-product'"
    v-meta="{ page: true, name: '产品管理', path: '/site/product', parent: '/site', group: '站点管理', componentName: 'SiteProductManagement' }" :resource="productResource" />
</template>

<script lang="ts" setup>
import SiteCrudWorkspace from '../../../components/SiteCrudWorkspace.vue'
import { productResource } from '../../../resources/siteResources'

defineOptions({ name: 'SiteProductManagement' })
</script>
