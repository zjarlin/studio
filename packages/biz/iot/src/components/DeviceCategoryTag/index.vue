<template>
  <el-tooltip :content="label" placement="top-start" :show-after="300">
    <span :title="label">{{ label }}</span>
  </el-tooltip>
</template>

<script lang="ts" setup>
import { computed, onMounted } from 'vue'
import { useDeviceCategory } from '@iot/features/device-category/model'

const props = defineProps<{
  row?: Record<string, any>
  categoryId?: number | string | null
  categoryName?: string | null
  categories?: string | null
  fallback?: string | null
}>()

const { ensureDeviceCategoryList, getDeviceCategoryBreadcrumbLabel } = useDeviceCategory()

const label = computed(() => {
  return (
    getDeviceCategoryBreadcrumbLabel({
      categoryId: props.categoryId ?? props.row?.categoryId,
      categoryName: props.categoryName ?? props.row?.categoryName,
      categories: props.categories ?? props.row?.categories,
      deviceFamily: props.fallback ?? props.row?.deviceFamily
    }) || '-'
  )
})

onMounted(() => {
  ensureDeviceCategoryList().catch(() => undefined)
})
</script>
