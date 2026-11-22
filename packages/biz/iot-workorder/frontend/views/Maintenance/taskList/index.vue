<template>
  <ContentWrap
    v-meta="{ parentName: '保养管理', name: '保养任务' }"
  >
    <div class="list-header"
      ><h2>保养任务</h2
      ><div>
        <el-button type="primary" @click="formRef?.open()"
          ><Icon icon="ep:plus" class="mr-5px" />新增保养</el-button
        >
        <el-button
          type="danger"
          :disabled="!selected.length || deleting"
          :loading="deleting"
          @click="removeSelected"
          >批量删除</el-button
        >
      </div></div
    >
    <el-form :inline="true" @submit.prevent="search">
      <el-form-item label="名称 / 工单编号"
        ><el-input
          v-model="keyword"
          clearable
          placeholder="设备名称、工单编号或保养人"
          @keyup.enter="search"
      /></el-form-item>
      <el-form-item label="任务状态"
        ><el-select v-model="taskStatus" clearable placeholder="全部状态" style="width: 140px"
          ><el-option
            v-for="option in statusOptions"
            :key="option.value"
            v-bind="option" /></el-select
      ></el-form-item>
      <el-form-item
        ><el-button type="primary" @click="search">查询</el-button
        ><el-button @click="reset">重置</el-button></el-form-item
      >
    </el-form>
    <el-table
      v-loading="loading"
      :data="list"
      row-key="id"
      @selection-change="(rows: MaintenanceTask[]) => (selected = rows.map((row) => row.id))"
    >
      <el-table-column type="selection" width="45" />
      <el-table-column prop="orderNo" label="工单编号" min-width="190" show-overflow-tooltip />
      <el-table-column prop="planName" label="计划名称" min-width="150" show-overflow-tooltip />
      <el-table-column prop="deviceName" label="设备名称" min-width="120" />
      <el-table-column
        prop="deviceLocation"
        label="设备位置"
        min-width="140"
        show-overflow-tooltip
      />
      <el-table-column prop="handlerName" label="保养人" min-width="90" />
      <el-table-column prop="handlerMobile" label="保养人联系方式" min-width="145" />
      <el-table-column label="保养预计完成时间" min-width="180"
        ><template #default="{ row }">{{ dateText(row.plannedTime) }}</template></el-table-column
      >
      <el-table-column label="保养实际完成时间" min-width="180"
        ><template #default="{ row }">{{ dateText(row.completeTime) }}</template></el-table-column
      >
      <el-table-column label="任务状态" min-width="100"
        ><template #default="{ row }"
          ><el-tag :type="statusType(row.workOrderStatus)">{{
            row.statusName || '未知'
          }}</el-tag></template
        ></el-table-column
      >
      <el-table-column label="创建时间" min-width="180"
        ><template #default="{ row }">{{ dateText(row.createTime) }}</template></el-table-column
      >
      <el-table-column label="操作" fixed="right" width="110"
        ><template #default="{ row }"
          ><el-button link type="primary" @click="view(row.id)">查看</el-button
          ><el-button link type="danger" :disabled="deleting" @click="remove(row.id)"
            >删除</el-button
          ></template
        ></el-table-column
      >
    </el-table>
    <div class="pagination"
      ><el-pagination
        :current-page="pageNo"
        :page-size="pageSize"
        :total="total"
        background
        layout="total, prev, pager, next, jumper"
        @current-change="
          (page: number) =>
            router.push({ query: { ...route.query, page: page === 1 ? undefined : String(page) } })
        "
    /></div>
    <TaskForm ref="formRef" @success="view" />
  </ContentWrap>
</template>
<script setup lang="ts">
import { computed, ref, watch, onActivated } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import TaskForm from './addForm.vue'
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { pageTotal } from '@ui-kit/utils/paging'
import {
  MaintenanceTaskService,
  statusOptions,
  statusType,
  taskDetailPath,
  type MaintenanceTask
} from '../../../../shared/index.ts'

const taskService = requireService(MaintenanceTaskService)

