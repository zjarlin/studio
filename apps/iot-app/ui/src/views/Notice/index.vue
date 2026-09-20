<template>
  <ContentWrap>
    <div class="flex justify-between items-center">
      <header class="mb-5px flex items-center">
        <span class="mr-5px " style="width: 3px;height: 17px;background-color: #3472FA;display: inline-block;"></span>
        <strong>发布公告</strong>
      </header>
      <el-form class="-mb-15px" :inline="true">
        <el-form-item>
          <el-button type="primary" @click="openForm('create')">
            <Icon class="mr-5px" icon="ep:plus" />
            新增公告
          </el-button>
          <el-button :disabled="checkedIds.length === 0" type="danger" @click="handleDeleteBatch">
            <Icon class="mr-5px" icon="ep:delete" />
            批量删除
          </el-button>
        </el-form-item>
      </el-form>
    </div>
  </ContentWrap>
  <el-row :gutter="7" class="mt--5px">
    <el-col :span="24">
      <ContentWrap class="h-77vh">
        <el-form ref="queryFormRef" :inline="true" :model="queryParams">
          <el-form-item label="公告标题" prop="title">
            <el-input v-model="queryParams.title" class="!w-180px" clearable placeholder="请输入公告标题"
              @keyup.enter="handleQuery" />
          </el-form-item>
          <el-form-item label="发布时间" prop="publishedTime">
            <el-date-picker v-model="queryParams.publishedTime" value-format="YYYY-MM-DD HH:mm:ss" type="datetimerange"
              start-placeholder="开始日期" end-placeholder="结束日期" class="!w-240px" />
          </el-form-item>
          <el-form-item label="发布部门" prop="publisherDept">
            <el-input v-model="queryParams.publisherDept" class="!w-160px" clearable placeholder="请输入发布部门"
              @keyup.enter="handleQuery" />
          </el-form-item>
          <el-form-item label="级别" prop="level">
            <el-select v-model="queryParams.level" clearable placeholder="请选择级别" class="!w-140px">
              <el-option v-for="item in NoticeApi.NOTICE_LEVEL_OPTIONS" :key="item.value" :label="item.label"
                :value="item.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="置顶" prop="topFlag">
            <el-select v-model="queryParams.topFlag" clearable placeholder="请选择" class="!w-130px">
              <el-option label="置顶中" :value="true" />
              <el-option label="未置顶" :value="false" />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" @click="handleQuery">
              <Icon class="mr-5px" icon="ep:search" />
              查询
            </el-button>
            <el-button @click="resetQuery" color="#FE993A" style="color: #fff;">
              <Icon class="mr-5px" icon="ep:refresh" />
              重置
            </el-button>
          </el-form-item>
        </el-form>
        <el-table v-loading="loading" border :data="list" row-key="id" @selection-change="handleRowCheckboxChange">
          <el-table-column type="selection" width="55" align="center" />
          <el-table-column label="公告标题" prop="title" width="260" show-overflow-tooltip>
            <template #default="scope">
              <el-badge is-dot :hidden="!scope.row.unread" class="notice-title-badge">
                <span>{{ scope.row.title }}</span>
              </el-badge>
            </template>
          </el-table-column>
          <el-table-column label="级别" prop="level" width="90" align="center">
            <template #default="scope">
              <el-tag :type="NoticeApi.getNoticeLevelTagType(scope.row.level)" effect="light">
                {{ NoticeApi.getNoticeLevelLabel(scope.row.level) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="发布部门" prop="publisherDept" width="130" show-overflow-tooltip />
          <el-table-column label="置顶" prop="topFlag" width="90" align="center">
            <template #default="scope">
              <el-tag v-if="scope.row.topFlag" type="success" effect="light">置顶中</el-tag>
              <span v-else class="text-gray-400">否</span>
            </template>
          </el-table-column>
          <el-table-column label="公告内容" prop="content" min-width="320">
            <template #default="scope">
              <div class="notice-content-preview" v-dompurify-html="scope.row.content"></div>
            </template>
          </el-table-column>
          <el-table-column label="发布时间" prop="publishedTime" width="180">
            <template #default="scope">
              {{ formatTime(scope.row.publishedTime || scope.row.createTime, 'yyyy-MM-dd HH:mm:ss') }}
            </template>
          </el-table-column>
          <el-table-column label="操作" width="250" fixed="right">
            <template #default="scope">
              <el-button size="small" type="primary" link @click="openForm('update', scope.row.id)">编辑</el-button>
              <el-button size="small" type="primary" link @click="openForm('detail', scope.row.id)">查看</el-button>
              <el-button size="small" type="primary" link @click="openReadStats(scope.row.id)">统计</el-button>
              <el-button size="small" type="warning" link :disabled="scope.row.level === 0"
                @click="handleRemind(scope.row)">
                提醒
              </el-button>
              <el-button size="small" link type="danger" @click="handleDelete(scope.row.id)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
        <!-- 分页 -->
        <Pagination v-model:limit="queryParams.pageSize" v-model:page="queryParams.pageNo" :total="total"
          @pagination="getList" />
      </ContentWrap>

    </el-col>
  </el-row>

  <!-- <DrawerForm ref="formRef" @success="getList" /> -->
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
      <el-table-column label="首次阅读时间" prop="readTime" width="180">
        <template #default="scope">
          {{ scope.row.readTime ? formatTime(scope.row.readTime, 'yyyy-MM-dd HH:mm:ss') : '-' }}
        </template>
      </el-table-column>
      <el-table-column label="阅读次数" prop="readCount" width="90" align="center" />
    </el-table>
    <template #footer>
      <el-button @click="readStatsVisible = false">关 闭</el-button>
    </template>
  </Dialog>

</template>

<script setup lang="ts">
import NoticeForm from './noticeForm.vue';

import { DICT_TYPE, getIntDictOptions } from '@/utils/dict'
import { formatTime } from '@/utils';
import * as NoticeApi from '@/api/system/notice'


const message = useMessage() // 消息弹窗
const { t } = useI18n() // 国际化

const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总页数
const list: any = ref([]) // 列表的数据


const queryFormRef = ref() // 搜索的表单
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  title: '',
  publisherDept: '',
  level: undefined,
  topFlag: undefined,
  publishedTime: [],
})

