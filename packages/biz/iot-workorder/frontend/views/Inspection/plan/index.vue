<template>
  <ContentWrap
    v-meta="{ parentName: '巡检管理', name: '巡检计划' }"
  >
    <div class="flex justify-between items-center">
      <header class="mb-5px flex items-center">
        <span class="mr-5px " style="width: 3px;height: 17px;background-color: #3472FA;display: inline-block;"></span>
        <strong>巡检计划</strong>
      </header>
      <el-form class="-mb-15px" :inline="true">
        <el-form-item>
          <el-button type="primary" @click="openForm('create')">
            <Icon class="mr-5px" icon="ep:plus" />
            新增计划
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
          <el-form-item label="计划名称" prop="planName">
            <el-input v-model="queryParams.planName" placeholder="请输入" class="!w-240px" />
          </el-form-item>
          <!-- <el-form-item label="计划路线" prop="route.routeName">
            <el-input v-model="queryParams.route.routeName" placeholder="请输入" class="!w-240px" />
          </el-form-item> -->
          <el-form-item label="计划状态" prop="status">
            <el-select v-model="queryParams.status" placeholder="请选择" clearable class="!w-240px">
              <el-option
                v-for="dict in getIntDictOptions(DICT_TYPE.COMMON_STATUS)"
                :key="dict.value"
                :label="dict.label"
                :value="dict.value"
              />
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
          <el-table-column label="计划名称" prop="planName" width="200" />
          <el-table-column label="计划路线" prop="route.routeName" width="100" />
          <el-table-column label="计划周期" prop="cycleType" width="100">
            <template #default="scope">
              <dict-tag :type="DICT_TYPE.IOT_PATROL_PLAN_CYCLE_TYPE" :value="scope.row.cycleType" />
            </template>
          </el-table-column>
          <el-table-column label="巡检日期范围">
            <template #default="scope">
              {{ scope.row.startDate }} ~ {{ scope.row.endDate }}
            </template>
          </el-table-column>
          <el-table-column label="巡检时间范围">
            <template #default="scope">
              {{ scope.row.startTime }} ~ {{ scope.row.endTime }}
            </template>
          </el-table-column>
          <el-table-column label="制定人" prop="creator" width="100" />
          <el-table-column label="制定时间" prop="createTime" width="200" />
          <el-table-column label="状态" align="center" prop="status" width="100">
            <template #default="scope">
              <dict-tag :type="DICT_TYPE.COMMON_STATUS" :value="scope.row.status" />
            </template>
          </el-table-column>
          <el-table-column label="操作" width="180">
            <template #default="scope">
              <el-button size="small" type="primary" link @click="openForm('修改', scope.row.id)">修改</el-button>
              <el-button size="small" link type="danger" @click="handleDelete(scope.row.id)">删除</el-button>
              <!-- <el-button size="small" link type="primary" @click="handleDelete(scope.row.id)">停用</el-button> -->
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
  <Form ref="formRef" @success="getList" />

</template>

<script setup lang="ts">
import Form from './planForm.vue';
import { DICT_TYPE, getIntDictOptions } from '@ui-kit/host'
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { PatrolPlanService } from '../../../../shared/index.ts'

const planService = requireService(PatrolPlanService)


const message = useMessage() // 消息弹窗
const { t } = useI18n() // 国际化

const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总页数
const list: any = ref([]) // 列表的数据


const queryFormRef = ref() // 搜索的表单
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  planName: undefined,
  status: undefined
})

/** 查询公告列表 */
const getList = async () => {
  loading.value = true
  try {
    const data = await planService.getPlanPage(queryParams)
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
    await planService.deletePlan(id)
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
const handleRowCheckboxChange = (rows) => {
  checkedIds.value = rows.map((row) => row.id)
}

const handleDeleteBatch = async () => {
  try {
    // 删除的二次确认
    await message.delConfirm()
    // 发起批量删除
    await planService.deletePlanList(checkedIds.value)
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