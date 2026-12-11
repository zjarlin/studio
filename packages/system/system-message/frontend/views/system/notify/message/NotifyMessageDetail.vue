<template>
  <Dialog v-model="dialogVisible" :max-height="500" :scroll="true" title="详情">
    <el-descriptions v-loading="detailLoading" :column="1" border>
      <el-descriptions-item label="编号" min-width="120">
        {{ detailData.id }}
      </el-descriptions-item>
      <el-descriptions-item label="用户编号">
        {{ detailData.user?.id ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="用户名称">
        {{ detailData.user?.nickname || detailData.user?.username || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="来源">
        {{ detailData.sourceName }}
      </el-descriptions-item>
      <el-descriptions-item label="来源编号">
        {{ detailData.sourceId ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="消息类型">
        {{ notifyMessage.getNotifyMessageTypeLabel(detailData.type) }}
      </el-descriptions-item>
      <el-descriptions-item label="标题">
        {{ detailData.title }}
      </el-descriptions-item>
      <el-descriptions-item label="内容">
        {{ detailData.content }}
      </el-descriptions-item>
      <el-descriptions-item label="消息参数">
        {{ formatMessageParams(detailData.params) }}
      </el-descriptions-item>
      <el-descriptions-item label="是否已读">
        <dict-tag :type="DICT_TYPE.INFRA_BOOLEAN_STRING" :value="detailData.readStatus" />
      </el-descriptions-item>
      <el-descriptions-item label="阅读时间">
        {{ formatDate(detailData.readTime) }}
      </el-descriptions-item>
      <el-descriptions-item label="创建时间">
        {{ formatDate(detailData.createTime) }}
      </el-descriptions-item>
    </el-descriptions>
  </Dialog>
</template>
<script lang="ts" setup>


import { NotifyMessageService } from '@zjarlin/system-message-ui/shared'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { DICT_TYPE } from '@zjarlin/system-dict-ui/dict'
import { formatDate } from '@zjarlin/ui-foundation/time/format-time'
import type { NotifyMessageVO } from '@zjarlin/system-message-ui/shared'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const notifyMessage = useService(NotifyMessageService)

defineOptions({ name: 'SystemNotifyMessageDetail' })

const dialogVisible = ref(false) // 弹窗的是否展示
const detailLoading = ref(false) // 表单的加载中
const detailData = ref({} as NotifyMessageVO) // 详情数据

/** 打开弹窗 */
const open = async (data: NotifyMessageVO) => {
  dialogVisible.value = true
  detailLoading.value = true
  try {
    detailData.value = await notifyMessage.getNotifyMessage(data.id)
  } finally {
    detailLoading.value = false
  }
}

const formatMessageParams = (params?: Record<string, string>) => {
  if (!params || Object.keys(params).length === 0) {
    return '-'
  }
  return JSON.stringify(params)
}

defineExpose({ open }) // 提供 open 方法，用于打开弹窗
</script>
