<template>
  <Dialog v-model="dialogVisible" :max-height="500" :scroll="true" title="详情" width="800">
    <el-descriptions :column="1" border>
      <el-descriptions-item v-if="detailData" label="日志主键" min-width="120">
        {{ detailData.id }}
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData" label="短信渠道">
        {{ channelList.find((channel) => channel.id === detailData.channelId)?.signature }}
        <dict-tag :type="DICT_TYPE.SYSTEM_SMS_CHANNEL_CODE" :value="detailData.channelCode" />
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData" label="短信模板">
        {{ detailData.templateId }} | {{ detailData.templateCode }}
        <dict-tag :type="DICT_TYPE.SYSTEM_SMS_TEMPLATE_TYPE" :value="detailData.templateType" />
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData" label="API 的模板编号">
        {{ detailData.apiTemplateId }}
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData" label="用户信息">
        {{ detailData.mobile }}
        <span v-if="detailData.userType && detailData.userId">
          <dict-tag :type="DICT_TYPE.USER_TYPE" :value="detailData.userType" />
          ({{ detailData.userId }})
        </span>
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData" label="短信内容">
        {{ detailData.templateContent }}
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData" label="短信参数">
        {{ detailData.templateParams }}
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData" label="创建时间">
        {{ formatDate(detailData.createTime) }}
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData" label="发送状态">
        <dict-tag :type="DICT_TYPE.SYSTEM_SMS_SEND_STATUS" :value="detailData.sendStatus" />
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData" label="发送时间">
        {{ formatDate(detailData.sendTime) }}
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData" label="API 发送结果">
        {{ detailData.apiSendCode }} | {{ detailData.apiSendMsg }}
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData" label="API 短信编号">
        {{ detailData.apiSerialNo }}
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData" label="API 请求编号">
        {{ detailData.apiRequestId }}
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData" label="API 接收状态">
        <dict-tag :type="DICT_TYPE.SYSTEM_SMS_RECEIVE_STATUS" :value="detailData.receiveStatus" />
        {{ formatDate(detailData.receiveTime) }}
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData" label="API 接收结果">
        {{ detailData.apiReceiveCode }} | {{ detailData.apiReceiveMsg }}
      </el-descriptions-item>
    </el-descriptions>
  </Dialog>
</template>
<script lang="ts" setup>
import { SmsChannelService } from '@zjarlin/system-sms-ui/shared'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const smsChannel = useService(SmsChannelService)

import { DICT_TYPE } from '@zjarlin/system-dict-ui/dict'
import { formatDate } from '@zjarlin/ui-foundation/time/format-time'
import type { SmsLogVO } from '@zjarlin/system-sms-ui/shared'
import type { SmsChannelVO } from '@zjarlin/system-sms-ui/shared'

defineOptions({ name: 'SystemSmsLogDetail' })

const dialogVisible = ref(false) // 弹窗的是否展示
const detailLoading = ref(false) // 表单的加载中
const detailData = ref<SmsLogVO>({} as SmsLogVO) // 详情数据
const channelList = ref<SmsChannelVO[]>([]) // 短信渠道列表

/** 打开弹窗 */
const open = async (data: SmsLogVO) => {
  dialogVisible.value = true
  // 设置数据
  detailLoading.value = true
  try {
    detailData.value = data
  } finally {
    detailLoading.value = false
  }
  // 加载渠道列表
  channelList.value = await smsChannel.getSimpleSmsChannelList()
}
defineExpose({ open }) // 提供 open 方法，用于打开弹窗
</script>
