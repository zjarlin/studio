<template>
  <div class="maintenance-detail-page" v-loading="loading">
    <div class="page-header">
      <h2>保养任务详情</h2>
      <div class="header-actions">
        <el-button
          type="primary"
          :disabled="!task?.maintenancePlanId"
          @click="formRef?.open(task || undefined)"
          ><Icon icon="ep:circle-plus" class="mr-5px" />新增保养</el-button
        >
        <el-button
          type="danger"
          :disabled="!task || deleting"
          :loading="deleting"
          @click="removeCurrent"
          ><Icon icon="ep:delete" class="mr-5px" />删除保养</el-button
        >
      </div>
    </div>
    <el-result v-if="error" icon="warning" title="无法加载保养任务" :sub-title="error">
      <template #extra
        ><el-button @click="router.push(taskListPath)">返回任务列表</el-button
        ><el-button type="primary" @click="load">重试</el-button></template
      >
    </el-result>
    <template v-else-if="task">
      <TaskDetailCard :task="task" :image-urls="imageUrls" :date-text="dateText" />
      <HistoryCard
        :history="history"
        :history-loading="historyLoading"
        :history-error="historyError"
        :selected="selected"
        :deleting="deleting"
        :total="total"
        :page-no="pageNo"
        :page-size="pageSize"
        :date-text="dateText"
        @reload="loadHistory"
        @view="viewHistory"
        @delete="removeHistory"
        @delete-selected="removeSelected"
        @page-change="changePage"
        @selection-change="selected = $event"
      />
    </template>
    <TaskForm ref="formRef" @success="created" />
  </div>
</template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import TaskForm from './addForm.vue'
import TaskDetailCard from './components/TaskDetailCard.vue'
import HistoryCard from './components/HistoryCard.vue'
import { resolveApiFileUrl } from '@ui-kit/utils/file-path'
import { pageTotal } from '@ui-kit/utils/paging'
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import {
  MaintenanceTaskService,
  statusType,
  taskDetailPath,
  taskListPath,
  type MaintenanceTask
} from '../../../../shared/index.ts'

const taskService = requireService(MaintenanceTaskService)

const route = useRoute()
const router = useRouter()
const message = useMessage()
const loading = ref(false)
const historyLoading = ref(false)
const deleting = ref(false)
const task = ref<MaintenanceTask | null>(null)
const history = ref<MaintenanceTask[]>([])
const imageUrls = computed(() => (task.value?.images || []).map(resolveApiFileUrl).filter(Boolean))
const selected = ref<string[]>([])
const historyError = ref('')
const total = ref(0)
const error = ref('')
const formRef = ref<InstanceType<typeof TaskForm>>()
const id = computed(() =>
  typeof route.query.id === 'string' && /^[1-9]\d*$/.test(route.query.id) ? route.query.id : ''
)
const pageNo = computed(() => {
  const page = Number(route.query.page)
  return Number.isInteger(page) && page > 0 ? page : 1
})
const pageSize = 10
const dateText = (value: string | null) => (value ? value.replace('T', ' ').slice(0, 19) : '—')
let generation = 0
const load = async () => {
  const requestGeneration = ++generation
  ++historyGeneration
  historyError.value = ''
  historyLoading.value = false
  selected.value = []
  task.value = null
  history.value = []
  total.value = 0
  error.value = ''
  loading.value = false
  if (!id.value) {
    error.value = '缺少有效的保养任务 ID，请从任务列表进入'
    return
  }
  loading.value = true
  try {
    const result = await taskService.getTask(id.value)
    if (requestGeneration !== generation) return
    task.value = result
    await loadHistory()
  } catch (reason) {
    if (requestGeneration === generation)
      error.value =
        reason instanceof Error ? reason.message : '任务不存在、已删除或无权访问，请重试'
  } finally {
    if (requestGeneration === generation) loading.value = false
  }
}
let historyGeneration = 0
const loadHistory = async () => {
  const requestGeneration = ++historyGeneration
  const taskId = id.value
  if (!task.value || !taskId) return
  historyLoading.value = true
  historyError.value = ''
  selected.value = []
  try {
    const result = await taskService.getHistory({ id: taskId, pageNo: pageNo.value, pageSize })
    if (requestGeneration !== historyGeneration || taskId !== id.value) return
    history.value = result.list
    const count = pageTotal(result.total)
    total.value = count
    const lastPage = Math.max(1, Math.ceil(count / pageSize))
    if (pageNo.value > lastPage) await changePage(lastPage, true)
  } catch (reason) {
    if (requestGeneration !== historyGeneration || taskId !== id.value) return
    history.value = []
    total.value = 0
    historyError.value = reason instanceof Error ? reason.message : '历史保养任务加载失败，请重试'
  } finally {
    if (requestGeneration === historyGeneration) historyLoading.value = false
  }
}
const changePage = (page: number, replace = false) =>
  router[replace ? 'replace' : 'push']({
    query: { ...route.query, page: page === 1 ? undefined : String(page) }
  })
const viewHistory = (taskId: string) => router.push({ path: taskDetailPath, query: { id: taskId } })
const confirmDelete = async () => {
  try {
    await message.delConfirm('确认删除该保养任务？删除后无法恢复。')
    return true
  } catch (reason) {
    if (reason === 'cancel' || reason === 'close') return false
    throw reason
  }
}
const removeCurrent = async () => {
  if (!task.value || deleting.value || !(await confirmDelete())) return
  deleting.value = true
  try {
    if (!(await taskService.deleteTask(task.value.id))) {
      message.warning('任务未删除，请刷新后重试')
      return
    }
    message.success('删除成功')
    await router.push(taskListPath)
  } finally {
    deleting.value = false
  }
}
const removeHistory = async (taskId: string) => {
  if (deleting.value || !(await confirmDelete())) return
  deleting.value = true
  try {
    if (!(await taskService.deleteTask(taskId))) {
      message.warning('任务未删除，请刷新后重试')
      return
    }
    message.success('删除成功')
    await loadHistory()
  } finally {
    deleting.value = false
  }
}
const removeSelected = async () => {
  if (!selected.value.length || deleting.value || !(await confirmDelete())) return
  deleting.value = true
  try {
    if (!(await taskService.deleteTasks([...selected.value]))) {
      message.warning('任务未删除，请刷新后重试')
      return
    }
    message.success('删除成功')
    await loadHistory()
  } finally {
    deleting.value = false
  }
}
const created = (taskId: string) => viewHistory(taskId)
watch(id, load, { immediate: true })
watch(pageNo, () => {
  if (task.value) void loadHistory()
})
</script>
<style scoped>
.maintenance-detail-page {
  padding: 8px 4px 20px;
  color: var(--el-text-color-primary);
}
.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  margin-bottom: 18px;
}
h2 {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
}
.header-actions {
  display: flex;
  gap: 8px;
}
@media (max-width: 640px) {
  .page-header {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
