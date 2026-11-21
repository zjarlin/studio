<template>

  <ContentWrap
    v-meta="{ parentName: '系统管理', name: '操作日志' }"
  >
    <!-- 搜索工作栏 -->
    <el-form
      class="-mb-15px"
      :model="queryParams"
      ref="queryFormRef"
      :inline="true"
      label-width="68px"
    >
      <el-form-item label="操作人" prop="userId">
        <el-select
          v-model="queryParams.userId"
          clearable
          filterable
          placeholder="请输入操作人员"
          class="!w-240px"
        >
          <el-option
            v-for="user in userList"
            :key="user.id"
            :label="user.nickname"
            :value="user.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="操作模块" prop="type">
        <el-input
          v-model="queryParams.type"
          placeholder="请输入操作模块"
          clearable
          @keyup.enter="handleQuery"
          class="!w-240px"
        />
      </el-form-item>
      <el-form-item label="操作名" prop="subType">
        <el-input
          v-model="queryParams.subType"
          placeholder="请输入操作名"
          clearable
          @keyup.enter="handleQuery"
          class="!w-240px"
        />
      </el-form-item>
      <el-form-item label="操作时间" prop="createTime">
        <el-date-picker
          v-model="queryParams.createTime"
          value-format="YYYY-MM-DD HH:mm:ss"
          type="daterange"
          start-placeholder="开始日期"
          end-placeholder="结束日期"
          :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
          class="!w-240px"
        />
      </el-form-item>
      <el-form-item label="业务编号" prop="bizId">
        <el-input
          v-model="queryParams.bizId"
          placeholder="请输入业务编号"
          clearable
          @keyup.enter="handleQuery"
          class="!w-240px"
        />
      </el-form-item>
      <el-form-item>
        <el-button @click="handleQuery"><Icon icon="ep:search" class="mr-5px" /> 搜索</el-button>
        <el-button @click="resetQuery"><Icon icon="ep:refresh" class="mr-5px" /> 重置</el-button>
        <el-button
          type="success"
          plain
          @click="handleExport"
          :loading="exportLoading"
          v-if="$hasPermi(['system:operate-log:export'])"
        >
          <Icon icon="ep:download" class="mr-5px" /> 导出
        </el-button>
      </el-form-item>
    </el-form>
  </ContentWrap>

  <!-- 列表：操作内容是脱敏后的完整请求体(最长 4096 字符)，列表与筛选都不展示，只在详情查看 -->
  <ContentWrap>
    <el-table v-loading="loading" :data="list">
      <el-table-column label="操作人" align="center" prop="userName" width="180">
        <template #default="scope">{{ usernameOf(scope.row.userId) }}</template>
      </el-table-column>
      <el-table-column label="操作模块" align="center" prop="type" width="180" />
      <el-table-column label="操作名" align="center" prop="subType" width="180" />
      <el-table-column label="操作类型" align="center" prop="extra" width="180">
        <template #default="scope">
          <el-tag v-if="operateTypeDescOf(scope.row.extra)" type="info" size="small">
            {{ operateTypeDescOf(scope.row.extra) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        label="操作时间"
        align="center"
        prop="createTime"
        width="180"
        :formatter="dateFormatter"
      />
      <el-table-column label="业务编号" align="center" prop="bizId" width="min-120" />
      <el-table-column label="操作 IP" align="center" prop="userIp" width="min-120" />
      <el-table-column label="操作" align="center" fixed="right" width="min-60">
        <template #default="scope">
          <el-button
            link
            type="primary"
            @click="openDetail(scope.row)"
            v-if="$hasPermi(['system:operate-log:query'])"
          >
            详情
          </el-button>
        </template>
      </el-table-column>
    </el-table>
    <!-- 分页 -->
    <Pagination
      :total="total"
      v-model:page="queryParams.pageNo"
      v-model:limit="queryParams.pageSize"
      @pagination="getList"
    />
  </ContentWrap>

  <!-- 表单弹窗：详情 -->
  <OperateLogDetail ref="detailRef" />
</template>
<script lang="ts" setup>
import { inject } from 'vue'

import { dateFormatter } from '@ui-kit/utils/format-time'
import download from '@ui-kit/utils/download'
import OperateLogDetail from './OperateLogDetail.vue'
import type { OperateLogVO } from '@ui-kit/system-services/system/operatelog'
import type { UserVO } from '@ui-kit/system-services/system/user'
import { resolveSystemServices } from '@ui-kit/system-services/services'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const { operateLog, user } = resolveSystemServices(inject)
const userList = ref<UserVO[]>([]) // 用户列表

defineOptions({ name: 'SystemOperateLog' })

const message = useMessage() // 消息弹窗

const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总页数
const list = ref([]) // 列表的数据
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  userId: undefined,
  type: undefined,
  subType: undefined,
  createTime: [],
  bizId: undefined
})
const queryFormRef = ref() // 搜索的表单
const exportLoading = ref(false) // 导出的加载中

/** 按用户编号解析操作人名称（后端分页返回里没有 userName，用本地用户列表映射） */
const usernameOf = (userId?: number) => {
  if (userId == null) return ''
  return userList.value.find((user) => user.id === userId)?.nickname ?? `用户 ${userId}`
}

/** 从 extra(JSON) 里取操作类型中文说明，与访问日志的操作类型字典标签一致 */
const operateTypeDescOf = (extra?: string) => {
  if (!extra) return ''
  try {
    return JSON.parse(extra).operationTypeDesc ?? ''
  } catch {
    return ''
  }
}

/** 查询列表 */
const getList = async () => {
  loading.value = true
  try {
    const data = await operateLog.getOperateLogPage(queryParams)
    list.value = data.list
    total.value = data.total
  } finally {
    loading.value = false
  }
}

/** 搜索按钮操作 */
const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

/** 重置按钮操作 */
const resetQuery = () => {
  queryFormRef.value.resetFields()
  handleQuery()
}

/** 详情操作 */
const detailRef = ref()
const openDetail = (data: OperateLogVO) => {
  detailRef.value.open({ ...data, userName: usernameOf(data.userId) })
}

/** 导出按钮操作 */
const handleExport = async () => {
  try {
    // 导出的二次确认
    await message.exportConfirm()
    // 发起导出
    exportLoading.value = true
    const data = await operateLog.exportOperateLog(queryParams)
    download.excel(data, '操作日志.xls')
  } catch {
  } finally {
    exportLoading.value = false
  }
}

/** 初始化 **/
onMounted(async () => {
  // 获得用户列表（先加载，保证列表首屏就能显示操作人名称）
  userList.value = await user.getSimpleUserList()
  await getList()
})
</script>
