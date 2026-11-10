<template>
  <!-- 历史维修任务 -->
  <el-card class="history-card" shadow="never">
    <template #header>
      <div class="card-header">
        <span class="header-title">
          <span class="header-bar"></span>
          历史维修任务
        </span>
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
          <el-button link type="primary" size="small" @click="emit('edit', scope.row)">
            编辑
          </el-button>
          <el-button link type="danger" size="small" @click="emit('delete', scope.row)">
            删除
          </el-button>
        </template>
      </el-table-column>
    </el-table>

    <!-- 分页 -->
    <div class="pagination-wrapper">
      <el-pagination :current-page="currentPage" :page-size="pageSize" :page-sizes="[10, 20, 50, 100]"
        :total="total" layout="total, prev, pager, next, jumper" background
        @current-change="(page: number) => emit('update:currentPage', page)"
        @size-change="(size: number) => emit('update:pageSize', size)" />
    </div>
  </el-card>
</template>

<script setup lang="ts">
defineProps<{
  tableData: Array<Record<string, any>>
  currentPage: number
  pageSize: number
  total: number
}>()

const emit = defineEmits<{
  (e: 'edit', row: Record<string, any>): void
  (e: 'delete', row: Record<string, any>): void
  (e: 'update:currentPage', page: number): void
  (e: 'update:pageSize', size: number): void
}>()
</script>

<style scoped>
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
.pagination-wrapper {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
  padding-top: 8px;
}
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
