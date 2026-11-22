<template>
  <!--
    目录 URL 归宿主 ui/pages.config.json 的 directories（「维修管理」→ /Repair）：
    目录属于应用的路由命名空间，不归任何页面包，拆包 / 缺包都不会让它换 URL，
    system_menu 的旧目录行与目录上的角色授权因此不会失效。
    本页的功能字段（path / hidden / disabled / button / permission）写在包根
    pages.config.json 的 pages，v-meta 只留 parentName + name；改本页不会动目录，
    也不会动别的页面。
  -->
  <ContentWrap
    v-meta="{ parentName: '维修管理', name: '维修任务' }"
  >
    <div class="flex justify-between items-center">
      <header class="mb-5px flex items-center">
        <span
          class="mr-5px"
          style="width: 3px; height: 17px; background-color: #3472fa; display: inline-block"
        ></span>
        <strong>维修任务</strong>
      </header>
    </div>
  </ContentWrap>
  <el-row :gutter="7" class="mt--5px">
    <el-col :span="24">
      <ContentWrap class="h-77vh">
        <el-form ref="queryFormRef" :inline="true" :model="queryParams">
          <el-form-item label="工单编码" prop="orderNo">
            <el-input v-model="queryParams.orderNo" placeholder="请输入" class="!w-240px" />
          </el-form-item>
          <el-form-item label="设备名称" prop="deviceName">
            <el-input v-model="queryParams.deviceName" placeholder="请输入" class="!w-240px" />
          </el-form-item>
          <el-form-item label="故障类型" prop="orderCategory">
            <el-select
              v-model="queryParams.orderCategory"
              placeholder="请选择类型"
              clearable
              class="!w-240px"
            >
              <el-option
                v-for="dict in getDictOptions(DICT_TYPE.SYSTEM_NOTICE_TYPE)"
                :key="dict.value"
                :label="dict.label"
                :value="dict.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="维修状态" prop="orderCategory" v-show="queryExpanded">
            <el-select
              v-model="queryParams.orderCategory"
              placeholder="请选择类型"
              clearable
              class="!w-240px"
            >
              <el-option
                v-for="dict in getDictOptions(DICT_TYPE.SYSTEM_NOTICE_TYPE)"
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
            <el-button @click="resetQuery" color="#FE993A" style="color: #fff">
              <Icon class="mr-5px" icon="ep:refresh" />
              重置
            </el-button>
          
            <el-button link @click="queryExpanded = !queryExpanded">
              {{ queryExpanded ? '收起' : '展开' }}
              <Icon :icon="queryExpanded ? 'ep:arrow-up' : 'ep:arrow-down'" />
            </el-button>
          </el-form-item>
        </el-form>
        <el-table
          v-loading="loading"
          border
          :data="list"
          row-key="id"
          @selection-change="handleRowCheckboxChange"
        >
          <el-table-column type="selection" width="55" align="center" />
          <el-table-column label="工单编码" prop="orderNo" width="200" />
          <el-table-column label="设备名称" prop="deviceName" width="160" />
          <el-table-column label="设备位置" prop="deviceLocation" width="160" />
          <el-table-column label="故障类型" prop="orderCategory" width="140" />
          <el-table-column label="故障描述" prop="description" />
          <el-table-column label="维修人员" prop="description" />
          <el-table-column label="维修人员联系方式" prop="description" width="180" />
          <el-table-column label="维修状态" prop="description" />
          <el-table-column label="任务创建时间" prop="createTime" width="240">
            <template #default="scope">
              {{ formatTime(scope.row.createTime, 'yyyy-MM-dd HH:mm:ss') }}
            </template>
          </el-table-column>
          <el-table-column label="操作" width="180">
            <template #default="scope">
              <el-button size="small" type="primary" link @click="handleView(scope.row)"
                >查看</el-button
              >
              <el-button size="small" link type="danger" @click="handleDelete(scope.row.id)"
                >删除</el-button
              >
            </template>
          </el-table-column>
        </el-table>
        <!-- 分页 -->
        <Pagination
          v-model:limit="queryParams.pageSize"
          v-model:page="queryParams.pageNo"
          :total="total"
          @pagination="getList"
        />
      </ContentWrap>
    </el-col>
  </el-row>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'
import { DICT_TYPE, getDictOptions } from '@ui-kit/host'
import { formatTime } from '@ui-kit/utils/format-time'
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { WorkOrderService } from '../../../../shared/index.ts'

const orderService = requireService(WorkOrderService)

const message = useMessage() // 消息弹窗
const { t } = useI18n() // 国际化

const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总页数
const list: any = ref([]) // 列表的数据

const queryFormRef = ref() // 搜索的表单
const queryExpanded = ref(false)
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  type: 2,
  orderNo: undefined,
  deviceName: undefined,
  orderCategory: undefined,
  createTime: []
})

/** 查询公告列表 */
const getList = async () => {
  loading.value = true
  try {
    const data = await orderService.getOrderPage(queryParams)
    console.log('111', data)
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
  queryExpanded.value = false
  queryFormRef.value.resetFields()
  handleQuery()
}
/** 删除按钮操作 */
const handleDelete = async (id: number) => {
  try {
    // 删除的二次确认
    await message.delConfirm()
    // 发起删除
    // await deleteNotice(id)
    message.success('删除成功')
    // 刷新列表
    await getList()
  } catch {}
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
    // await deleteNoticeList(checkedIds.value)
    message.success(t('common.delSuccess'))
    // 刷新列表
    await getList()
  } catch {}
}

// 查看功能
const router = useRouter()
const handleView = (row: any) => {
  router.push({
    path: '/Repair/repair-task/detail',
    query: { id: row.id, count: row.deviceCount }
  })
}

/** 初始化 */
onMounted(async () => {
  getList()
})
</script>
