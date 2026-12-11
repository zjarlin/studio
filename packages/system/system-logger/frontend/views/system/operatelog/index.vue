<template>
  <!--
    操作日志整页由 `runtime_resource: system_operate_log` 的登记驱动：
    只读表（登记里 create/update/delete 权限点为空），搜索、列、分页全部来自登记。
    页面只保留导出、操作人下拉、操作类型 formatter 与详情弹窗。
  -->
  <ContentWrap v-meta="{ parentName: '系统管理', name: '操作日志' }">
    <MetaTable code="system_operate_log" :column-patch="columnPatch">
      <template #toolbar="{ rawSearch }">
        <el-button v-if="$hasPermi(['system:operate-log:export'])" type="success" plain :loading="exportLoading"
          @click="handleExport(rawSearch)">
          导出
        </el-button>
      </template>
      <template #menu-before="{ row }">
        <el-button v-if="$hasPermi(['system:operate-log:query'])" link type="primary" @click="openDetail(row)">
          详情
        </el-button>
      </template>
    </MetaTable>
    <OperateLogDetail ref="detailRef" />
  </ContentWrap>
</template>

<script lang="ts" setup>
import ContentWrap from '@zjarlin/ui-compose/content-wrap'
import MetaTable from '@zjarlin/runtime-crud-ui/MetaTable.vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { OperateLogService } from '@zjarlin/system-logger-ui/shared'
import { UserService } from '@zjarlin/system-user-ui/shared'
import download from '@zjarlin/ui-foundation/file/download'
import type { OperateLogVO } from '@zjarlin/system-logger-ui/shared'
import type { UserVO } from '@zjarlin/system-user-ui/shared'
import OperateLogDetail from './OperateLogDetail.vue'

defineOptions({ name: 'SystemOperateLog' })

// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const operateLog = useService(OperateLogService)
const user = useService(UserService)
const message = useMessage()
const { t } = useI18n()

const detailRef = ref()
const users = ref<UserVO[]>([])
const exportLoading = ref(false)

/** `extra` 是 JSON 文本；操作类型说明与访问日志的操作类型字典同口径。 */
const operateTypeDescOf = (extra: unknown) => {
  if (typeof extra !== 'string' || extra === '') return ''
  try {
    return String((JSON.parse(extra) as { operationTypeDesc?: unknown }).operationTypeDesc ?? '')
  } catch {
    return ''
  }
}

const columnPatch = computed(() => {
  const patch: Record<string, Record<string, unknown>> = {
    userId: {
      label: '操作人',
      type: 'select',
      clearable: true,
      search: true,
      dicData: users.value.map((item) => ({ label: item.nickname, value: String(item.id) })),
    },
    type: { label: '操作模块', search: true, searchOperator: 'like' },
    subType: { label: '操作名', search: true, searchOperator: 'like' },
    bizId: { search: true },
    createTime: { label: '操作时间', search: true, searchRange: true },
    userIp: { label: '操作 IP' },
    extra: {
      label: '操作类型',
      tag: 'info',
      formatter: (_row: unknown, _column: unknown, value: unknown) => operateTypeDescOf(value),
      addDisplay: false,
      editDisplay: false,
      viewDisplay: false,
    },
    action: { hide: true },
    requestMethod: { hide: true },
    requestUrl: { hide: true },
    userAgent: { hide: true },
    traceId: { hide: true },
  }
  return patch
})

onMounted(async () => {
  users.value = await user.getSimpleUserList()
})

function openDetail(row: Record<string, unknown>) {
  detailRef.value?.open(row as unknown as OperateLogVO)
}

async function handleExport(search: Record<string, unknown>) {
  try {
    await message.exportConfirm()
    exportLoading.value = true
    const data = await operateLog.exportOperateLog({ ...search })
    download.excel(data, '操作日志.xls')
  } finally {
    exportLoading.value = false
  }
}
</script>
