<template>
  <SiteResourceTabs :resources="homeResources" />
</template>

<script lang="ts" setup>
import SiteResourceTabs from '../../../components/SiteResourceTabs.vue'
import { homeResources } from '../../../resources/siteResources'

defineOptions({ name: 'SiteHomeManagement' })
</script>
