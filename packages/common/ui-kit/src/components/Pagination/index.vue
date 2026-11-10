<!-- 基于 ruoyi-vue3 的 Pagination 重构，核心是简化无用的属性，并使用 ts 重写 -->
<template>
  <ElPagination
    v-show="total > 0"
    :current-page="page"
    :page-size="limit"
    :background="true"
    :page-sizes="[10, 20, 30, 50, 100]"
    :pager-count="pagerCount"
    :total="total"
    class="float-right mb-15px mt-15px"
    layout="total, sizes, prev, pager, next, jumper"
    @size-change="handleSizeChange"
    @current-change="handleCurrentChange"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { ElPagination } from 'element-plus'

defineOptions({ name: 'Pagination' })

const props = withDefaults(
  defineProps<{
    /** 总条目数 */
    total: number
    /** 当前页数：pageNo */
    page?: number
    /** 每页显示条目个数：pageSize */
    limit?: number
    /** 最大页码按钮数 */
    pagerCount?: number
  }>(),
  {
    page: 1,
    limit: 20,
    pagerCount: () => (typeof document !== 'undefined' && document.body.clientWidth < 992 ? 5 : 7)
  }
)

const emit = defineEmits<{
  'update:page': [value: number]
  'update:limit': [value: number]
  pagination: [value: { page: number; limit: number }]
}>()

const currentPage = computed(() => props.page)
const pageSize = computed(() => props.limit)

const handleSizeChange = (val: number) => {
  emit('update:limit', val)
  // 如果修改后超过最大页面，强制跳转到第 1 页
  const page = currentPage.value * val > props.total ? 1 : currentPage.value
  if (page !== currentPage.value) emit('update:page', page)
  emit('pagination', { page, limit: val })
}

const handleCurrentChange = (val: number) => {
  emit('update:page', val)
  emit('pagination', { page: val, limit: pageSize.value })
}
</script>
