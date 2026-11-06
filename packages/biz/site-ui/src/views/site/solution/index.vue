<template>
  <SiteCrudWorkspace
    v-meta:id="'site-solution'"
    v-meta="{ page: true, name: '解决方案', path: '/site/solution', parent: '/site', group: '站点管理', componentName: 'SiteSolutionManagement' }" :resource="solutionResource" />
</template>

<script lang="ts" setup>
import SiteCrudWorkspace from '../../../components/SiteCrudWorkspace.vue'
import { solutionResource } from '../../../resources/siteResources'

defineOptions({ name: 'SiteSolutionManagement' })
</script>
