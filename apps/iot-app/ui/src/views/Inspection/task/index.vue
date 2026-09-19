<template>
  <ContentWrap>
    <div class="flex justify-between items-center">
      <header class="mb-5px flex items-center">
        <span class="mr-5px " style="width: 3px;height: 17px;background-color: #3472FA;display: inline-block;"></span>
        <strong>巡检任务</strong>
      </header>
    </div>
  </ContentWrap>
  <el-row :gutter="7" class="mt--5px">
    <el-col :span="24">
      <ContentWrap class="h-77vh">
        <el-form ref="queryFormRef" :inline="true" :model="queryParams">
          <el-form-item label="工单编号" prop="routeNo">
            <el-input v-model="queryParams.routeNo" placeholder="请输入" class="!w-240px" />
          </el-form-item>
          <el-form-item label="巡检项目名称" prop="routeName">
            <el-input v-model="queryParams.routeName" placeholder="请输入" class="!w-240px" />
          </el-form-item>
          <el-form-item label="任务状态" prop="routeName">
            <el-input v-model="queryParams.routeName" placeholder="请选择" class="!w-240px" />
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
        <el-table v-loading="loading" border :data="list" row-key="id" @selection-change="handleRowCheckboxChange"
          class="center-table">
          <el-table-column type="selection" width="55" align="center" />
          <el-table-column label="工单编号" prop="taskNo" width="100" />
          <el-table-column label="巡检项目名称" prop="title" width="120" />
          <el-table-column label="巡检计划名称" prop="patrolPlan.planName" width="120" />
          <el-table-column label="巡检线路名称" prop="patrolRoute.routeName" width="120" />
          <el-table-column label="巡检开始/结束时间" prop="routeName" />
          <el-table-column label="实际巡检开始/结束时间" prop="routeName" />
          <el-table-column label="巡检人" prop="handlerName" width="100" />
          <el-table-column label="巡检人联系方式" prop="handlerMobile" width="160" />
          <el-table-column label="任务状态" prop="status" width="100" />
          <el-table-column label="创建时间" prop="createTime" width="240">
            <template #default="scope">
              {{ formatTime(scope.row.createTime, 'yyyy-MM-dd HH:mm:ss') }}
            </template>
          </el-table-column>
          <el-table-column label="操作" width="180">
            <template #default="scope">
              <el-button size="small" type="primary" link @click="openDot('巡检点', scope.row.id)">查看详情</el-button>
            </template>
          </el-table-column>
        </el-table>
        <!-- 分页 -->
        <Pagination v-model:limit="queryParams.pageSize" v-model:page="queryParams.pageNo" :total="total"
          @pagination="getList" />
      </ContentWrap>

    </el-col>
  </el-row>

</template>

<script setup lang="ts">
import { formatTime } from '@/utils';
import * as TaskApi from '@/api/workOrder/patrol-task'


const message = useMessage() // 消息弹窗
const { t } = useI18n() // 国际化

const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总页数
const list: any = ref([]) // 列表的数据


const queryFormRef = ref() // 搜索的表单
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  routeNo: undefined,
  routeName: undefined,
  createTime: [],
})

/** 查询公告列表 */
const getList = async () => {
  loading.value = true
  try {
    const data = await TaskApi.getTaskPage(queryParams)
    console.log('111', data);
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
    await TaskApi.deleteTask(id)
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

/** 指派人员 */
const dotRef = ref()
const openDot = (type: string, id?: any) => {
  dotRef.value.open(type, id)
}

/** 批量删除按钮操作 */
const checkedIds: any = ref<number[]>([])
const handleRowCheckboxChange = (rows) => {
  checkedIds.value = rows.map((row) => row.id)
}

const handleDeleteBatch = async () => {
  try {
    // 删除的二次确认
    await message.delConfirm()
    // 发起批量删除
    await TaskApi.deleteTaskList(checkedIds.value)
    message.success(t('common.delSuccess'))
    // 刷新列表
    await getList()
  } catch { }
}

/** 初始化 */
onMounted(async () => {
  getList()
})

</script>

<style scoped>
.center-table :deep(.cell) {
  text-align: center;
}
</style>