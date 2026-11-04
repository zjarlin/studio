<template>
  <SiteResourceTabs :resources="leadResources" />
</template>

<script lang="ts" setup>
import SiteResourceTabs from '../../../components/SiteResourceTabs.vue'
import { leadResources } from '../../../resources/siteResources'

defineOptions({ name: 'SiteLeadManagement' })
</script>
