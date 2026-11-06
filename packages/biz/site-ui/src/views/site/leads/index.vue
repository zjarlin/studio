<template>
  <SiteResourceTabs
    v-meta:id="'site-leads'"
    v-meta="{ page: true, name: '线索管理', path: '/site/leads', parent: '/site', group: '站点管理', componentName: 'SiteLeadManagement' }" :resources="leadResources" />
</template>

<script lang="ts" setup>
import SiteResourceTabs from '../../../components/SiteResourceTabs.vue'
import { leadResources } from '../../../resources/siteResources'

defineOptions({ name: 'SiteLeadManagement' })
</script>
