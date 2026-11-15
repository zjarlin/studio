<template>
  <!--
    详情页必须自己声明 v-meta，否则它根本不进路由表：列表页用的是
    `:to="{ name: 'InspectionTaskDetail', params: { id } }"`，按路由名跳转，
    名字不在目录里就必然落到 404 兜底（组件被打进产物也没用）。

    path 必须带 `:id`：页面读的是 `route.params.id`，而菜单路由的 path 里没有参数段时，
    vue-router 会把 params 直接丢掉（只留 query），详情永远拿不到编号。

    hidden：只做直链入口，不进侧栏 —— 与 Repair/faultList/detail、iot/plugin/detail 一致。
    componentName 不用写：`Inspection/task/detail` 按路径推导就是 `InspectionTaskDetail`。

    disabled / button:false 不能省（2026-11-15 补）：`permission-meta` 只把 `disabled:'true'`
    映射成 `status=0`，`button:'false'` 才关掉两个 el-button 的自动采集。巡检列表页已退役，
    详情页只能靠直链进入；只写 `hidden` 会让超管每次登录的菜单同步把它按默认值写回
    `status=1`，并继续生成「重新加载 / 返回列表」两条按钮权限（见 migration V20261115_100000）。
  -->
  <div
    v-meta="{
      parent: '/inspection',
      parentName: '巡检管理',
      name: '巡检任务详情',
      path: '/inspection/task/detail/:id',
      hidden: true,
      disabled: true,
      button: false
    }"
    class="inspection-detail"
    v-loading="loading"
  >
    <div class="page-toolbar">
      <h2>巡检任务详情</h2>
      <el-button @click="goBack">返回列表</el-button>
    </div>
    <el-result v-if="error" icon="error" title="无法加载巡检任务" :sub-title="error">
      <template #extra><el-button type="primary" @click="loadDetail">重新加载</el-button></template>
    </el-result>
    <template v-else-if="task">
      <el-card shadow="never" class="detail-card">
        <template #header><strong class="section-title">巡检详情</strong></template>
        <div class="summary-grid">
          <div class="summary-column">
            <p><span>工单编号：</span>{{ task.orderNo || '—' }}</p>
            <p><span>巡检计划：</span>{{ task.planName || '—' }}</p>
            <p><span>巡检路线：</span>{{ task.routeName || '—' }}</p>
            <p><span>创建时间：</span>{{ time(task.createTime) }}</p>
          </div>
          <div class="summary-column">
            <p><span>巡检开始时间：</span>{{ time(task.planTime) }}</p>
            <p><span>巡检结束时间：</span>{{ time(task.deadlineTime) }}</p>
            <p><span>当前巡检人：</span>{{ task.handlerName || '—' }}</p>
            <p><span>当前巡检人联系方式：</span>{{ task.handlerMobile || '—' }}</p>
          </div>
          <div class="summary-column">
            <p><span>实际巡检开始时间：</span>暂无记录</p>
            <p><span>实际巡检结束时间：</span>{{ time(task.handleTime) }}</p>
            <p
              ><span>巡检状态：</span
              ><el-tag :type="statusType">{{ task.statusName || '暂无状态' }}</el-tag></p
            >
          </div>
        </div>
      </el-card>
      <el-card shadow="never" class="point-card">
        <template #header
          ><strong>巡检已查点位：未记录 / {{ task.points.length }}</strong></template
        >
        <p class="record-notice">暂无逐点巡检记录，已查数量和点位巡检结果暂不可用。</p>
        <el-empty v-if="!task.points.length" description="该任务尚未关联巡检点位" />
        <ol v-else class="point-list">
          <li v-for="point in task.points" :key="point.id" class="point-item">
            <el-tag type="warning" effect="dark" class="point-status">暂无记录</el-tag>
            <details open class="point-content">
              <summary>{{ point.pointName }}</summary>
              <p>点位编号：{{ point.pointNo || '—' }}</p>
              <p>巡检位置：{{ point.locationName || '—' }}</p>
            </details>
          </li>
        </ol>
      </el-card>
      <el-card v-if="task.handleContent" shadow="never" class="result-card">
        <template #header><strong class="section-title">任务处理结果</strong></template>
        <p class="task-result">{{ task.handleContent }}</p>
      </el-card>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getTaskDetail, type PatrolTaskDetail } from '@iot/api/iot/work-order/patrol-task'
import { formatTime } from '@ui-kit/utils/format-time'

const route = useRoute()
const router = useRouter()
const task = ref<PatrolTaskDetail>()
const loading = ref(false)
const error = ref('')
const statusType = computed(() => {
  const types = {
    '0': 'warning',
    '1': 'primary',
    '2': 'success',
    '3': 'danger',
    '4': 'info'
  } as const
  return types[task.value?.workOrderStatus ?? ''] || 'info'
})
const time = (value: string | null) =>
  value ? formatTime(value, 'yyyy-MM-dd HH:mm:ss') : '暂无记录'
const goBack = () =>
  router.push(router.hasRoute('InspectionTask') ? { name: 'InspectionTask' } : '/inspection/task')
let requestVersion = 0

// 路由变化时清空旧任务，并防止较慢的旧请求覆盖当前详情。
const loadDetail = async () => {
  const version = ++requestVersion
  task.value = undefined
  error.value = ''
  const id = String(route.params.id || '')
  if (!/^[1-9]\d*$/.test(id)) {
    error.value = '巡检任务编号无效'
    loading.value = false
    return
  }
  loading.value = true
  try {
    const result = await getTaskDetail(id)
    if (version !== requestVersion) {
      return
    }
    if (!result) {
      throw new Error('巡检任务不存在或无权访问')
    }
    task.value = result
  } catch (cause) {
    if (version === requestVersion) {
      error.value = cause instanceof Error ? cause.message : '巡检任务不存在、无权访问或网络异常'
    }
  } finally {
    if (version === requestVersion) {
      loading.value = false
    }
  }
}
watch(() => route.params.id, loadDetail, { immediate: true })
</script>

<style scoped>
.inspection-detail {
  padding: 16px;
}
.page-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}
.page-toolbar h2 {
  margin: 0;
  font-size: 18px;
}
.detail-card,
.point-card {
  margin-bottom: 16px;
}
.section-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.section-title::before {
  content: '';
  width: 4px;
  height: 18px;
  background: var(--el-color-primary);
}
.summary-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 24px;
}
.summary-column p {
  margin: 0 0 18px;
  line-height: 24px;
  overflow-wrap: anywhere;
}
.summary-column span {
  color: var(--el-text-color-secondary);
}
.point-card :deep(.el-card__header) {
  background: var(--el-fill-color-light);
}
.record-notice {
  color: var(--el-text-color-secondary);
  margin: 0 0 20px;
  font-size: 13px;
}
.point-list {
  list-style: none;
  padding: 0;
  margin: 0;
}
.point-item {
  display: flex;
  align-items: flex-start;
  gap: 16px;
  padding: 16px 0;
}
.point-status {
  margin-top: 2px;
  flex-shrink: 0;
}
.point-content {
  flex: 1;
  min-width: 0;
}
.point-content summary {
  cursor: pointer;
  font-weight: 600;
  font-size: 15px;
  margin: 0 0 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--el-border-color-light);
}
.point-content p {
  font-size: 13px;
  color: var(--el-text-color-secondary);
  margin: 8px 0;
  overflow-wrap: anywhere;
}
.task-result {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
@media (max-width: 1000px) {
  .summary-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 640px) {
  .inspection-detail {
    padding: 8px;
  }
  .summary-grid {
    grid-template-columns: 1fr;
    gap: 0;
  }
}
</style>
