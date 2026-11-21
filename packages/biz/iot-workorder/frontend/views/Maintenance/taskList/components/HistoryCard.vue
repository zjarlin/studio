<template>
  <el-card shadow="never" class="history-card">
    <template #header>
      <div class="history-header">
        <span class="section-title">历史保养任务</span>
        <el-button v-if="selected.length" type="danger" :loading="deleting" @click="emit('delete-selected')">
          删除所选（{{ selected.length }}）
        </el-button>
      </div>
    </template>
    <el-alert v-if="historyError" :title="historyError" type="error" :closable="false" show-icon>
      <el-button link type="primary" @click="emit('reload')">重新加载历史任务</el-button>
    </el-alert>
    <el-table
      v-loading="historyLoading"
      :data="history"
      row-key="id"
      class="history-table"
      empty-text="暂无历史保养任务"
      @selection-change="emit('selection-change', $event.map((row: MaintenanceTask) => row.id))"
    >
      <el-table-column type="selection" width="44" align="center" />
      <el-table-column
        type="index"
        label="序号"
        width="60"
        align="center"
        :index="(index: number) => (pageNo - 1) * pageSize + index + 1"
      />
      <el-table-column prop="planName" label="计划名称" min-width="110" show-overflow-tooltip />
      <el-table-column prop="deviceName" label="设备名称" min-width="110" show-overflow-tooltip />
      <el-table-column prop="deviceLocation" label="设备位置" min-width="135" show-overflow-tooltip />
      <el-table-column prop="maintenanceResult" label="保养情况" min-width="210" show-overflow-tooltip />
      <el-table-column prop="handlerName" label="保养人" min-width="90" />
      <el-table-column prop="handlerMobile" label="保养人联系方式" min-width="140" />
      <el-table-column label="保养计划完成时间" min-width="180"
        ><template #default="{ row }">{{ dateText(row.plannedTime) }}</template></el-table-column
      >
      <el-table-column label="保养实际完成时间" min-width="180"
        ><template #default="{ row }">{{ dateText(row.completeTime) }}</template></el-table-column
      >
      <el-table-column label="操作" width="110" fixed="right"
        ><template #default="{ row }">
          <el-button link type="primary" @click="emit('view', row.id)">查看</el-button>
          <el-button link type="danger" :disabled="deleting" @click="emit('delete', row.id)">删除</el-button>
        </template></el-table-column
      >
    </el-table>
    <div class="pagination-wrapper"
      ><el-pagination
        :current-page="pageNo"
        :page-size="pageSize"
        :total="total"
        layout="total, prev, pager, next, jumper"
        background
        @current-change="(page: number) => emit('page-change', page)"
    /></div>
  </el-card>
</template>

<script setup lang="ts">
import type { MaintenanceTask } from '../../../../../shared/index.ts'

defineProps<{
  history: MaintenanceTask[]
  historyLoading: boolean
  historyError: string
  selected: string[]
  deleting: boolean
  total: number
  pageNo: number
  pageSize: number
  dateText: (value: string | null) => string
}>()

const emit = defineEmits<{
  (e: 'reload'): void
  (e: 'view', id: string): void
  (e: 'delete', id: string): void
  (e: 'delete-selected'): void
  (e: 'page-change', page: number): void
  (e: 'selection-change', ids: string[]): void
}>()
</script>

<style scoped>
.history-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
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
.pagination-wrapper {
  display: flex;
  justify-content: flex-end;
  overflow-x: auto;
  padding-top: 24px;
}
:deep(.el-card__header) {
  padding: 16px 20px;
}
:deep(.el-table th.el-table__cell) {
  background: var(--el-fill-color-light);
  font-weight: 500;
}
:deep(.history-table .el-table__cell) {
  padding: 14px 0;
}
@media (max-width: 640px) {
  .pagination-wrapper {
    justify-content: flex-start;
  }
}
</style>
