<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
  <Dialog v-model="dialogVisible" title="查看设备遥测数据" width="760">
    <el-descriptions v-loading="loading" :column="2" border>
      <el-descriptions-item label="属性标识">
        {{ detail?.attributeKey ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="属性值">
        {{ detail?.attributeValue ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="说明">
        {{ detail?.description ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="采集时间">
        {{ detail?.uploadTime ? formatDate(new Date(detail.uploadTime)) : '-' }}
      </el-descriptions-item>
    </el-descriptions>
  </Dialog>
</template>

<script setup lang="ts">
import { formatDate } from '@ui-kit/utils/format-time'
import * as IotDeviceDataApi from './IotDeviceDataApi'

type IotDeviceDataDetail = Awaited<ReturnType<typeof IotDeviceDataApi.getIotDeviceData>>
type EntityId = string | number

defineOptions({ name: 'IotDeviceDataDetail' })

const dialogVisible = ref(false)
const loading = ref(false)
const detail = ref<IotDeviceDataDetail>()

const open = async (id: EntityId) => {
  detail.value = undefined
  dialogVisible.value = true
  loading.value = true
  try {
    detail.value = await IotDeviceDataApi.getIotDeviceData(id)
  } finally {
    loading.value = false
  }
}
defineExpose({ open })
</script>
