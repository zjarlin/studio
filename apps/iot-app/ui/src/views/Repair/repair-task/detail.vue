<template>
  <div class="repair-detail-page">
    <!-- 页面标题 -->
    <div class="page-header">
      <h2>维修详情</h2>
    </div>

    <!-- 维修详情卡片 -->
    <el-card class="detail-card" shadow="never">
      <template #header>
        <div class="card-header">
          <span class="header-title">
            <span class="header-bar"></span>
            维修详情
          </span>
        </div>
      </template>

      <div class="detail-body">
        <el-row :gutter="40">
          <!-- 左侧信息 -->
          <el-col :span="8">
            <div class="info-block">
              <div class="info-item">
                <span class="info-label">工单编号：</span>
                <span class="info-value">DINGSHUO_SB</span>
              </div>
              <div class="info-item">
                <span class="info-label">设备名称：</span>
                <span class="info-value">包装机</span>
              </div>
              <div class="info-item">
                <span class="info-label">设备位置：</span>
                <span class="info-value">一号厂三号线</span>
              </div>
              <div class="info-item">
                <span class="info-label">故障类型：</span>
                <span class="info-value">电气故障</span>
              </div>
              <div class="info-item">
                <span class="info-label">创建时间：</span>
                <span class="info-value">2026-06-14 08:18:33</span>
              </div>
              <div class="info-item image-item">
                <span class="info-label">维修完成图片：</span>
                <div class="image-placeholder"></div>
              </div>
            </div>
          </el-col>

          <!-- 中间信息 -->
          <el-col :span="8">
            <div class="info-block">
              <div class="info-item">
                <span class="info-label">故障描述：</span>
                <span class="info-value desc-text">
                  设备开机后运行约5分钟突然停机，控制面板报错"电机过载"，机身右侧有明显异响，出料口无法正常出料，重新启动后依旧无法正常运行，已停止使用。
                </span>
              </div>
              <div class="info-item">
                <span class="info-label">维修预计完成时间：</span>
                <span class="info-value">2026-06-11 22:18:06</span>
              </div>
              <div class="info-item">
                <span class="info-label">当前维修人：</span>
                <span class="info-value">冯修岚</span>
              </div>
              <div class="info-item">
                <span class="info-label">当前维修人联系方式：</span>
                <span class="info-value">17786199561</span>
              </div>
            </div>
          </el-col>

          <!-- 右侧信息 -->
          <el-col :span="8">
            <div class="info-block">
              <div class="info-item">
                <span class="info-label">维修实际完成时间：</span>
                <span class="info-value">2026-06-09 13:51:47</span>
              </div>
              <div class="info-item">
                <span class="info-label">维修状态：</span>
                <el-tag type="primary" effect="light" class="status-tag">已完成</el-tag>
              </div>
              <div class="info-item">
                <span class="info-label">维修方案：</span>
                <ol class="solution-list">
                  <li>断电检查线路，重新紧固接头</li>
                  <li>更换磨损传动皮带</li>
                  <li>空载测试→负载测试→恢复正常</li>
                </ol>
              </div>
            </div>
          </el-col>
        </el-row>
      </div>
    </el-card>

    <!-- 历史维修任务 -->
    <el-card class="history-card" shadow="never">
      <template #header>
        <div class="card-header">
          <span class="header-title">
            <span class="header-bar"></span>
            历史维修任务
          </span>
          <div>
            <el-button type="primary" @click="openForm('create')">新增</el-button>
          </div>
        </div>
      </template>

      <el-table :data="tableData" style="width: 100%">
        <!-- <el-table-column type="selection" width="55" align="center" /> -->
        <el-table-column type="index" label="序号" width="60" align="center" />
        <el-table-column prop="deviceName" label="设备名称" min-width="100" />
        <el-table-column prop="deviceLocation" label="设备位置" min-width="120" />
        <el-table-column prop="faultType" label="故障类型" min-width="100" />
        <el-table-column prop="faultDesc" label="故障描述" min-width="140" show-overflow-tooltip />
        <el-table-column prop="repairPerson" label="维修人员" min-width="100" />
        <el-table-column prop="repairPhone" label="维修人员联系方式" min-width="140" />
        <el-table-column prop="repairPlan" label="维修方案" min-width="140" show-overflow-tooltip />
        <el-table-column prop="finishTime" label="实际维修完成时间" min-width="160" />
        <el-table-column label="操作" width="100" fixed="right">
          <template #default="scope">
            <el-button link type="primary" size="small" @click="openForm(scope.row)">
              编辑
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

  <Form ref="formRef" />

</template>

<script setup lang="ts">
import Form from './addForm.vue';
import { ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'

// 表格数据
const tableData = ref([
  {
    deviceName: '包装机',
    deviceLocation: '一号车间三号线',
    faultType: '电气故障',
    faultDesc: '设备开机后运行约5分钟突然停机，控制面板报错"电机过载"',
    repairPerson: '孙宇峰',
    repairPhone: '13482683259',
    repairPlan: '1.断电检查线路，重新紧固接头 2.更换磨损传动皮带',
    finishTime: '2026-06-10 03:34:52'
  }
  // ... 更多数据
])

const currentPage = ref(1)
const pageSize = ref(10)
const total = ref(6532)

const handleDelete = (row) => {
  ElMessageBox.confirm('确认删除该维修记录？', '提示', {
    confirmButtonText: '确认',
    cancelButtonText: '取消',
    type: 'warning'
  }).then(() => {
    ElMessage.success('删除成功')
    // 调用删除接口
  }).catch(() => { })
}

/** 添加/修改操作 */
const formRef = ref()
const openForm = (type: string, id?: any) => {
  formRef.value.open(type, id)
}
</script>

<style scoped>
.repair-detail-page {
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

.desc-text {
  color: #606266;
  line-height: 1.8;
}

.status-tag {
  border-radius: 4px;
  padding: 0 12px;
  height: 28px;
  line-height: 28px;
}

.solution-list {
  margin: 0;
  padding-left: 18px;
  color: #303133;
  font-size: 13px;
  line-height: 1.8;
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