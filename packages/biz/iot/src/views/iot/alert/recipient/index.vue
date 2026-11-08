<template>
  <ContentWrap
    v-meta:id="'iot-alert-recipient'"
    v-meta="{ page: true, name: '告警接收人', path: '/iot/alert/recipient', parent: '/iot', group: '物联网', componentName: 'IotAlertRecipient' }">
    <div class="flex justify-between items-center">
      <strong class="iot-alert-recipient__title">告警接收人</strong>
      <el-form class="-mb-15px" :inline="true">
        <el-form-item>
          <el-button type="primary" @click="openForm('create')">
            <Icon class="mr-5px" icon="ep:plus" />新增接收人
          </el-button>
          <el-button
            :disabled="checkedIds.length === 0"
            plain
            type="danger"
            @click="handleBatchDelete"
          >
            <Icon class="mr-5px" icon="ep:delete" />批量删除
          </el-button>
        </el-form-item>
      </el-form>
    </div>
  </ContentWrap>

  <ContentWrap>
    <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px">
      <el-form-item label="姓名" prop="name">
        <el-input
          v-model="queryParams.name"
          class="!w-180px"
          clearable
          placeholder="请输入姓名"
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item label="手机号码" prop="mobile">
        <el-input
          v-model="queryParams.mobile"
          class="!w-180px"
          clearable
          placeholder="请输入手机号码"
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item label="邮箱地址" prop="email">
        <el-input
          v-model="queryParams.email"
          class="!w-180px"
          clearable
          placeholder="请输入邮箱地址"
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item label="状态" prop="status">
        <el-select v-model="queryParams.status" class="!w-120px" clearable placeholder="全部">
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
          <Icon class="mr-5px" icon="ep:search" />查询
        </el-button>
        <el-button @click="resetQuery">
          <Icon class="mr-5px" icon="ep:refresh" />重置
        </el-button>
      </el-form-item>
    </el-form>
  </ContentWrap>

  <ContentWrap>
    <el-table
      v-loading="loading"
      :data="list"
      border
      row-key="id"
      stripe
      @selection-change="handleSelectionChange"
    >
      <el-table-column type="selection" width="50" />
      <el-table-column label="姓名" min-width="140" prop="name" />
      <el-table-column label="手机号码" min-width="140" prop="mobile">
        <template #default="{ row }">{{ row.mobile || '-' }}</template>
      </el-table-column>
      <el-table-column label="邮箱地址" min-width="200" prop="email">
        <template #default="{ row }">{{ row.email || '-' }}</template>
      </el-table-column>
      <el-table-column label="状态" width="90" prop="status">
        <template #default="{ row }">
          <dict-tag :type="DICT_TYPE.COMMON_STATUS" :value="row.status" />
        </template>
      </el-table-column>
      <el-table-column label="创建时间" prop="createTime" width="180">
        <template #default="{ row }">
          {{ row.createTime ? formatTime(row.createTime, 'yyyy-MM-dd HH:mm:ss') : '-' }}
        </template>
      </el-table-column>
      <el-table-column fixed="right" label="操作" width="140">
        <template #default="{ row }">
          <el-button link size="small" type="primary" @click="openForm('update', row)">编辑</el-button>
          <el-button link size="small" type="danger" @click="handleDelete(row.id)">删除</el-button>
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

  <DrawerForm ref="formRef" @success="getList" />
</template>

<script setup lang="ts">
import { PushRecipientApi } from '@iot/api/iot/push-recipient'
import type { PushRecipient } from '@iot/api/iot/push-recipient'
import type { EntityId } from '@iot/api/iot/rule/scene'
import { DICT_TYPE, getIntDictOptions } from '@ui-kit/host'
import { formatTime } from '@ui-kit/utils/format-time'
import DrawerForm from './RecipientForm.vue'

// 告警接收人是 IoT 域能力，不是某个应用的私有页面：studio/packages/biz/iot 是唯一实现，
// 各应用只保留一个薄壳转调本页，避免同一张表在两个仓库各写一遍。
defineOptions({ name: 'IotAlertRecipient' })

const message = useMessage()
const loading = ref(true)
const list = ref<PushRecipient[]>([])
const total = ref(0)
const checkedIds = ref<EntityId[]>([])
const queryFormRef = ref()
const formRef = ref()
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  name: undefined as string | undefined,
  mobile: undefined as string | undefined,
  email: undefined as string | undefined,
  status: undefined as number | undefined
})

const getList = async () => {
  loading.value = true
  try {
    const page = await PushRecipientApi.getPage(queryParams)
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

const openForm = (type: 'create' | 'update', row?: PushRecipient) => {
  formRef.value?.open(type, row)
}

const handleSelectionChange = (rows: PushRecipient[]) => {
  checkedIds.value = rows.map((row) => row.id!).filter(Boolean)
}

const handleDelete = async (id: EntityId) => {
  try {
    await message.delConfirm()
    await PushRecipientApi.delete(id)
    message.success('删除成功')
    await getList()
  } catch {}
}

const handleBatchDelete = async () => {
  if (checkedIds.value.length === 0) return
  try {
    await message.delConfirm()
    await PushRecipientApi.deleteList(checkedIds.value)
    checkedIds.value = []
    message.success('删除成功')
    await getList()
  } catch {}
}

onMounted(getList)
</script>

<style scoped>
.iot-alert-recipient__title {
  font-size: 16px;
  padding-left: 8px;
  border-left: 3px solid var(--el-text-color-primary);
}
</style>
