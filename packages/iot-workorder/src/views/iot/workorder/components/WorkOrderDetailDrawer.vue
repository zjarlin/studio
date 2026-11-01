<template>
  <el-drawer v-model="drawerVisible" :title="drawerTitle" size="820px">
    <div v-if="detail" class="detail-page">
      <div class="summary">
        <div>
          <div class="title">{{ detail.title || detail.typeName }}</div>
          <div class="sub">{{ detail.orderNo }}</div>
        </div>
        <div class="summary-tags">
          <el-tag>{{ detail.typeName || getTypeLabel(detail.type) }}</el-tag>
          <el-tag :type="getStatusTagType(detail.status)">
            {{ detail.statusName || getStatusLabel(detail.status) }}
          </el-tag>
        </div>
      </div>

      <div class="section-grid">
        <div class="section">
          <div class="section-title">基础信息</div>
          <div class="info-grid">
            <div v-for="item in baseItems" :key="item.label" class="info-item">
              <span class="info-label">{{ item.label }}</span>
              <span class="info-value">{{ formatValue(item.value) }}</span>
            </div>
          </div>
        </div>
        <div class="section">
          <div class="section-title">设备项目</div>
          <div class="info-grid">
            <div v-for="item in deviceItems" :key="item.label" class="info-item">
              <span class="info-label">{{ item.label }}</span>
              <span class="info-value">{{ formatValue(item.value) }}</span>
            </div>
          </div>
        </div>
        <div class="section">
          <div class="section-title">上报信息</div>
          <div class="info-grid">
            <div v-for="item in reportItems" :key="item.label" class="info-item">
              <span class="info-label">{{ item.label }}</span>
              <span class="info-value">{{ formatValue(item.value) }}</span>
            </div>
          </div>
        </div>
        <div class="section">
          <div class="section-title">处理结果</div>
          <div class="info-grid">
            <div v-for="item in handleItems" :key="item.label" class="info-item">
              <span class="info-label">{{ item.label }}</span>
              <span class="info-value">{{ formatValue(item.value) }}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-title">工单描述</div>
        <div class="paragraph">{{ detail.description || '-' }}</div>
      </div>

      <div class="section" v-if="detail.handleContent">
        <div class="section-title">处理内容</div>
        <div class="paragraph">{{ detail.handleContent }}</div>
      </div>

      <div class="section-grid">
        <div class="section">
          <div class="section-title">上报附件</div>
          <div v-if="detail.sourceFiles?.length" class="file-list">
            <a
              v-for="file in detail.sourceFiles"
              :key="file.id"
              class="file-link"
              :href="file.url"
              target="_blank"
            >
              {{ file.name || file.url }}
            </a>
          </div>
          <div v-else class="empty-text">暂无附件</div>
        </div>
        <div class="section">
          <div class="section-title">处理附件</div>
          <div v-if="detail.handleFiles?.length" class="file-list">
            <a
              v-for="file in detail.handleFiles"
              :key="file.id"
              class="file-link"
              :href="file.url"
              target="_blank"
            >
              {{ file.name || file.url }}
            </a>
          </div>
          <div v-else class="empty-text">暂无附件</div>
        </div>
      </div>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import {
  WorkOrderApi,
  type WorkOrderVO,
  getStatusLabel,
  getStatusTagType,
  getTypeLabel
} from '@iot-workorder/api/iot/workorder'
import { formatDate } from '@/utils/formatTime'

defineOptions({ name: 'WorkOrderDetailDrawer' })

const drawerVisible = ref(false)
const drawerTitle = ref('')
const detail = ref<WorkOrderVO>()

const open = async (id: number) => {
  drawerVisible.value = true
  drawerTitle.value = '工单详情'
  detail.value = await WorkOrderApi.getWorkOrder(id)
}

const formatValue = (value?: string | number) => {
  if (value === undefined || value === null || value === '') return '-'
  return String(value)
}

const formatTime = (value?: string) => (value ? formatDate(value as unknown as Date) : '-')

const baseItems = computed(() => [
  { label: '工单编号', value: detail.value?.orderNo },
  { label: '工单分类', value: detail.value?.orderCategory },
  { label: '计划时间', value: formatTime(detail.value?.planTime) },
  { label: '截止时间', value: formatTime(detail.value?.deadlineTime) },
  { label: '点位编号', value: detail.value?.patrolPointNo },
  { label: '点位名称', value: detail.value?.patrolPointName }
])

const deviceItems = computed(() => [
  { label: '项目', value: detail.value?.projectName || detail.value?.projectId },
  { label: '设备', value: detail.value?.deviceName || detail.value?.deviceId },
  { label: '设备位置', value: detail.value?.deviceLocation },
  { label: '当前位置', value: detail.value?.locationName },
  { label: '经度', value: detail.value?.longitude },
  { label: '纬度', value: detail.value?.latitude }
])

const reportItems = computed(() => [
  { label: '上报人', value: detail.value?.reporterName },
  { label: '联系方式', value: detail.value?.reporterMobile },
  { label: '上报时间', value: formatTime(detail.value?.reportTime) },
  { label: '创建时间', value: formatTime(detail.value?.createTime) }
])

const handleItems = computed(() => [
  { label: '处理人', value: detail.value?.handlerName },
  { label: '联系方式', value: detail.value?.handlerMobile },
  { label: '处理时间', value: formatTime(detail.value?.handleTime) },
  { label: '状态', value: detail.value?.statusName || getStatusLabel(detail.value?.status) }
])

defineExpose({ open })
</script>

<style scoped>
.detail-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}

.title {
  font-size: 18px;
  font-weight: 600;
}

.sub {
  margin-top: 4px;
  color: var(--el-text-color-secondary);
}

.summary-tags {
  display: flex;
  gap: 8px;
}

.section-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.section {
  padding: 14px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
}

.section-title {
  margin-bottom: 10px;
  font-weight: 600;
}

.info-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 12px;
}

.info-item {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.info-label {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.info-value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.paragraph {
  min-height: 38px;
  white-space: pre-wrap;
  color: var(--el-text-color-regular);
}

.file-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.file-link {
  overflow: hidden;
  color: var(--el-color-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.empty-text {
  color: var(--el-text-color-secondary);
}
</style>
