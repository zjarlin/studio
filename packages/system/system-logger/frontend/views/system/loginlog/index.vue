<template>
  <!--
    登录日志整页由 `runtime_resource: system_login_log` 的登记驱动：
    只读表（登记里 create/update/delete 权限点为空），搜索、列、分页全部来自登记。
    页面只保留登记表达不了的两件事：导出，以及「详情」弹窗。
  -->
  <ContentWrap v-meta="{ parentName: '系统管理', name: '登录日志' }">
    <MetaTable code="system_login_log" metadata-editable :column-patch="columnPatch">
      <template #toolbar="{ rawSearch }">
        <el-button v-if="$hasPermi(['system:login-log:export'])" type="success" plain :loading="exportLoading"
          @click="handleExport(rawSearch)">
          导出
        </el-button>
      </template>
      <template #menu-before="{ row }">
        <el-button v-if="$hasPermi(['system:login-log:query'])" link type="primary" @click="openDetail(row)">
          详情
        </el-button>
      </template>
    </MetaTable>
    <LoginLogDetail ref="detailRef" />
  </ContentWrap>
</template>

<script lang="ts" setup>
import ContentWrap from '@zjarlin/ui-compose/content-wrap'
import MetaTable from '@zjarlin/runtime-crud-ui/MetaTable.vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { LoginLogService } from '@zjarlin/system-logger-ui/shared'
import download from '@zjarlin/ui-foundation/file/download'
import type { LoginLogVO } from '@zjarlin/system-logger-ui/shared'
import LoginLogDetail from './LoginLogDetail.vue'

defineOptions({ name: 'SystemLoginLog' })

// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const loginLog = useService(LoginLogService)
const message = useMessage()
const detailRef = ref()

/**
 * 登记里没有声明的展示/查询口径：
 * - 登录地址、登录时间是旧页面的筛选条件；
 * - 操作类型/登录结果用标签显示（颜色按旧字典口径）；
 * - 请求方法/地址/链路只在详情里看，列表不占宽度。
 */
const columnPatch = {
  userIp: { search: true, searchOperator: 'like' },
  createTime: { search: true, searchRange: true },
  logType: { tag: { typeMap: { 登录: 'success', 登出: 'info' } } },
  result: { tag: { typeMap: { 成功: 'success', 失败: 'danger' } } },
  requestMethod: { hide: true },
  requestUrl: { hide: true },
  traceId: { hide: true },
}

const exportLoading = ref(false)

function openDetail(row: Record<string, unknown>) {
  detailRef.value?.open(row as unknown as LoginLogVO)
}

async function handleExport(search: Record<string, unknown>) {
  try {
    await message.exportConfirm()
    exportLoading.value = true
    const data = await loginLog.exportLoginLog({ ...search })
    download.excel(data, '登录日志.xls')
  } finally {
    exportLoading.value = false
  }
}
</script>
