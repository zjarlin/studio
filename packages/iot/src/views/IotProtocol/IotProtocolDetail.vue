<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
  <Dialog v-model="dialogVisible" title="查看接入协议" width="760">
    <el-descriptions v-loading="loading" :column="2" border>
      <el-descriptions-item label="协议描述或 JSON 配置">
        {{ detail?.config ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="协议名称">
        {{ detail?.name ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="协议解析码，驱动插件通过此码匹配协议">
        {{ detail?.protocolKey ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="接入协议类型">
        <dict-tag type="iot_protocol_type" :value="detail?.protocolType" />
      </el-descriptions-item>
    </el-descriptions>
  </Dialog>
</template>

<script setup lang="ts">
import * as IotProtocolApi from './IotProtocolApi'

type IotProtocolDetail = Awaited<ReturnType<typeof IotProtocolApi.getIotProtocol>>
type EntityId = string | number

defineOptions({ name: 'IotProtocolDetail' })

const dialogVisible = ref(false)
const loading = ref(false)
const detail = ref<IotProtocolDetail>()

const open = async (id: EntityId) => {
  detail.value = undefined
  dialogVisible.value = true
  loading.value = true
  try {
    detail.value = await IotProtocolApi.getIotProtocol(id)
  } finally {
    loading.value = false
  }
}
defineExpose({ open })
</script>
