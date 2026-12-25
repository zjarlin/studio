<!-- 基于 ruoyi-vue3 的 Pagination 重构，核心是简化无用的属性，并使用 ts 重写 -->
<template>
  <UiPagination
    v-show="totalCount > 0"
    :current-page="page"
    :page-size="limit"
    :background="true"
    :page-sizes="[10, 20, 30, 50, 100]"
    :pager-count="pagerCount"
    :total="totalCount"
    class="float-right mb-15px mt-15px"
    layout="total, sizes, prev, pager, next, jumper"
    @size-change="handleSizeChange"
    @current-change="handleCurrentChange"
  />
</template>

<script setup lang="ts">
import { UiPagination } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import { pageTotal } from '@zjarlin/ui-foundation/value/paging'

defineOptions({ name: 'Pagination' })

const props = withDefaults(
  defineProps<{
    /**
     * 总条目数。
     *
     * 后端 `PageResult.total` 是 Kotlin `Long`，JSON 里是**字符串**（大表计数不能丢精度）；
     * 页面常常直接把 `data.total` 赋给 `ref(0)`，所以这里必须接受两种形态，
     * 由 `pageTotal()` 收敛成 number —— Element Plus 用 `typeof total !== 'number'` 判
     * 「没传这个 prop」，收到字符串会打一条「已废弃用法」警告并把分页条整块渲染成空。
     */
    total: number | string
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
const totalCount = computed(() => pageTotal(props.total))

const handleSizeChange = (val: number) => {
  emit('update:limit', val)
  // 如果修改后超过最大页面，强制跳转到第 1 页
  const page = currentPage.value * val > totalCount.value ? 1 : currentPage.value
  if (page !== currentPage.value) emit('update:page', page)
  emit('pagination', { page, limit: val })
}

const handleCurrentChange = (val: number) => {
  emit('update:page', val)
  emit('pagination', { page: val, limit: pageSize.value })
}
</script>
