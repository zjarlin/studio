<template>
  <Dialog v-model="dialogVisible" :max-height="500" :scroll="true" title="详情" width="800">
    <el-descriptions :column="1" border>
      <el-descriptions-item label="日志主键" min-width="120">
        {{ detailData.id }}
      </el-descriptions-item>
      <el-descriptions-item label="链路追踪" v-if="detailData.traceId">
        {{ detailData.traceId }}
      </el-descriptions-item>
      <el-descriptions-item label="操作人编号">
        {{ detailData.userId }}
      </el-descriptions-item>
      <el-descriptions-item label="操作人名字">
        {{ detailData.userName }}
      </el-descriptions-item>
      <el-descriptions-item label="操作人 IP">
        {{ detailData.userIp }}
      </el-descriptions-item>
      <el-descriptions-item label="操作人 UA">
        {{ detailData.userAgent }}
      </el-descriptions-item>
      <el-descriptions-item label="操作模块">
        {{ detailData.type }}
      </el-descriptions-item>
      <el-descriptions-item label="操作名">
        {{ detailData.subType }}
      </el-descriptions-item>
      <el-descriptions-item label="操作类型">
        {{ operateTypeDescOf(detailData.extra) }}
      </el-descriptions-item>
      <el-descriptions-item label="操作内容">
        <div style="white-space: pre-wrap; word-break: break-all; max-height: 200px; overflow: auto">
          {{ formattedJson(detailData.action) }}
        </div>
      </el-descriptions-item>
      <el-descriptions-item v-if="detailData.extra" label="操作拓展参数">
        <div style="white-space: pre-wrap; word-break: break-all; max-height: 120px; overflow: auto">
          {{ formattedJson(detailData.extra) }}
        </div>
      </el-descriptions-item>
      <el-descriptions-item label="请求 URL">
        {{ detailData.requestMethod }} {{ detailData.requestUrl }}
      </el-descriptions-item>
      <el-descriptions-item label="操作时间">
        {{ formatDate(detailData.createTime) }}
      </el-descriptions-item>
      <el-descriptions-item label="业务编号">
        {{ detailData.bizId }}
      </el-descriptions-item>
    </el-descriptions>
  </Dialog>
</template>
<script lang="ts" setup>
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { OperateLogService } from '@zjarlin/system-logger-ui/shared'
import type { OperateLogVO } from '@zjarlin/system-logger-ui/shared'
import { formatDate } from '@zjarlin/ui-foundation/time/format-time'

const operateLog = useService(OperateLogService)
defineOptions({ name: 'SystemOperateLogDetail' })

/** 从 extra(JSON) 里取操作类型中文说明，与访问日志的操作类型字典标签一致 */
const operateTypeDescOf = (extra?: string) => {
  if (!extra) return ''
  try {
    return JSON.parse(extra).operationTypeDesc ?? ''
  } catch {
    return ''
  }
}

/** 操作内容与拓展参数是 JSON 文本，格式化缩进后更易读；非 JSON 原样展示 */
const formattedJson = (text?: string) => {
  if (!text) return ''
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

const dialogVisible = ref(false) // 弹窗的是否展示
const detailLoading = ref(false) // 表单的加载中
const detailData = ref({} as OperateLogVO) // 详情数据

/** 打开弹窗 */
const open = async (data: OperateLogVO) => {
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
