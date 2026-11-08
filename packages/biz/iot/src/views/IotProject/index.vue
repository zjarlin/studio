<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
  <ContentWrap
    v-meta:id="'IotProject'"
    v-meta="{ page: true, name: '项目管理', path: '/iot/project', parent: '/iot', group: '物联网', componentName: 'IotProject' }">
    <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px">
        <el-form-item label="项目描述" prop="description">
          <el-input v-model="queryParams.description" clearable placeholder="请输入项目描述" @keyup.enter="handleQuery" />
        </el-form-item>
        <el-form-item label="项目名称" prop="name">
          <el-input v-model="queryParams.name" clearable placeholder="请输入项目名称" @keyup.enter="handleQuery" />
        </el-form-item>
        <el-form-item label="项目状态" prop="status">
          <el-select v-model="queryParams.status" clearable placeholder="请选择项目状态">
            <el-option v-for="item in getIntDictOptions('common_status')" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
      <el-form-item>
        <el-button @click="handleQuery"><Icon class="mr-5px" icon="ep:search" />查询</el-button>
        <el-button @click="resetQuery"><Icon class="mr-5px" icon="ep:refresh" />重置</el-button>
          <el-button type="primary" @click="openForm('create')">
            <Icon class="mr-5px" icon="ep:plus" />新增
          </el-button>
          <el-button :disabled="checkedIds.length === 0" type="danger" @click="handleDeleteBatch">
            <Icon class="mr-5px" icon="ep:delete" />批量删除
          </el-button>
      </el-form-item>
    </el-form>
  </ContentWrap>

  <ContentWrap>
    <el-table v-loading="loading" :data="rows" @selection-change="handleSelectionChange">
        <el-table-column align="center" type="selection" width="55" />
      <el-table-column align="center" label="行号" width="90">
        <template #default="scope">{{ (queryParams.pageNo - 1) * queryParams.pageSize + scope.$index + 1 }}</template>
      </el-table-column>
        <el-table-column label="项目名称" prop="name" min-width="120" show-overflow-tooltip />
        <el-table-column align="center" label="项目状态" prop="status" min-width="120">
          <template #default="scope"><dict-tag type="common_status" :value="scope.row.status" /></template>
        </el-table-column>
        <el-table-column label="描述" prop="description" min-width="120" show-overflow-tooltip />
        <el-table-column label="项目成员" min-width="120" show-overflow-tooltip>
          <template #default="scope">{{ relationDisplay(scope.row.users) }}</template>
        </el-table-column>
        <el-table-column align="center" fixed="right" label="操作" width="160">
          <template #default="scope">
            <el-button link type="primary" @click="openDetail(scope.row.id)">查看</el-button>
            <el-button link type="primary" @click="openForm('update', scope.row.id)">编辑</el-button>
            <el-button link type="danger" @click="handleDelete(scope.row.id)">删除</el-button>
          </template>
        </el-table-column>
    </el-table>
    <Pagination v-model:limit="queryParams.pageSize" v-model:page="queryParams.pageNo" :total="total" @pagination="getList" />
  </ContentWrap>

  <IotProjectForm ref="formRef" @success="getList" />
  <IotProjectDetail ref="detailRef" />
</template>

<script setup lang="ts">
import { getIntDictOptions } from '@ui-kit/host'
import * as IotProjectApi from './IotProjectApi'
import IotProjectForm from './IotProjectForm.vue'
import IotProjectDetail from './IotProjectDetail.vue'

type IotProjectRow = Awaited<ReturnType<typeof IotProjectApi.getIotProjectPage>>['list'][number]
type EntityId = string | number

defineOptions({ name: 'IotProject' })

const message = useMessage()
const { t } = useI18n()
const loading = ref(false)
const total = ref(0)
const rows = ref<IotProjectRow[]>([])
const queryFormRef = ref()
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  description: '',
  name: '',
  status: undefined
})
const relationLabel = (item: unknown) => {
  if (!item || typeof item !== 'object') return String(item ?? '')
  const value = item as { id?: EntityId; name?: string }
  return value.name ?? String(value.id ?? '')
}

const relationDisplay = (value: unknown) => {
  const values = Array.isArray(value) ? value : [value]
  const labels = values.filter(Boolean).map(relationLabel).filter(Boolean)
  return labels.length ? labels.join(', ') : '-'
}


const getList = async () => {
  loading.value = true
  try {
    const data = await IotProjectApi.getIotProjectPage(queryParams)
    rows.value = data.list
    total.value = Number(data.total)
  } finally {
    loading.value = false
  }
}

const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

const resetQuery = () => {

  queryFormRef.value?.resetFields()

  handleQuery()
}

const formRef = ref()
const openForm = (type: 'create' | 'update', id?: EntityId) => {
  formRef.value?.open(type, id, type === 'create' ? undefined : undefined)
}


const detailRef = ref()
const openDetail = (id: EntityId) => {
  detailRef.value?.open(id)
}



const handleDelete = async (id?: EntityId) => {
  if (id === undefined) return
  await message.delConfirm()
  await IotProjectApi.deleteIotProject(id)
  message.success(t('common.delSuccess'))
  await getList()
}

const checkedIds = ref<EntityId[]>([])
const handleSelectionChange = (rows: IotProjectRow[]) => {
  checkedIds.value = rows.map((row) => row.id).filter((id): id is EntityId => id !== undefined)
}

const handleDeleteBatch = async () => {
  await message.delConfirm()
  await IotProjectApi.deleteIotProjectList(checkedIds.value)
  message.success(t('common.delSuccess'))
  checkedIds.value = []
  await getList()
}


onMounted(getList)
</script>
