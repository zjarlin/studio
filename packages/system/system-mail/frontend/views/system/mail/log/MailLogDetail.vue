<template>
  <Dialog v-model="dialogVisible" :max-height="500" :scroll="true" title="详情">
    <Descriptions :data="detailData" :schema="allSchemas.detailSchema">
      <!-- 展示 HTML 内容 -->
      <template #templateContent="{ row }">
        <div v-dompurify-html="row.templateContent"></div>
      </template>
    </Descriptions>
  </Dialog>
</template>
<script lang="ts" setup>
import { inject } from 'vue'

import { resolveSystemServices } from '@ui-kit/system-services/services'
import { createAllSchemas } from './log.data'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const { mailAccount, mailLog } = resolveSystemServices(inject)
const { allSchemas } = createAllSchemas(await mailAccount.getSimpleMailAccountList())

defineOptions({ name: 'SystemMailLogDetail' })

const dialogVisible = ref(false) // 弹窗的是否展示
const detailLoading = ref(false) // 表单的加载中
const detailData = ref() // 详情数据

/** 打开弹窗 */
const open = async (id: number) => {
  dialogVisible.value = true
  // 设置数据
  detailLoading.value = true
  try {
    detailData.value = await mailLog.getMailLog(id)
  } finally {
    detailLoading.value = false
  }
}
defineExpose({ open }) // 提供 open 方法，用于打开弹窗
</script>
