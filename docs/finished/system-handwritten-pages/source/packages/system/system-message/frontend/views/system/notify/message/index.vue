<template>

  <ContentWrap
    v-meta="{ parentName: '系统管理', name: '站内信消息' }"
  >
    <!-- 搜索工作栏 -->
    <el-form
      class="-mb-15px"
      :model="queryParams"
      ref="queryFormRef"
      :inline="true"
      label-width="68px"
    >
      <el-form-item label="用户编号" prop="userId">
        <el-input
          v-model="queryParams.userId"
          placeholder="请输入用户编号"
          clearable
          @keyup.enter="handleQuery"
          class="!w-240px"
        />
      </el-form-item>
      <el-form-item label="消息标题" prop="title">
        <el-input
          v-model="queryParams.title"
          placeholder="请输入消息标题"
          clearable
          @keyup.enter="handleQuery"
          class="!w-240px"
        />
      </el-form-item>
      <el-form-item label="消息类型" prop="type">
        <el-select
          v-model="queryParams.type"
          placeholder="请选择消息类型"
          clearable
          class="!w-240px"
        >
          <el-option
            v-for="item in NOTIFY_MESSAGE_TYPE_OPTIONS"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="阅读状态" prop="readStatus">
        <el-select
          v-model="queryParams.readStatus"
          placeholder="请选择阅读状态"
          clearable
          class="!w-240px"
        >
          <el-option
            v-for="dict in getBoolDictOptions(DICT_TYPE.INFRA_BOOLEAN_STRING)"
            :key="String(dict.value)"
            :label="dict.label"
            :value="dict.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="创建时间" prop="createTime">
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
      <el-form-item>
        <el-button @click="handleQuery"><Icon icon="ep:search" class="mr-5px" /> 搜索</el-button>
        <el-button @click="resetQuery"><Icon icon="ep:refresh" class="mr-5px" /> 重置</el-button>
      </el-form-item>
    </el-form>
  </ContentWrap>

  <!-- 列表 -->
  <ContentWrap>
    <el-table v-loading="loading" :data="list">
      <el-table-column label="编号" align="center" prop="id" />
      <el-table-column label="用户编号" align="center" min-width="90">
        <template #default="scope">
          {{ scope.row.user?.id ?? '-' }}
        </template>
      </el-table-column>
      <el-table-column label="用户名称" align="center" min-width="120" show-overflow-tooltip>
        <template #default="scope">
          {{ scope.row.user?.nickname || scope.row.user?.username || '-' }}
        </template>
      </el-table-column>
      <el-table-column label="来源" align="center" prop="sourceName" min-width="100" show-overflow-tooltip />
      <el-table-column label="标题" align="center" prop="title" min-width="180" show-overflow-tooltip />
      <el-table-column
        label="内容"
        align="center"
        prop="content"
        min-width="220"
        show-overflow-tooltip
      />
      <el-table-column
        label="消息参数"
        align="center"
        min-width="180"
        show-overflow-tooltip
      >
        <template #default="scope">{{ formatMessageParams(scope.row.params) }}</template>
      </el-table-column>
      <el-table-column label="消息类型" align="center" prop="type" width="120">
        <template #default="scope">
          {{ notifyMessage.getNotifyMessageTypeLabel(scope.row.type) }}
        </template>
      </el-table-column>
      <el-table-column label="是否已读" align="center" prop="readStatus" width="100">
        <template #default="scope">
          <dict-tag :type="DICT_TYPE.INFRA_BOOLEAN_STRING" :value="scope.row.readStatus" />
        </template>
      </el-table-column>
      <el-table-column
        label="阅读时间"
        align="center"
        prop="readTime"
        width="180"
        :formatter="dateFormatter"
      />
      <el-table-column
        label="创建时间"
        align="center"
        prop="createTime"
        width="180"
        :formatter="dateFormatter"
      />
      <el-table-column label="操作" align="center" fixed="right">
        <template #default="scope">
          <el-button
            link
            type="primary"
            @click="openDetail(scope.row)"
            v-if="$hasPermi(['system:notify-message:query'])"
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
  <NotifyMessageDetail ref="detailRef" />
</template>
<script lang="ts" setup>


import { NotifyMessageService } from '@zjarlin/system-message-ui/shared'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { DICT_TYPE, getBoolDictOptions } from '@zjarlin/system-dict-ui/dict'
import { dateFormatter } from '@zjarlin/ui-foundation/time/format-time'
import type { NotifyMessageVO } from '@zjarlin/system-message-ui/shared'
import { NOTIFY_MESSAGE_TYPE_OPTIONS } from '@zjarlin/system-message-ui/shared'
import NotifyMessageDetail from './NotifyMessageDetail.vue'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const notifyMessage = useService(NotifyMessageService)

defineOptions({ name: 'SystemNotifyMessage' })

const loading = ref(true)
const total = ref(0)
const list = ref<NotifyMessageVO[]>([])
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  userId: undefined,
  title: undefined,
  type: undefined,
  readStatus: undefined,
  createTime: []
})
const queryFormRef = ref()

/** 查询列表 */
const getList = async () => {
  loading.value = true
  try {
    const data = await notifyMessage.getNotifyMessagePage(queryParams)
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
const openDetail = (data: NotifyMessageVO) => {
  detailRef.value.open(data)
}

const formatMessageParams = (params?: Record<string, string>) => {
  if (!params || Object.keys(params).length === 0) {
    return '-'
  }
  return JSON.stringify(params)
}

/** 初始化 **/
onMounted(() => {
  getList()
})
</script>
