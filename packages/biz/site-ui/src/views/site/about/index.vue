<template>
  <SiteResourceTabs
    v-meta:id="'site-about'"
    v-meta="{ page: true, name: '关于我们', path: '/site/about', parent: '/site', group: '站点管理', componentName: 'SiteAboutManagement' }" :resources="aboutResources" />
</template>

<script lang="ts" setup>
import SiteResourceTabs from '../../../components/SiteResourceTabs.vue'
import { aboutResources } from '../../../resources/siteResources'

defineOptions({ name: 'SiteAboutManagement' })
</script>
