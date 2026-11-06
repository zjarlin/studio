<template>
  <SiteCrudWorkspace
    v-meta:id="'site-news-company'"
    v-meta="{ page: true, name: '公司新闻', path: '/site/news/company', parent: '/site', group: '站点管理', componentName: 'SiteCompanyNewsManagement' }" :resource="companyNewsResource" />
</template>

<script lang="ts" setup>
import SiteCrudWorkspace from '../../../../components/SiteCrudWorkspace.vue'
import { companyNewsResource } from '../../../../resources/siteResources'

defineOptions({ name: 'SiteCompanyNewsManagement' })
</script>
