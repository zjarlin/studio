<template>
  <el-card class="detail-card" shadow="never">
    <template #header><span class="section-title">保养详情</span></template>
    <div class="detail-grid">
      <div class="info-block">
        <div class="info-item"><span>工单编号：</span><strong>{{ task.orderNo || '—' }}</strong></div>
        <div class="info-item"><span>计划名称：</span><strong>{{ task.planName || '—' }}</strong></div>
        <div class="info-item"><span>设备名称：</span><strong>{{ task.deviceName || '—' }}</strong></div>
        <div class="info-item"><span>设备位置：</span><strong>{{ task.deviceLocation || '—' }}</strong></div>
        <div class="info-item"><span>创建时间：</span><strong>{{ dateText(task.createTime) }}</strong></div>
        <div class="info-item image-item">
          <span>保养图片：</span>
          <div v-if="imageUrls.length" class="image-list">
            <el-image
              v-for="(image, index) in imageUrls"
              :key="image"
              :src="image"
              :preview-src-list="imageUrls"
              :initial-index="index"
              preview-teleported
              fit="cover"
              ><template #error><span>图片加载失败</span></template></el-image
            >
          </div>
          <div v-else class="image-placeholder">暂无图片</div>
        </div>
      </div>
      <div class="info-block">
        <div class="info-item"><span>保养预计完成时间：</span><strong>{{ dateText(task.plannedTime) }}</strong></div>
        <div class="info-item"><span>当前保养人：</span><strong>{{ task.handlerName || '—' }}</strong></div>
        <div class="info-item"><span>当前保养人联系方式：</span><strong>{{ task.handlerMobile || '—' }}</strong></div>
      </div>
      <div class="info-block">
        <div class="info-item"><span>保养实际完成时间：</span><strong>{{ dateText(task.completeTime) }}</strong></div>
        <div class="info-item">
          <span>保养状态：</span>
          <el-tag :type="statusType(task.workOrderStatus)">{{ task.statusName || '未知' }}</el-tag>
        </div>
      </div>
    </div>
  </el-card>
</template>

<script setup lang="ts">
import { statusType } from '@iot/api/iot/maintenance/task'
import type { MaintenanceTask } from '@iot/api/iot/maintenance/task'

defineProps<{
  task: MaintenanceTask
  imageUrls: string[]
  dateText: (value: string | null) => string
}>()
</script>

<style scoped>
.detail-card {
  margin-bottom: 20px;
}
.section-title {
  display: inline-flex;
  align-items: center;
  font-size: 16px;
  font-weight: 600;
}
.section-title::before {
  content: '';
  width: 4px;
  height: 17px;
  margin-right: 9px;
  border-radius: 2px;
  background: var(--el-color-primary);
}
.detail-grid {
  display: grid;
  grid-template-columns: 1.05fr 1fr 1fr;
  gap: 28px;
  padding: 8px 0;
}
.info-block {
  display: flex;
  flex-direction: column;
  gap: 17px;
}
.info-item {
  display: flex;
  align-items: baseline;
  gap: 4px;
  font-size: 14px;
  line-height: 1.6;
}
.info-item > span {
  color: var(--el-text-color-secondary);
  flex-shrink: 0;
}
.info-item strong {
  font-weight: 400;
  overflow-wrap: anywhere;
}
.image-item {
  align-items: flex-start;
  flex-direction: column;
  gap: 12px;
}
.image-list {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.image-list .el-image,
.image-placeholder {
  width: 100px;
  height: 100px;
  border-radius: 4px;
}
.image-placeholder {
  display: grid;
  place-items: center;
  border: 1px dashed var(--el-border-color);
  background: var(--el-fill-color-light);
  color: var(--el-text-color-placeholder);
  font-size: 12px;
}
:deep(.el-card__header) {
  padding: 16px 20px;
}
@media (max-width: 1100px) {
  .detail-grid {
    grid-template-columns: 1fr 1fr;
  }
}
@media (max-width: 640px) {
  .detail-grid {
    grid-template-columns: 1fr;
    gap: 20px;
  }
}
</style>
