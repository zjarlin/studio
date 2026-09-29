<template>
  <SiteCrudWorkspace :resource="companyNewsResource" />
</template>

<script lang="ts" setup>
import SiteCrudWorkspace from '../../../../components/SiteCrudWorkspace.vue'
import { companyNewsResource } from '../../../../resources/siteResources'

defineOptions({ name: 'SiteCompanyNewsManagement' })
</script>
