<script setup lang="ts">
import { computed } from 'vue'
const props = withDefaults(defineProps<{ currentPage?: number; pageSize?: number; total?: number; pageSizes?: number[]; layout?: string; background?: boolean; small?: boolean }>(), { currentPage: 1, pageSize: 20, total: 0, layout: 'prev, pager, next', background: false, small: false })
const emit = defineEmits<{ 'update:current-page': [page: number]; 'current-change': [page: number]; 'size-change': [size: number] }>()
const pageCount = computed(() => Math.max(1, Math.ceil(props.total / Math.max(1, props.pageSize))))
const pages = computed(() => {
  const start = Math.max(1, Math.min(props.currentPage - 2, pageCount.value - 4))
  return Array.from({ length: Math.min(5, pageCount.value) }, (_, index) => start + index)
})
function go(page: number) { const next = Math.max(1, Math.min(pageCount.value, page)); emit('update:current-page', next); emit('current-change', next) }
</script>
<template><nav class="bui-pagination el-pagination" aria-label="分页"><button type="button" :disabled="currentPage <= 1" @click="go(currentPage - 1)">‹</button><button v-for="page in pages" :key="page" type="button" :class="{ 'is-active': page === currentPage }" @click="go(page)">{{ page }}</button><button type="button" :disabled="currentPage >= pageCount" @click="go(currentPage + 1)">›</button><span style="color:var(--bui-faint);font-size:11px">{{ total }} 条</span></nav></template>
