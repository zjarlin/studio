<!-- 列表选择通用组件，参考 ProductList 组件使用 -->
<!-- TODO 芋艿：可能会移除 -->
<template>
  <Dialog v-model="dialogVisible" :appendToBody="true" :scroll="true" :title="title" width="60%">
    <UiTable
      ref="multipleTableRef"
      v-loading="loading"
      :data="list"
      :show-overflow-tooltip="true"
      :stripe="true"
      @selection-change="handleSelectionChange"
    >
      <UiTableColumn type="selection" width="55" />
      <slot></slot>
    </UiTable>
    <!-- 分页 -->
    <!-- `pagination` 事件带的是 `{ page, limit }`，不是取数函数：直接把 `getList`
         绑上去会变成「把事件载荷当函数调」，运行期 TypeError。翻页只重跑上一次那份取数。 -->
    <Pagination
      v-model:limit="queryParams.pageSize"
      v-model:page="queryParams.pageNo"
      :total="total"
      @pagination="reload"
    />
    <template #footer>
      <UiButton :disabled="formLoading" type="primary" @click="submitForm">确 定</UiButton>
      <UiButton @click="dialogVisible = false">取 消</UiButton>
    </template>
  </Dialog>
</template>

<script lang="ts" setup>
import { UiTable, UiTableColumn, UiButton, type TableInstance } from '@zjarlin/ui-overlay'
import { nextTick, reactive, ref } from 'vue'
import Dialog from '@zjarlin/ui-overlay/dialog'
import Pagination from '../../pagination/Pagination.vue'
// 组件内不声明契约类型（`vue-type-declaration` 门禁）：形状住在同目录 `types.ts`。
import type { TableSelectLoader } from './types'

defineOptions({ name: 'TableSelectForm' })
withDefaults(
  defineProps<{
    modelValue: any[]
    title: string
  }>(),
  { modelValue: () => [], title: '选择' }
)
const list = ref<unknown[]>([]) // 列表的数据
const total = ref<number | string>(0) // 列表的总条数（后端 `Long` 可能是字符串）
const loading = ref(false) // 列表的加载中
const dialogVisible = ref(false) // 弹窗的是否展示
const formLoading = ref(false)
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10
})
// 确认选择时的触发事件
const emits = defineEmits<{
  (e: 'update:modelValue', v: number[]): void
}>()
// `InstanceType<typeof UiTable>` 不成立：`UiTable` 是泛型组件，类型不是构造签名（TS2344）。
// 用 element-plus 导出的 `TableInstance`。
const multipleTableRef = ref<TableInstance>()
const multipleSelection = ref<any[]>([])
const handleSelectionChange = (val: any[]) => {
  multipleSelection.value = val
}
/** 触发 */
const submitForm = () => {
  formLoading.value = true
  try {
    emits('update:modelValue', multipleSelection.value) // 返回选择的原始数据由使用方处理
  } finally {
    formLoading.value = false
    // 关闭弹窗
    dialogVisible.value = false
  }
}

/** 上一次 `open()` 传入的取数函数：翻页时重跑它，而不是重新 `open()`。 */
let lastLoader: TableSelectLoader | undefined

const getList = async (getListFunc: TableSelectLoader) => {
  loading.value = true
  try {
    const data = await getListFunc(queryParams)
    list.value = data.list ?? []
    total.value = data.total ?? 0
  } finally {
    loading.value = false
  }
}

/** 翻页：沿用上一次的取数函数（`open()` 已经把它记下来了）。 */
const reload = () => {
  if (lastLoader) void getList(lastLoader)
}

/** 打开弹窗 */
const open = async (getListFunc: TableSelectLoader) => {
  lastLoader = getListFunc
  dialogVisible.value = true
  await nextTick()
  if (multipleSelection.value.length > 0) {
    multipleTableRef.value!.clearSelection()
  }
  await getList(getListFunc)
}
defineExpose({ open }) // 提供 open 方法，用于打开弹窗
</script>
