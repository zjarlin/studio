<template>
  <div class="maintenance-detail-page">
    <!-- 页面标题 + 操作按钮 -->
    <div class="page-header">
      <h2>保养任务详情</h2>
      <div class="header-actions">
        <el-button type="primary">
          <el-icon>
            <Plus />
          </el-icon>
          新增保养
        </el-button>
        <el-button type="danger" plain>
          <el-icon>
            <Delete />
          </el-icon>
          删除保养
        </el-button>
      </div>
    </div>

    <!-- 保养详情卡片 -->
    <el-card class="detail-card" shadow="never">
      <template #header>
        <div class="card-header">
          <span class="header-title">
            <span class="header-bar"></span>
            保养详情
          </span>
        </div>
      </template>

      <div class="detail-body">
        <el-row :gutter="40">
          <!-- 左侧信息 -->
          <el-col :span="10">
            <div class="info-block">
              <div class="info-item">
                <span class="info-label">工单编号：</span>
                <span class="info-value">DINGSHUO_SB</span>
              </div>
              <div class="info-item">
                <span class="info-label">计划名称：</span>
                <span class="info-value">包装机</span>
              </div>
              <div class="info-item">
                <span class="info-label">设备名称：</span>
                <span class="info-value">日常巡检</span>
              </div>
              <div class="info-item">
                <span class="info-label">设备位置：</span>
                <span class="info-value">一号厂三号线</span>
              </div>
              <div class="info-item">
                <span class="info-label">创建时间：</span>
                <span class="info-value">2026-06-14 08:18:33</span>
              </div>
              <div class="info-item image-item">
                <span class="info-label">保养图片：</span>
                <div class="image-placeholder"></div>
              </div>
            </div>
          </el-col>

          <!-- 中间信息 -->
          <el-col :span="7">
            <div class="info-block">
              <div class="info-item">
                <span class="info-label">保养预计完成时间：</span>
                <span class="info-value">2026-06-09 19:36:24</span>
              </div>
              <div class="info-item">
                <span class="info-label">当前保养人：</span>
                <span class="info-value">冯修岚</span>
              </div>
              <div class="info-item">
                <span class="info-label">当前保养人联系方式：</span>
                <span class="info-value">17786199561</span>
              </div>
            </div>
          </el-col>

          <!-- 右侧信息 -->
          <el-col :span="7">
            <div class="info-block">
              <div class="info-item">
                <span class="info-label">保养实际完成时间：</span>
                <span class="info-value">2026-06-12 15:42:00</span>
              </div>
              <div class="info-item">
                <span class="info-label">保养状态：</span>
                <el-tag type="primary" effect="light" class="status-tag">已完成</el-tag>
              </div>
            </div>
          </el-col>
        </el-row>
      </div>
    </el-card>

    <!-- 历史保养任务 -->
    <el-card class="history-card" shadow="never">
      <template #header>
        <div class="card-header">
          <span class="header-title">
            <span class="header-bar"></span>
            历史保养任务
          </span>
          <div>
            <el-button type="primary">
              <el-icon>
                <Plus />
              </el-icon>
              新增
            </el-button>
            <el-button type="danger" plain>
              <el-icon>
                <Delete />
              </el-icon>
              删除
            </el-button>
          </div>
        </div>
      </template>

      <el-table :data="tableData" style="width: 100%" @selection-change="handleSelectionChange">
        <el-table-column type="selection" width="55" align="center" />
        <el-table-column type="index" label="序号" width="60" align="center" />
        <el-table-column prop="planName" label="计划名称" min-width="100" />
        <el-table-column prop="deviceName" label="设备名称" min-width="100" />
        <el-table-column prop="deviceLocation" label="设备位置" min-width="120" />
        <el-table-column prop="maintenanceStatus" label="保养情况" min-width="160" show-overflow-tooltip />
        <el-table-column prop="maintainer" label="保养人" min-width="90" />
        <el-table-column prop="maintainerPhone" label="保养人联系方式" min-width="130" />
        <el-table-column prop="planFinishTime" label="保养计划完成时间" min-width="160" />
        <el-table-column prop="actualFinishTime" label="保养实际完成时间" min-width="160" />
        <el-table-column label="操作" width="100" fixed="right">
          <template #default="scope">
            <el-button link type="primary" size="small" @click="handleView(scope.row)">
              查看
            </el-button>
            <el-button link type="danger" size="small" @click="handleDelete(scope.row)">
              删除
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <!-- 分页 -->
      <div class="pagination-wrapper">
        <el-pagination v-model:current-page="currentPage" v-model:page-size="pageSize" :page-sizes="[10, 20, 50, 100]"
          :total="total" layout="total, prev, pager, next, jumper" background />
      </div>
    </el-card>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Delete } from '@element-plus/icons-vue'

// 表格数据
const tableData = ref([
  {
    planName: '包装机',
    deviceName: '包装机',
    deviceLocation: '一号车间三号线',
    maintenanceStatus: '1.清洁项：机身无油污、无积尘；2.润滑项：各传动部位润滑良好；3.紧固项：各连接螺栓无松动；4.运行项：运行平稳，无异响。',
    maintainer: '何艳丽',
    maintainerPhone: '15070534314',
    planFinishTime: '2026-06-10 21:07:48',
    actualFinishTime: '2026-06-10 21:07:48'
  }
  // ... 更多数据
])

const currentPage = ref(1)
const pageSize = ref(10)
const total = ref(6532)

const handleSelectionChange = (selection) => {
  console.log('选中项：', selection)
}

const handleView = (row) => {
  console.log('查看：', row)
  // 实际项目中打开详情弹窗或跳转
}

const handleDelete = (row) => {
  ElMessageBox.confirm('确认删除该保养记录？', '提示', {
    confirmButtonText: '确认',
    cancelButtonText: '取消',
    type: 'warning'
  }).then(() => {
    ElMessage.success('删除成功')
    // 调用删除接口
  }).catch(() => { })
}
</script>

<style scoped>
.maintenance-detail-page {
  padding: 20px;
  background-color: #f5f7fa;
  min-height: 100vh;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
}

.page-header h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: #303133;
}

.header-actions {
  display: flex;
  gap: 10px;
}

.detail-card,
.history-card {
  margin-bottom: 16px;
  border-radius: 4px;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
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

/* 详情信息 */
.detail-body {
  padding: 8px 0;
}

.info-block {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.info-item {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  line-height: 1.6;
}

.info-label {
  color: #909399;
  font-size: 13px;
  white-space: nowrap;
  flex-shrink: 0;
}

.info-value {
  color: #303133;
  font-size: 13px;
  word-break: break-all;
}

.status-tag {
  border-radius: 4px;
  padding: 0 12px;
  height: 28px;
  line-height: 28px;
}

.image-item {
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.image-placeholder {
  width: 120px;
  height: 120px;
  background-color: #f2f3f5;
  border-radius: 4px;
  border: 1px dashed #dcdfe6;
}

/* 表格 */
.pagination-wrapper {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
  padding-top: 8px;
}

/* Element Plus 样式覆盖 */
:deep(.el-card__header) {
  padding: 14px 20px;
  border-bottom: 1px solid #ebeef5;
}

:deep(.el-card__body) {
  padding: 20px;
}

:deep(.el-table th.el-table__cell) {
  background-color: #fafafa;
  color: #606266;
  font-weight: 500;
}

:deep(.el-button--link) {
  padding: 0;
}
</style>