<template>
  <SiteCrudWorkspace :resource="industryNewsResource" />
</template>

<script lang="ts" setup>
import SiteCrudWorkspace from '../../../../components/SiteCrudWorkspace.vue'
import { industryNewsResource } from '../../../../resources/siteResources'

defineOptions({ name: 'SiteIndustryNewsManagement' })
</script>