/** 查询公告列表 */
const getList = async () => {
  loading.value = true
  try {
    const data = await NoticeApi.getNoticePage(queryParams)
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
/** 删除按钮操作 */
const handleDelete = async (id: number) => {
  try {
    // 删除的二次确认
    await message.delConfirm()
    // 发起删除
    await NoticeApi.deleteNotice(id)
    message.success('删除成功')
    // 刷新列表
    await getList()
  } catch { }
}

/** 添加/修改操作 */
const formRef = ref()
const openForm = (type: string, id?: any) => {
  formRef.value.open(type, id)
}

/** 批量删除按钮操作 */
const checkedIds: any = ref<number[]>([])
const handleRowCheckboxChange = (rows: NoticeApi.NoticeVO[]) => {
  checkedIds.value = rows.map((row) => row.id)
}

const handleDeleteBatch = async () => {
  try {
    // 删除的二次确认
    await message.delConfirm()
    // 发起批量删除
    await NoticeApi.deleteNoticeList(checkedIds.value)
    message.success(t('common.delSuccess'))
    // 刷新列表
    await getList()
  } catch { }
}

const readStatsVisible = ref(false)
const readStatsLoading = ref(false)
const readStatsTitle = ref('阅读统计')
const readStatsList = ref<NoticeApi.NoticeReadStatsVO[]>([])

const openReadStats = async (id: number) => {
  readStatsVisible.value = true
  readStatsTitle.value = `公告 ${id} 阅读统计`
  readStatsLoading.value = true
  try {
    readStatsList.value = await NoticeApi.getNoticeReadStats(id)
  } finally {
    readStatsLoading.value = false
  }
}

const handleRemind = async (row: NoticeApi.NoticeVO) => {
  if (!row.id) return
  try {
    await message.confirm(`确认对「${row.title}」触发二次提醒？`)
    await NoticeApi.remindNotice({
      noticeId: row.id,
      channel: 'WS'
    })
    message.success('提醒已发送')
  } catch { }
}

/** 初始化 */
onMounted(async () => {
  getList()

})

</script>

<style scoped>
.notice-content-preview {
  max-height: 72px;
  overflow: hidden;
  line-height: 24px;
}

.notice-content-preview :deep(p) {
  margin: 0;
}

.notice-title-badge :deep(.el-badge__content.is-dot) {
  right: -8px;
}
</style>
