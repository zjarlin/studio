<template>
  <SiteResourceTabs
    v-meta:id="'site-home'"
    v-meta="{ page: true, name: '站点首页', path: '/site/home', parent: '/site', group: '站点管理', componentName: 'SiteHomeManagement' }" :resources="homeResources" />
</template>

<script lang="ts" setup>
import SiteResourceTabs from '../../../components/SiteResourceTabs.vue'
import { homeResources } from '../../../resources/siteResources'

defineOptions({ name: 'SiteHomeManagement' })
</script>
