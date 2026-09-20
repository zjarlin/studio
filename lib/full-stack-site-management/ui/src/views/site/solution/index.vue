<template>
  <SiteCrudWorkspace :resource="solutionResource" />
</template>

<script lang="ts" setup>
import SiteCrudWorkspace from '../../../components/SiteCrudWorkspace.vue'
import { solutionResource } from '../../../resources/siteResources'

defineOptions({ name: 'SiteSolutionManagement' })
</script>
