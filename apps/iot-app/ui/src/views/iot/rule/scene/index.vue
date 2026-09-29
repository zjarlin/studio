<template>
  <ContentWrap>
    <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px">
      <el-form-item label="规则名称" prop="name">
        <el-input
          v-model="queryParams.name"
          class="!w-240px"
          clearable
          placeholder="请输入规则名称"
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item label="规则状态" prop="status">
        <el-select v-model="queryParams.status" class="!w-180px" clearable placeholder="请选择状态">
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
        <el-button @click="resetQuery"> <Icon class="mr-5px" icon="ep:refresh" />重置 </el-button>
        <el-button
          v-hasPermi="['POST:/iot/scene-rule/**']"
          type="primary"
          @click="openForm('create')"
        >
          <Icon class="mr-5px" icon="ep:plus" />新增规则
        </el-button>
        <el-button
          v-hasPermi="['DELETE:/iot/scene-rule/**']"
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
      <el-table-column label="规则名称" min-width="180" prop="name">
        <template #default="{ row }">
          <div class="font-500">{{ row.name }}</div>
          <div v-if="row.description" class="mt-3px text-12px text-gray-500">
            {{ row.description }}
          </div>
        </template>
      </el-table-column>
      <el-table-column label="状态" prop="status" width="90">
        <template #default="{ row }">
          <dict-tag :type="DICT_TYPE.COMMON_STATUS" :value="row.status" />
        </template>
      </el-table-column>
      <el-table-column label="触发条件" min-width="210">
        <template #default="{ row }">
          <div v-for="(trigger, index) in row.triggers" :key="index" class="mb-4px last:mb-0">
            <el-tag effect="plain" size="small">{{ triggerText(trigger) }}</el-tag>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="执行动作" min-width="210">
        <template #default="{ row }">
          <div v-for="(action, index) in row.actions" :key="index" class="mb-4px last:mb-0">
            <el-tag effect="plain" size="small" type="success">{{ actionText(action) }}</el-tag>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="最近触发" prop="lastTriggerTime" width="180">
        <template #default="{ row }">
          {{ row.lastTriggerTime ? formatTime(row.lastTriggerTime, 'yyyy-MM-dd HH:mm:ss') : '-' }}
        </template>
      </el-table-column>
      <el-table-column label="创建时间" prop="createTime" width="180">
        <template #default="{ row }">
          {{ row.createTime ? formatTime(row.createTime, 'yyyy-MM-dd HH:mm:ss') : '-' }}
        </template>
      </el-table-column>
      <el-table-column fixed="right" label="操作" width="190">
        <template #default="{ row }">
          <el-button
            v-hasPermi="['PUT:/iot/scene-rule/**']"
            link
            type="primary"
            @click="openForm('update', row.id)"
            >编辑</el-button
          >
          <el-button
            v-hasPermi="['PUT:/iot/scene-rule/**']"
            link
            :type="row.status === 0 ? 'warning' : 'success'"
            @click="toggleStatus(row)"
            >{{ row.status === 0 ? '停用' : '启用' }}</el-button
          >
          <el-button
            v-hasPermi="['DELETE:/iot/scene-rule/**']"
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

  <RuleSceneForm ref="formRef" @success="getList" />
</template>

<script setup lang="ts">
import { SceneRuleApi } from '@/api/iot/rule/scene'
import type { EntityId, SceneRule, SceneRuleAction, SceneRuleTrigger } from '@/api/iot/rule/scene'
import { DICT_TYPE, getIntDictOptions } from '@/utils/dict'
import { formatTime } from '@/utils'
import RuleSceneForm from './RuleSceneForm.vue'

defineOptions({ name: 'IoTSceneRule' })

const message = useMessage()
const loading = ref(false)
const list = ref<SceneRule[]>([])
const total = ref(0)
const selectedIds = ref<EntityId[]>([])
const queryFormRef = ref()
const formRef = ref()
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  name: undefined as string | undefined,
  status: undefined as number | undefined
})

const triggerText = (trigger: SceneRuleTrigger) => {
  const scope = trigger.deviceId ? `设备 ${trigger.deviceId}` : `产品 ${trigger.productId ?? '-'}`
  return `${scope} · ${trigger.identifier ?? '-'} ${trigger.operator ?? ''} ${trigger.value ?? ''}`.trim()
}

const actionText = (action: SceneRuleAction) => {
  const scope = action.deviceId ? `设备 ${action.deviceId}` : `产品 ${action.productId ?? '-'}`
  return `${scope} · ${action.identifier ?? '-'}`
}

const getList = async () => {
  loading.value = true
  try {
    const page = await SceneRuleApi.getPage(queryParams)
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

const handleSelectionChange = (rows: SceneRule[]) => {
  selectedIds.value = rows.map((row) => row.id!).filter(Boolean)
}

const handleDelete = async (id: EntityId) => {
  try {
    await message.delConfirm()
    await SceneRuleApi.delete(id)
    message.success('删除成功')
    await getList()
  } catch {}
}

const handleBatchDelete = async () => {
  try {
    await message.delConfirm()
    await SceneRuleApi.deleteList(selectedIds.value)
    selectedIds.value = []
    message.success('删除成功')
    await getList()
  } catch {}
}

const toggleStatus = async (row: SceneRule) => {
  await SceneRuleApi.update({ ...row, status: row.status === 0 ? 1 : 0 })
  message.success('状态已更新')
  await getList()
}

onMounted(getList)
</script>
