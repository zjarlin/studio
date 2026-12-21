<template>
  <div class="operation-log-page">
    <div class="operation-log-toolbar">
      <el-input v-model="filters.username" clearable placeholder="操作账号" @keyup.enter="query" />
      <el-input v-model="filters.action" clearable placeholder="操作内容" @keyup.enter="query" />
      <el-button type="primary" :loading="loading" @click="query">查询</el-button>
      <el-button :disabled="loading" @click="reset">重置</el-button>
    </div>

    <el-tabs v-model="activeSource" class="operation-log-tabs" @tab-change="changeSource">
      <el-tab-pane v-for="source in sources" :key="source.id" :name="source.id" :label="source.title" />
    </el-tabs>

    <el-alert v-if="error" class="operation-log-error" type="error" :title="error" :closable="false" />
    <el-table v-loading="loading" :data="rows" row-key="id" border stripe empty-text="暂无日志">
      <el-table-column prop="createTime" label="操作时间" width="180">
        <template #default="{ row }">{{ formatTime(row.createTime) }}</template>
      </el-table-column>
      <el-table-column prop="action" label="操作内容" min-width="220" show-overflow-tooltip />
      <el-table-column prop="target" label="操作对象" min-width="150" show-overflow-tooltip />
      <el-table-column prop="userId" label="操作人" width="130" show-overflow-tooltip />
      <el-table-column prop="requestMethod" label="方法" width="90" />
      <el-table-column prop="requestUrl" label="请求地址" min-width="200" show-overflow-tooltip />
      <el-table-column prop="userIp" label="操作地址" width="140" show-overflow-tooltip />
      <el-table-column label="结果" width="80">
        <template #default="{ row }">
          <el-tag :type="row.result === 0 ? 'success' : 'danger'" size="small">{{ row.result === 0 ? '成功' : '失败' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="expiresAt" label="过期时间" width="180">
        <template #default="{ row }">{{ formatTime(row.expiresAt) }}</template>
      </el-table-column>
    </el-table>

    <div class="operation-log-pagination">
      <el-pagination
        v-model:current-page="pageNo"
        v-model:page-size="pageSize"
        :total="total"
        :page-sizes="[20, 50, 100]"
        layout="total, sizes, prev, pager, next"
        @current-change="load"
        @size-change="changePageSize"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { loadOperationLogPage, loadOperationLogSources, type OperationLogRow, type OperationLogSource } from './api'

defineOptions({ name: 'SystemOperationLog' })

const sources = ref<OperationLogSource[]>([])
const activeSource = ref('')
const rows = ref<OperationLogRow[]>([])
const total = ref(0)
const pageNo = ref(1)
const pageSize = ref(20)
const loading = ref(false)
const error = ref('')
const filters = reactive({ username: '', action: '' })

function formatTime(value: number) {
  return value > 0 ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-'
}

async function load() {
  if (!activeSource.value) {
    rows.value = []
    total.value = 0
    return
  }
  loading.value = true
  error.value = ''
  try {
    const page = await loadOperationLogPage(activeSource.value, {
      pageNo: pageNo.value, pageSize: pageSize.value, ...filters,
    })
    rows.value = page.list
    total.value = page.total
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    loading.value = false
  }
}

async function changeSource(name: string | number) {
  activeSource.value = String(name)
  pageNo.value = 1
  await load()
}

function query() {
  pageNo.value = 1
  void load()
}

function reset() {
  filters.username = ''
  filters.action = ''
  pageNo.value = 1
  void load()
}

function changePageSize() {
  pageNo.value = 1
  void load()
}

onMounted(async () => {
  try {
    sources.value = await loadOperationLogSources()
    activeSource.value = sources.value[0]?.id ?? ''
    await load()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
    ElMessage.error(error.value)
  }
})
</script>

<style scoped>
.operation-log-page { padding: 20px; background: var(--el-bg-color); border-radius: 12px; }
.operation-log-toolbar { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.operation-log-toolbar :deep(.el-input) { width: 220px; }
.operation-log-tabs { margin-bottom: 12px; }
.operation-log-error { margin-bottom: 12px; }
.operation-log-pagination { display: flex; justify-content: flex-end; margin-top: 16px; }
</style>
