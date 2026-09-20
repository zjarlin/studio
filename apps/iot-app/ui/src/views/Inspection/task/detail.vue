<template>
  <div class="inspection-record-page">
    <!-- 页面标题 -->
    <div class="page-header">
      <h2>巡检记录</h2>
    </div>

    <!-- 巡检详情卡片 -->
    <el-card class="detail-card" shadow="never">
      <template #header>
        <div class="card-header">
          <span class="header-title">
            <span class="header-bar"></span>
            巡检详情
          </span>
        </div>
      </template>

      <el-descriptions :column="3" border>
        <el-descriptions-item label="工单编号">DINGSHUO_SB</el-descriptions-item>
        <el-descriptions-item label="巡检开始时间">2026-06-11 22:18:06</el-descriptions-item>
        <el-descriptions-item label="实际巡检开始时间">2026-06-09 13:51:47</el-descriptions-item>

        <el-descriptions-item label="巡检计划">日常巡检</el-descriptions-item>
        <el-descriptions-item label="巡检结束时间">2026-06-09 19:36:24</el-descriptions-item>
        <el-descriptions-item label="实际巡检结束时间">2026-06-12 15:42:00</el-descriptions-item>

        <el-descriptions-item label="巡检路线">一号厂三号线</el-descriptions-item>
        <el-descriptions-item label="当前巡检人">冯修岚</el-descriptions-item>
        <el-descriptions-item label="巡检状态">
          <el-tag type="primary" effect="light" class="status-tag">已完成</el-tag>
        </el-descriptions-item>

        <el-descriptions-item label="创建时间">2026-06-14 08:18:33</el-descriptions-item>
        <el-descriptions-item label="当前巡检人联系方式" :span="2">17786199561</el-descriptions-item>
      </el-descriptions>
    </el-card>

    <!-- 点位列表 -->
    <el-card class="point-card" shadow="never">
      <template #header>
        <div class="card-header point-header">
          <span class="header-title">
            <span class="header-bar"></span>
            巡检已查点位：6/12
          </span>
        </div>
      </template>

      <div class="point-list">
        <div v-for="(point, index) in pointList" :key="index" class="point-item">
          <!-- 左侧时间线 -->
          <div class="timeline">
            <div class="timeline-dot" :class="point.status"></div>
            <div v-if="index !== pointList.length - 1" class="timeline-line"></div>
          </div>

          <!-- 点位内容 -->
          <div class="point-content">
            <div class="point-title-row">
              <el-tag :type="point.status === 'checked' ? 'success' : 'warning'" size="small" effect="dark"
                class="status-badge">
                {{ point.status === 'checked' ? '已检' : '未检' }}
              </el-tag>
              <span class="point-name">{{ point.name }}</span>
            </div>
            <div class="point-info">
              <p class="info-line">点位编号：{{ point.code }}</p>
              <template v-if="point.status === 'checked'">
                <p class="info-line">巡检时间：{{ point.time }}</p>
                <p class="info-line">巡检结果：{{ point.result }}</p>
              </template>
            </div>
            <!-- 图片占位 -->
            <div v-if="point.status === 'checked'" class="point-image">
              <div class="image-placeholder"></div>
            </div>
          </div>
        </div>
      </div>
    </el-card>
  </div>
</template>

<script setup>
import { ref } from 'vue'

const pointList = ref([
  { name: '一号点位', code: '5444546464', status: 'unchecked' },
  { name: '一号点位', code: '5444546464', status: 'unchecked' },
  { name: '一号点位', code: '5444546464', status: 'unchecked' },
  { name: '一号点位', code: '5444546464', status: 'unchecked' },
  {
    name: '一号点位',
    code: '5444546464',
    status: 'checked',
    time: '2026-05-31 12:28:53',
    result: '已完成巡检'
  },
  {
    name: '一号点位',
    code: '5444546464',
    status: 'checked',
    time: '2026-05-31 12:28:53',
    result: '已完成巡检'
  }
])
</script>

<style scoped>
.inspection-record-page {
  padding: 20px;
  background-color: #f5f7fa;
  min-height: 100vh;
}

.page-header {
  margin-bottom: 20px;
}

.page-header h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: #303133;
}

.detail-card,
.point-card {
  margin-bottom: 16px;
  border-radius: 4px;
}

.card-header {
  display: flex;
  align-items: center;
}

.header-title {
  display: flex;
  align-items: center;
  font-size: 16px;
  font-weight: 600;
  color: #303133;
}

.header-bar {
  display: inline-block;
  width: 4px;
  height: 16px;
  background-color: #409eff;
  border-radius: 2px;
  margin-right: 8px;
}

.status-tag {
  border-radius: 4px;
  padding: 0 12px;
  height: 28px;
  line-height: 28px;
}

/* 点位列表 */
.point-list {
  padding: 8px 0;
}

.point-item {
  display: flex;
  padding-bottom: 16px;
}

.timeline {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 24px;
  margin-right: 12px;
  flex-shrink: 0;
}

.timeline-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  flex-shrink: 0;
}

.timeline-dot.unchecked {
  background-color: #e6a23c;
}

.timeline-dot.checked {
  background-color: #67c23a;
}

.timeline-line {
  width: 2px;
  flex: 1;
  background-color: #e4e7ed;
  margin-top: 4px;
}

.point-content {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 12px;
}

.point-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.status-badge {
  border-radius: 4px;
  font-size: 12px;
  height: 22px;
  padding: 0 8px;
}

.point-name {
  font-size: 14px;
  font-weight: 600;
  color: #303133;
}

.point-info {
  flex: 1;
  min-width: 200px;
}

.info-line {
  margin: 4px 0;
  font-size: 13px;
  color: #909399;
  line-height: 1.6;
}

.point-image {
  width: 80px;
  height: 80px;
  flex-shrink: 0;
}

.image-placeholder {
  width: 100%;
  height: 100%;
  background-color: #f2f3f5;
  border-radius: 4px;
  border: 1px dashed #dcdfe6;
}

/* Element Plus 样式覆盖 */
:deep(.el-card__header) {
  padding: 14px 20px;
  border-bottom: 1px solid #ebeef5;
}

:deep(.el-card__body) {
  padding: 20px;
}

:deep(.el-descriptions__label) {
  background-color: #fafafa;
  font-weight: 500;
  color: #606266;
  width: 140px;
}

:deep(.el-descriptions__content) {
  color: #303133;
}
</style>