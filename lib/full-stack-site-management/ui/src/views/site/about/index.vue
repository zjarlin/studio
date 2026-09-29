<template>
  <SiteResourceTabs :resources="aboutResources" />
</template>

<script lang="ts" setup>
import SiteResourceTabs from '../../../components/SiteResourceTabs.vue'
import { aboutResources } from '../../../resources/siteResources'

defineOptions({ name: 'SiteAboutManagement' })
</script>
