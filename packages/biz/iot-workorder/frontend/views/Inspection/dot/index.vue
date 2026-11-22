<template>
  <!--
    目录 URL 归宿主 ui/pages.config.json 的 directories（「巡检管理」→ /inspection）：
    目录属于应用的路由命名空间，不归任何页面包，拆包 / 缺包都不会让它换 URL，
    system_menu 的旧目录行与目录上的角色授权因此不会失效。
    本页的功能字段（path / hidden / disabled / button / permission）写在包根
    pages.config.json 的 pages，v-meta 只留 parentName + name；改本页不会动目录，
    也不会动别的页面。
  -->
  <ContentWrap
    v-meta="{ parentName: '巡检管理', name: '巡检点' }"
  >
    <div class="flex justify-between items-center">
      <header class="mb-5px flex items-center">
        <span
          class="mr-5px"
          style="width: 3px; height: 17px; background-color: #3472fa; display: inline-block"
        ></span>
        <strong>巡检点</strong>
      </header>
      <el-form class="-mb-15px" :inline="true">
        <el-form-item>
          <el-button type="primary" @click="openForm('create')">
            <Icon class="mr-5px" icon="ep:plus" />
            新增点位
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
          <el-form-item label="巡检点ID" prop="pointNo">
            <el-input v-model="queryParams.pointNo" placeholder="请输入" class="!w-240px" />
          </el-form-item>
          <el-form-item label="巡检点名称" prop="pointName">
            <el-input v-model="queryParams.pointName" placeholder="请输入" class="!w-240px" />
          </el-form-item>
          <el-form-item label="巡检点类型" prop="pointType">
            <el-select
              v-model="queryParams.pointType"
              placeholder="请选择类型"
              clearable
              class="!w-240px"
            >
              <el-option
                v-for="dict in getIntDictOptions(DICT_TYPE.IOT_PATROL_POINT_TYPE)"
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
          </el-form-item>
        </el-form>
        <el-table
          v-loading="loading"
          border
          :data="list"
          row-key="id"
          @selection-change="handleRowCheckboxChange"
          class="center-table"
        >
          <el-table-column type="selection" width="55" />
          <el-table-column label="巡检点ID" prop="pointNo" width="180" />
          <el-table-column label="巡检点名称" prop="pointName" width="160" />
          <el-table-column label="巡检点类型" prop="pointType" width="140">
            <template #default="scope">
              <dict-tag :type="DICT_TYPE.IOT_PATROL_POINT_TYPE" :value="scope.row.pointType" />
            </template>
          </el-table-column>
          <el-table-column label="巡检位置" prop="locationName" width="240" />
          <el-table-column label="备注" prop="remark" />
          <el-table-column label="操作" width="180">
            <template #default="scope">
              <el-button size="small" type="primary" link @click="openForm('修改', scope.row.id)"
                >修改</el-button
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

  <!-- <DrawerForm ref="formRef" @success="getList" /> -->
  <Form ref="formRef" @success="getList" />
</template>

<script setup lang="ts">
import Form from './dotForm.vue'
import { DICT_TYPE, getIntDictOptions } from '@ui-kit/host'
import { formatTime } from '@ui-kit/utils/format-time'
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { PatrolPointService } from '../../../../shared/index.ts'

const pointService = requireService(PatrolPointService)

const message = useMessage() // 消息弹窗
const { t } = useI18n() // 国际化

const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总页数
const list: any = ref([]) // 列表的数据

const queryFormRef = ref() // 搜索的表单
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  pointNo: undefined,
  pointName: undefined,
  pointType: undefined
})

/** 查询公告列表 */
const getList = async () => {
  loading.value = true
  try {
    const data = await pointService.getPointPage(queryParams)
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
  queryFormRef.value.resetFields()
  handleQuery()
}
/** 删除按钮操作 */
const handleDelete = async (id: number) => {
  try {
    // 删除的二次确认
    await message.delConfirm()
    // 发起删除
    await pointService.deletePoint(id)
    message.success('删除成功')
    // 刷新列表
    await getList()
  } catch {}
}

/** 添加/修改操作 */
const formRef = ref()
const openForm = (type: string, id?: any) => {
  formRef.value.open(type, id)
}

/** 指派人员 */
const assginRef = ref()
const openAssgin = (type: string, id?: any) => {
  assginRef.value.open(type, id)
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
    await pointService.deletePointList(checkedIds.value)
    message.success(t('common.delSuccess'))
    // 刷新列表
    await getList()
  } catch {}
}

/** 初始化 */
onMounted(() => {
  getList()
})
</script>

<style scoped>
.center-table :deep(.cell) {
  text-align: center;
}
</style>
