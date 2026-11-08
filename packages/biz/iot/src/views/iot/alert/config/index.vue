<template>
  <ContentWrap
    v-meta:id="'iot-alert-config'"
    v-meta="{ page: true, name: '告警配置', path: '/iot/alert/config', parent: '/iot', group: '物联网', componentName: 'IotAlertConfig' }">
    <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px">
      <el-form-item label="配置名称" prop="name">
        <el-input
          v-model="queryParams.name"
          class="!w-240px"
          clearable
          placeholder="请输入配置名称"
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item label="配置状态" prop="status">
        <el-select v-model="queryParams.status" class="!w-180px" clearable placeholder="请选择状态">
          <el-option
            v-for="dict in getIntDictOptions(DICT_TYPE.COMMON_STATUS)"
            :key="dict.value"
            :label="dict.label"
            :value="dict.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="创建时间" prop="createTime">
        <el-date-picker
          v-model="queryParams.createTime"
          class="!w-360px"
          end-placeholder="结束时间"
          start-placeholder="开始时间"
          type="datetimerange"
          value-format="YYYY-MM-DD HH:mm:ss"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="handleQuery">
          <Icon class="mr-5px" icon="ep:search" />查询
        </el-button>
        <el-button @click="resetQuery"> <Icon class="mr-5px" icon="ep:refresh" />重置 </el-button>
        <el-button
          v-hasPermi="['POST:/iot/alert-config/**']"
          type="primary"
          @click="openForm('create')"
        >
          <Icon class="mr-5px" icon="ep:plus" />新增配置
        </el-button>
        <el-button
          v-hasPermi="['DELETE:/iot/alert-config/**']"
          :disabled="selectedIds.length === 0"
          type="danger"
          @click="handleBatchDelete"
        >
          <Icon class="mr-5px" icon="ep:delete" />批量删除
        </el-button>
      </el-form-item>
    </el-form>
  </ContentWrap>

  <ContentWrap>
    <el-table
      v-loading="loading"
      :data="list"
      row-key="id"
      stripe
      @selection-change="handleSelectionChange"
    >
      <el-table-column type="selection" width="50" />
      <el-table-column label="配置名称" min-width="170" prop="name">
        <template #default="{ row }">
          <div class="font-500">{{ row.name }}</div>
          <div v-if="row.description" class="mt-3px text-12px text-gray-500">
            {{ row.description }}
          </div>
        </template>
      </el-table-column>
      <el-table-column label="告警级别" prop="level" width="110">
        <template #default="{ row }">
          <dict-tag :type="DICT_TYPE.IOT_ALERT_LEVEL" :value="row.level" />
        </template>
      </el-table-column>
      <el-table-column label="状态" prop="status" width="90">
        <template #default="{ row }">
          <dict-tag :type="DICT_TYPE.COMMON_STATUS" :value="row.status" />
        </template>
      </el-table-column>
      <el-table-column label="关联规则" min-width="180">
        <template #default="{ row }">
          <el-tag
            v-for="rule in row.sceneRules"
            :key="rule.id"
            class="mr-4px mb-4px"
            effect="plain"
            size="small"
          >
            {{ rule.name }}
          </el-tag>
          <span v-if="row.sceneRules.length === 0">-</span>
        </template>
      </el-table-column>
      <el-table-column label="接收方式" min-width="150">
        <template #default="{ row }">
          <dict-tag
            v-for="receiveType in row.receiveTypes"
            :key="receiveType"
            :type="DICT_TYPE.IOT_ALERT_RECEIVE_TYPE"
            :value="receiveType"
            class="mr-4px"
          />
        </template>
      </el-table-column>
      <el-table-column label="接收人" min-width="180">
        <template #default="{ row }">
          <span>{{ receiverNames(row) || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="创建时间" prop="createTime" width="180">
        <template #default="{ row }">
          {{ row.createTime ? formatTime(row.createTime, 'yyyy-MM-dd HH:mm:ss') : '-' }}
        </template>
      </el-table-column>
      <el-table-column fixed="right" label="操作" width="120">
        <template #default="{ row }">
          <el-button
            v-hasPermi="['PUT:/iot/alert-config/**']"
            link
            type="primary"
            @click="openForm('update', row.id)"
            >编辑</el-button
          >
          <el-button
            v-hasPermi="['DELETE:/iot/alert-config/**']"
            link
            type="danger"
            @click="handleDelete(row.id)"
            >删除</el-button
          >
        </template>
      </el-table-column>
    </el-table>
    <Pagination
      v-model:limit="queryParams.pageSize"
      v-model:page="queryParams.pageNo"
      :total="total"
      @pagination="getList"
    />
  </ContentWrap>

  <AlertConfigForm ref="formRef" @success="getList" />
</template>

<script setup lang="ts">
import { AlertConfigApi } from '@iot/api/iot/alert/config'
import type { AlertConfig } from '@iot/api/iot/alert/config'
import type { EntityId } from '@iot/api/iot/rule/scene'
import { DICT_TYPE, getIntDictOptions } from '@ui-kit/host'
import { formatTime } from '@ui-kit/utils/format-time'
import AlertConfigForm from './AlertConfigForm.vue'

defineOptions({ name: 'IotAlertConfig' })

const message = useMessage()
const loading = ref(false)
const list = ref<AlertConfig[]>([])
const total = ref(0)
const selectedIds = ref<EntityId[]>([])
const queryFormRef = ref()
const formRef = ref()
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  name: undefined as string | undefined,
  status: undefined as number | undefined,
  createTime: [] as string[]
})

const receiverNames = (config: AlertConfig) =>
  (config.pushRecipients ?? [])
    .map((user) => user.name)
    .filter(Boolean)
    .join('、')

const getList = async () => {
  loading.value = true
  try {
    const page = await AlertConfigApi.getPage(queryParams)
    list.value = page.list
    total.value = page.total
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

const openForm = (type: 'create' | 'update', id?: EntityId) => formRef.value?.open(type, id)

const handleSelectionChange = (rows: AlertConfig[]) => {
  selectedIds.value = rows.map((row) => row.id!).filter(Boolean)
}

const handleDelete = async (id: EntityId) => {
  try {
    await message.delConfirm()
    await AlertConfigApi.delete(id)
    message.success('删除成功')
    await getList()
  } catch {}
}

const handleBatchDelete = async () => {
  try {
    await message.delConfirm()
    await AlertConfigApi.deleteList(selectedIds.value)
    selectedIds.value = []
    message.success('删除成功')
    await getList()
  } catch {}
}

onMounted(getList)
</script>
