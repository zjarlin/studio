<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
  <Dialog v-model="dialogVisible" title="查看产品分类" width="760">
    <el-descriptions v-loading="loading" :column="2" border>
      <el-descriptions-item label="产品分类名称">
        {{ detail?.name ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="排序值">
        {{ detail?.sort ?? '-' }}
      </el-descriptions-item>
    </el-descriptions>
  </Dialog>
</template>

<script setup lang="ts">
import * as IotProductCategoryApi from './IotProductCategoryApi'

type IotProductCategoryDetail = Awaited<ReturnType<typeof IotProductCategoryApi.getIotProductCategory>>
type EntityId = string | number

defineOptions({ name: 'IotProductCategoryDetail' })

const dialogVisible = ref(false)
const loading = ref(false)
const detail = ref<IotProductCategoryDetail>()

const open = async (id: EntityId) => {
  detail.value = undefined
  dialogVisible.value = true
  loading.value = true
  try {
    detail.value = await IotProductCategoryApi.getIotProductCategory(id)
  } finally {
    loading.value = false
  }
}
defineExpose({ open })
</script>
