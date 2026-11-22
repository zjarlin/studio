<template>
  <ContentWrap
    v-meta="{ parentName: '巡检管理', name: '巡检路线' }"
  >
    <div class="flex justify-between items-center">
      <header class="mb-5px flex items-center">
        <span class="mr-5px " style="width: 3px;height: 17px;background-color: #3472FA;display: inline-block;"></span>
        <strong>巡检路线</strong>
      </header>
      <el-form class="-mb-15px" :inline="true">
        <el-form-item>
          <el-button type="primary" @click="openForm('create')">
            <Icon class="mr-5px" icon="ep:plus" />
            新增路线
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
          <el-form-item label="路线ID" prop="routeNo">
            <el-input v-model="queryParams.routeNo" placeholder="请输入" class="!w-240px" />
          </el-form-item>
          <el-form-item label="路线名称" prop="routeName">
            <el-input v-model="queryParams.routeName" placeholder="请输入" class="!w-240px" />
          </el-form-item>
          <el-form-item label="创建时间" prop="createTime">
            <el-date-picker v-model="queryParams.createTime" value-format="YYYY-MM-DD HH:mm:ss" type="datetimerange"
              start-placeholder="开始日期" end-placeholder="结束日期" class="!w-240px" />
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
          <el-table-column label="路线ID" prop="routeNo" width="200" />
          <el-table-column label="路线名称" prop="routeName" width="100" />
          <el-table-column label="创建时间" prop="createTime" width="240">
            <template #default="scope">
              {{ formatTime(scope.row.createTime, 'yyyy-MM-dd HH:mm:ss') }}
            </template>
          </el-table-column>
          <el-table-column label="备注" prop="remark" />
          <el-table-column label="操作" width="180">
            <template #default="scope">
              <el-button size="small" type="primary" link @click="openDot('巡检点', scope.row.id)">巡检点</el-button>
              <el-button size="small" type="primary" link @click="openForm('修改', scope.row.id)">修改</el-button>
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

  <Form ref="formRef" @success="getList" />
  <Dot ref="dotRef" @success="getList" />

</template>

<script setup lang="ts">
import Form from './lineForm.vue';
import Dot from './dot.vue'
import { formatTime } from '@ui-kit/utils/format-time'
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { PatrolRouteService } from '../../../../shared/index.ts'

const routeService = requireService(PatrolRouteService)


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
    const data = await routeService.getLinePage(queryParams)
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
    await routeService.deleteLine(id)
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
    await routeService.deleteLineList(checkedIds.value)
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