const route = useRoute()
const router = useRouter()
const message = useMessage()
const list = ref<MaintenanceTask[]>([])
const selected = ref<string[]>([])
const total = ref(0)
const loading = ref(false)
const deleting = ref(false)
const keyword = ref('')
const taskStatus = ref('')
const formRef = ref<InstanceType<typeof TaskForm>>()
const pageSize = 10
const pageNo = computed(() => {
  const page = Number(route.query.page)
  return Number.isInteger(page) && page > 0 ? page : 1
})
const dateText = (value: string | null) => (value ? value.replace('T', ' ').slice(0, 19) : '—')
let generation = 0
const load = async () => {
  const requestGeneration = ++generation
  loading.value = true
  selected.value = []
  try {
    const result = await taskService.getTaskPage({
      keyword: typeof route.query.keyword === 'string' ? route.query.keyword : undefined,
      taskStatus:
        typeof route.query.status === 'string' &&
        statusOptions.some((item) => item.value === route.query.status)
          ? route.query.status
          : undefined,
      pageNo: pageNo.value,
      pageSize
    })
    if (requestGeneration !== generation) return
    list.value = result.list
    // `total` 直接进 `<el-pagination :total>`，必须是 number：Element Plus 收到字符串
    // 会判成「没传 total」并整块吞掉分页条。业务侧按同一口径换算一次，下面算末页也用同一个值。
    const count = pageTotal(result.total)
    total.value = count
    const lastPage = Math.max(1, Math.ceil(count / pageSize))
    if (pageNo.value > lastPage)
      await router.replace({
        query: { ...route.query, page: lastPage === 1 ? undefined : String(lastPage) }
      })
  } finally {
    if (requestGeneration === generation) loading.value = false
  }
}
const search = async () => {
  const query = {
    ...route.query,
    keyword: keyword.value.trim() || undefined,
    status: taskStatus.value || undefined,
    page: undefined
  }
  if (
    route.query.keyword === query.keyword &&
    route.query.status === query.status &&
    pageNo.value === 1
  ) {
    await load()
    return
  }
  await router.push({ query })
}
const reset = () => {
  keyword.value = ''
  taskStatus.value = ''
  return search()
}
const view = (id: string) => router.push({ path: taskDetailPath, query: { id } })
const confirmDelete = async () => {
  try {
    await message.delConfirm()
    return true
  } catch (reason) {
    if (reason === 'cancel' || reason === 'close') return false
    throw reason
  }
}
const remove = async (id: string) => {
  if (deleting.value || !(await confirmDelete())) return
  deleting.value = true
  try {
    if (await taskService.deleteTask(id)) {
      message.success('删除成功')
      await load()
    } else message.warning('任务未删除，请刷新后重试')
  } finally {
    deleting.value = false
  }
}
const removeSelected = async () => {
  if (!selected.value.length || deleting.value || !(await confirmDelete())) return
  deleting.value = true
  try {
    if (await taskService.deleteTasks(selected.value)) {
      message.success('删除成功')
      await load()
    } else message.warning('任务未删除，请刷新后重试')
  } finally {
    deleting.value = false
  }
}
watch(
  () => [route.query.keyword, route.query.status, route.query.page],
  () => {
    keyword.value = typeof route.query.keyword === 'string' ? route.query.keyword : ''
    taskStatus.value =
      typeof route.query.status === 'string' &&
      statusOptions.some((item) => item.value === route.query.status)
        ? route.query.status
        : ''
    void load()
  },
  { immediate: true }
)
// keep-alive 返回列表时刷新；首次加载由上面的 immediate watch 负责，避免重复请求。
let activatedOnce = false
onActivated(() => {
  if (activatedOnce) {
    void load()
    return
  }
  activatedOnce = true
})
</script>
<style scoped>
.list-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
  gap: 12px;
}
h2 {
  margin: 0;
  font-size: 18px;
}
.pagination {
  display: flex;
  justify-content: flex-end;
  padding-top: 20px;
  overflow-x: auto;
}
@media (max-width: 640px) {
  .list-header {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
