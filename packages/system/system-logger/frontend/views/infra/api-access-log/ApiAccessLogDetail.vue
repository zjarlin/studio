<template>
  <Dialog v-model="dialogVisible" :max-height="500" :scroll="true" title="详情" width="800">
    <el-descriptions :column="1" border>
      <el-descriptions-item label="日志主键" min-width="120">
        {{ detailData.id }}
      </el-descriptions-item>
      <el-descriptions-item label="链路追踪">
        {{ detailData.traceId }}
      </el-descriptions-item>
      <el-descriptions-item label="用户编号">
        {{ detailData.userId }}
      </el-descriptions-item>
      <el-descriptions-item label="用户 IP">
        {{ detailData.userIp }}
      </el-descriptions-item>
      <el-descriptions-item label="用户 UA">
        {{ detailData.userAgent }}
      </el-descriptions-item>
      <el-descriptions-item label="请求信息">
        {{ detailData.requestMethod }} {{ detailData.requestUrl }}
      </el-descriptions-item>
      <el-descriptions-item label="请求参数">
        <div style="white-space: pre-wrap; word-break: break-all; max-height: 200px; overflow: auto">
          {{ formattedJson(detailData.requestParams) }}
        </div>
      </el-descriptions-item>
      <el-descriptions-item label="请求结果">
        <div style="white-space: pre-wrap; word-break: break-all; max-height: 200px; overflow: auto">
          {{ formattedJson(detailData.responseBody) }}
        </div>
      </el-descriptions-item>
      <el-descriptions-item label="请求时间">
        {{ formatDate(detailData.beginTime) }} ~ {{ formatDate(detailData.endTime) }}
      </el-descriptions-item>
      <el-descriptions-item label="请求耗时">{{ detailData.duration }} ms</el-descriptions-item>
      <el-descriptions-item label="操作结果">
        <div v-if="Number(detailData.resultCode) === 0">正常</div>
        <div v-else>
          <div>失败 | 结果码 {{ detailData.resultCode }}</div>
          <div
            v-if="detailData.resultMsg"
            style="margin-top: 4px; white-space: pre-wrap; word-break: break-word; max-height: 120px; overflow: auto"
          >
            {{ detailData.resultMsg }}
          </div>
        </div>
      </el-descriptions-item>
      <el-descriptions-item label="操作模块">
        {{ detailData.operateModule }}
      </el-descriptions-item>
      <el-descriptions-item label="操作名">
        {{ detailData.operateName }}
      </el-descriptions-item>
      <el-descriptions-item label="操作类型">
        <dict-tag :type="DICT_TYPE.INFRA_OPERATE_TYPE" :value="detailData.operateType" />
      </el-descriptions-item>
    </el-descriptions>
  </Dialog>
</template>

<script lang="ts" setup>
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { ApiAccessLogService } from '@zjarlin/system-logger-ui/shared'
import { DICT_TYPE } from '@zjarlin/system-dict-ui/dict'
import { formatDate } from '@zjarlin/ui-foundation/time/format-time'
import type { ApiAccessLogVO } from '@zjarlin/system-logger-ui/shared'

const apiAccessLog = useService(ApiAccessLogService)
defineOptions({ name: 'ApiAccessLogDetail' })

/** 请求参数与请求结果是 JSON 文本，格式化缩进后更易读；非 JSON 原样展示 */
const formattedJson = (text?: string) => {
  if (!text) return ''
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

const dialogVisible = ref(false) // 弹窗的是否展示
const detailLoading = ref(false) // 表单地加载中
const detailData = ref({} as ApiAccessLogVO) // 详情数据

/** 打开弹窗 */
const open = async (data: ApiAccessLogVO) => {
  dialogVisible.value = true
  // 设置数据
  detailLoading.value = true
  try {
    detailData.value = data
  } finally {
    detailLoading.value = false
  }
}

defineExpose({ open }) // 提供 open 方法，用于打开弹窗
</script>
