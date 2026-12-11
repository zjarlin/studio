<template>
  <ContentWrap v-meta="{ parentName: '系统管理', name: '公告管理' }">
    <!-- 搜索工作栏 -->
    <el-form
      class="-mb-15px"
      :model="queryParams"
      ref="queryFormRef"
      :inline="true"
      label-width="68px"
    >
      <el-form-item label="公告标题" prop="title">
        <el-input
          v-model="queryParams.title"
          placeholder="请输入公告标题"
          clearable
          @keyup.enter="handleQuery"
          class="!w-240px"
        />
      </el-form-item>
      <el-form-item label="发布状态" prop="publishStatus">
        <el-select
          v-model="queryParams.publishStatus"
          placeholder="请选择发布状态"
          clearable
          class="!w-240px"
        >
          <el-option
            v-for="item in NOTICE_PUBLISH_STATUS_OPTIONS"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="发布部门" prop="publisherDept">
        <el-input
          v-model="queryParams.publisherDept"
          placeholder="请输入发布部门"
          clearable
          @keyup.enter="handleQuery"
          class="!w-180px"
        />
      </el-form-item>
      <el-form-item label="级别" prop="level">
        <el-select v-model="queryParams.level" placeholder="请选择级别" clearable class="!w-160px">
          <el-option
            v-for="item in NOTICE_LEVEL_OPTIONS"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="发布时间" prop="publishedTime">
        <el-date-picker
          v-model="queryParams.publishedTime"
          value-format="YYYY-MM-DD HH:mm:ss"
          type="datetimerange"
          start-placeholder="开始时间"
          end-placeholder="结束时间"
          class="!w-240px"
        />
      </el-form-item>
      <el-form-item>
        <el-button @click="handleQuery"><Icon icon="ep:search" class="mr-5px" /> 搜索</el-button>
        <el-button @click="resetQuery"><Icon icon="ep:refresh" class="mr-5px" /> 重置</el-button>
        <el-button
          type="primary"
          plain
          @click="openForm('create')"
          v-if="$hasPermi(['system:notice:create'])"
        >
          <Icon icon="ep:plus" class="mr-5px" /> 新增
        </el-button>
        <el-button
          type="danger"
          plain
          :disabled="checkedIds.length === 0"
          @click="handleDeleteBatch"
          v-if="$hasPermi(['system:notice:delete'])"
        >
          <Icon icon="ep:delete" class="mr-5px" /> 批量删除
        </el-button>
      </el-form-item>
    </el-form>
  </ContentWrap>

  <!-- 列表 -->
  <ContentWrap>
    <el-table v-loading="loading" :data="list" @selection-change="handleRowCheckboxChange">
      <el-table-column type="selection" width="55" />
      <el-table-column label="公告编号" align="center" prop="id" width="90" />
      <el-table-column label="公告标题" align="left" prop="title" min-width="220" show-overflow-tooltip>
        <template #default="scope">
          <el-badge is-dot :hidden="!scope.row.unread" class="notice-title-badge">
            <span>{{ scope.row.title }}</span>
          </el-badge>
        </template>
      </el-table-column>
      <el-table-column label="公告类型" align="center" prop="messageType" width="110">
        <template #default="scope">
          <dict-tag :type="DICT_TYPE.SYSTEM_NOTICE_TYPE" :value="scope.row.messageType" />
        </template>
      </el-table-column>
      <el-table-column label="级别" align="center" prop="level" width="90">
        <template #default="scope">
          <el-tag :type="noticeService.getNoticeLevelTagType(scope.row.level)" effect="light">
            {{ noticeService.getNoticeLevelLabel(scope.row.level) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="发布部门" align="center" prop="publisherDept" min-width="130" show-overflow-tooltip />
      <el-table-column label="发布状态" align="center" prop="publishStatus" width="100">
        <template #default="scope">
          <el-tag
            :type="scope.row.publishStatus === '1' ? 'success' : 'info'"
            effect="light"
          >
            {{ scope.row.publishStatus === '1' ? '已发布' : '未发布' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        label="发布时间"
        align="center"
        prop="publishedTime"
        width="180"
        :formatter="dateFormatter"
      />
      <el-table-column label="操作" align="center" fixed="right" width="260">
        <template #default="scope">
          <el-button
            link
            type="primary"
            @click="openForm('update', scope.row.id)"
            v-if="$hasPermi(['system:notice:update'])"
          >
            编辑
          </el-button>
          <el-button
            link
            type="danger"
            @click="handleDelete(scope.row.id)"
            v-if="$hasPermi(['system:notice:delete'])"
          >
            删除
          </el-button>
          <el-button link type="primary" @click="openReadStats(scope.row.id)">
            统计
          </el-button>
          <el-button
            link
            type="warning"
            :disabled="!scope.row.level || scope.row.level === '0'"
            @click="handleRemind(scope.row)"
            v-if="$hasPermi(['system:notice:update'])"
          >
            提醒
          </el-button>
          <el-button link @click="handlePush(scope.row.id)" v-if="$hasPermi(['system:notice:update'])">
            推送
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

  <!-- 表单弹窗：添加/修改 -->
  <NoticeForm ref="formRef" @success="getList" />

  <Dialog v-model="readStatsVisible" :title="readStatsTitle" width="760">
    <el-table v-loading="readStatsLoading" :data="readStatsList" max-height="420">
      <el-table-column label="用户" prop="userName" min-width="140" show-overflow-tooltip>
        <template #default="scope">
          {{ scope.row.userName || `用户 ${scope.row.userId}` }}
        </template>
      </el-table-column>
      <el-table-column label="部门" prop="deptName" min-width="150" show-overflow-tooltip />
      <el-table-column label="阅读状态" prop="read" width="100" align="center">
        <template #default="scope">
          <el-tag :type="scope.row.read ? 'success' : 'danger'" effect="light">
            {{ scope.row.read ? '已读' : '未读' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="首次阅读时间" prop="readTime" width="180" :formatter="dateFormatter" />
      <el-table-column label="阅读次数" prop="readCount" width="90" align="center" />
    </el-table>
    <template #footer>
      <el-button @click="readStatsVisible = false">关 闭</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>


import { NoticeService } from '@zjarlin/system-message-ui/shared'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { DICT_TYPE } from '@zjarlin/system-dict-ui/dict'
import { dateFormatter } from '@zjarlin/ui-foundation/time/format-time'
import { NOTICE_LEVEL_OPTIONS, NOTICE_PUBLISH_STATUS_OPTIONS } from '@zjarlin/system-message-ui/shared'
import type { NoticeReadStatsVO, NoticeRowVO, NoticeVO } from '@zjarlin/system-message-ui/shared'
import NoticeForm from './NoticeForm.vue'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const noticeService = useService(NoticeService)

defineOptions({ name: 'SystemNotice' })

const message = useMessage() // 消息弹窗
const { t } = useI18n() // 国际化

const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总条数；接口契约已统一成 number，仍在赋值处做数值归一化
const list = ref<NoticeRowVO[]>([]) // 列表的数据
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  title: '',
  messageType: undefined,
  publishStatus: undefined,
  publisherDept: '',
  level: undefined,
  publishedTime: [] as string[]
})
const queryFormRef = ref() // 搜索的表单

/** 查询公告列表 */
const getList = async () => {
  loading.value = true
  try {
    const data = await noticeService.getNoticePage(queryParams)
    list.value = data.list ?? []
    total.value = Number(data.total ?? 0)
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

/** 添加/修改操作 */
const formRef = ref()
const openForm = (type: string, id?: number) => {
  formRef.value.open(type, id)
}

/** 删除按钮操作 */
const handleDelete = async (id: number) => {
  try {
    // 删除的二次确认
    await message.delConfirm()
    // 发起删除
    await noticeService.deleteNotice(id)
    message.success(t('common.delSuccess'))
    // 刷新列表
    await getList()
  } catch (error: any) {
    // 用户取消二次确认时不提示；真实失败才提示
    if (error !== 'cancel' && error?.message && !/取消/.test(error.message)) {
      message.error(error.message)
    }
  }
}

/** 批量删除按钮操作 */
const checkedIds = ref<number[]>([])
const handleRowCheckboxChange = (rows: NoticeVO[]) => {
  checkedIds.value = rows.map((row) => row.id).filter((id): id is number => id !== undefined)
}

const handleDeleteBatch = async () => {
  try {
    // 删除的二次确认
    await message.delConfirm()
    // 发起批量删除
    await noticeService.deleteNoticeList(checkedIds.value)
    message.success(t('common.delSuccess'))
    // 刷新列表
    await getList()
  } catch {}
}

/** 推送按钮操作 */
const handlePush = async (id: number) => {
  try {
    // 推送的二次确认
    await message.confirm('是否推送所选中通知？')
    // 发起推送
    await noticeService.pushNotice(id)
    message.success(t('推送成功'))
  } catch {}
}

const readStatsVisible = ref(false)
const readStatsLoading = ref(false)
const readStatsTitle = ref('阅读统计')
const readStatsList = ref<NoticeReadStatsVO[]>([])

const openReadStats = async (id: number) => {
  readStatsVisible.value = true
  readStatsTitle.value = `公告 ${id} 阅读统计`
  readStatsLoading.value = true
  try {
    readStatsList.value = await noticeService.getNoticeReadStats(id)
  } finally {
    readStatsLoading.value = false
  }
}

const handleRemind = async (row: NoticeVO) => {
  if (!row.id) return
  try {
    await message.confirm(`确认对「${row.title}」触发二次提醒？`)
    await noticeService.remindNotice({
      noticeId: row.id,
      channel: 'WS'
    })
    message.success('提醒已发送')
  } catch {}
}

/** 初始化 **/
onMounted(() => {
  getList()
})
</script>

<style scoped>
.notice-title-badge :deep(.el-badge__content.is-dot) {
  right: -8px;
}
</style>
