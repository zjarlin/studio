<template>
  <SiteCrudWorkspace
    v-meta:id="'site-news-industry'"
    v-meta="{ page: true, name: '行业新闻', path: '/site/news/industry', parent: '/site', group: '站点管理', componentName: 'SiteIndustryNewsManagement' }" :resource="industryNewsResource" />
</template>

<script lang="ts" setup>
import SiteCrudWorkspace from '../../../../components/SiteCrudWorkspace.vue'
import { industryNewsResource } from '../../../../resources/siteResources'

defineOptions({ name: 'SiteIndustryNewsManagement' })
</script>
