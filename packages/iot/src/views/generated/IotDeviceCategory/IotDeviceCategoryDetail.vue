<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
  <Dialog v-model="dialogVisible" title="查看设备分类" width="760">
    <el-descriptions v-loading="loading" :column="2" border>
      <el-descriptions-item label="设备分类名称">
        {{ detail?.name ?? '-' }}
      </el-descriptions-item>
    </el-descriptions>
  </Dialog>
</template>

<script setup lang="ts">
import * as IotDeviceCategoryApi from './IotDeviceCategoryApi'

type IotDeviceCategoryDetail = Awaited<ReturnType<typeof IotDeviceCategoryApi.getIotDeviceCategory>>
type EntityId = string | number

defineOptions({ name: 'IotDeviceCategoryDetail' })

const dialogVisible = ref(false)
const loading = ref(false)
const detail = ref<IotDeviceCategoryDetail>()

const open = async (id: EntityId) => {
  detail.value = undefined
  dialogVisible.value = true
  loading.value = true
  try {
    detail.value = await IotDeviceCategoryApi.getIotDeviceCategory(id)
  } finally {
    loading.value = false
  }
}
defineExpose({ open })
</script>
