<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
  <Dialog v-model="dialogVisible" title="查看连接配置" width="760">
    <el-descriptions v-loading="loading" :column="2" border>
      <el-descriptions-item label="连接配置状态">
        <dict-tag type="common_status" :value="detail?.status" />
      </el-descriptions-item>
      <el-descriptions-item label="所属产品或设备节点">
        {{ detail?.ownerNodeId ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="专有编解码能力（可选）">
        {{ detail?.capabilityKey ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="能力版本（可选）">
        {{ detail?.capabilityVersion ?? '-' }}
      </el-descriptions-item>
    </el-descriptions>
  </Dialog>
</template>

<script setup lang="ts">
import * as IotDriverBindingApi from './IotDriverBindingApi'

type IotDriverBindingDetail = Awaited<ReturnType<typeof IotDriverBindingApi.getIotDriverBinding>>
type EntityId = string | number

defineOptions({ name: 'IotDriverBindingDetail' })

const dialogVisible = ref(false)
const loading = ref(false)
const detail = ref<IotDriverBindingDetail>()

const open = async (id: EntityId) => {
  detail.value = undefined
  dialogVisible.value = true
  loading.value = true
  try {
    detail.value = await IotDriverBindingApi.getIotDriverBinding(id)
  } finally {
    loading.value = false
  }
}
defineExpose({ open })
</script>
