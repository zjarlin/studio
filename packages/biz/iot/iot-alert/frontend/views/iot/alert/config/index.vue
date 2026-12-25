<template>
    <ContentWrap v-meta="{ parentName: '告警管理', name: '告警配置' }">
        <UiForm ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px">
            <UiFormItem label="配置名称" prop="name">
                <UiInput v-model="queryParams.name" class="!w-240px" clearable placeholder="请输入配置名称"
                    @keyup.enter="handleQuery" />
            </UiFormItem>
            <UiFormItem label="配置状态" prop="status">
                <UiSelect v-model="queryParams.status" class="!w-180px" clearable placeholder="请选择状态">
                    <UiOption v-for="dict in getIntDictOptions(DICT_TYPE.COMMON_STATUS)" :key="dict.value"
                        :label="dict.label" :value="dict.value" />
                </UiSelect>
            </UiFormItem>
            <UiFormItem label="创建时间" prop="createTime">
                <UiDatePicker v-model="queryParams.createTime" class="!w-360px" end-placeholder="结束时间"
                    start-placeholder="开始时间" type="datetimerange" value-format="YYYY-MM-DD HH:mm:ss" />
            </UiFormItem>
            <UiFormItem>
                <UiButton type="primary" @click="handleQuery">
                    <Icon class="mr-5px" icon="ep:search" />查询
                </UiButton>
                <UiButton @click="resetQuery">
                    <Icon class="mr-5px" icon="ep:refresh" />重置
                </UiButton>
                <UiButton v-if="$hasPermi(['POST:/iot/alert-config/**'])" type="primary" @click="openForm('create')">
                    <Icon class="mr-5px" icon="ep:plus" />新增配置
                </UiButton>
                <UiButton v-if="$hasPermi(['DELETE:/iot/alert-config/**'])" :disabled="selectedIds.length === 0"
                    type="danger" @click="handleBatchDelete">
                    <Icon class="mr-5px" icon="ep:delete" />批量删除
                </UiButton>
            </UiFormItem>
        </UiForm>
    </ContentWrap>
    <ContentWrap>
        <UiTable v-loading="loading" :data="list" row-key="id" stripe @selection-change="handleSelectionChange">
            <UiTableColumn type="selection" width="50" />
            <UiTableColumn label="配置名称" min-width="170" prop="name">
                <template #default="{ row }">
                    <div class="font-500">{{ row.name }}</div>
                    <div v-if="row.description" class="mt-3px text-12px text-gray-500">
                        {{ row.description }}
                    </div>
                </template>
            </UiTableColumn>
            <UiTableColumn label="告警级别" prop="level" width="110">
                <template #default="{ row }">
                    <dict-tag :type="DICT_TYPE.IOT_ALERT_LEVEL" :value="row.level" />
                </template>
            </UiTableColumn>
            <UiTableColumn label="状态" prop="status" width="90">
                <template #default="{ row }">
                    <dict-tag :type="DICT_TYPE.COMMON_STATUS" :value="row.status" />
                </template>
            </UiTableColumn>
            <UiTableColumn label="关联规则" min-width="180">
                <template #default="{ row }">
                    <UiTag v-for="ruleId in row.sceneRuleIds ?? []" :key="ruleId" class="mr-4px mb-4px" effect="plain"
                        size="small">
                        {{ ruleNames[ruleId] ?? ruleId }}
                    </UiTag>
                    <span v-if="(row.sceneRuleIds ?? []).length === 0">-</span>
                </template>
            </UiTableColumn>
            <UiTableColumn label="接收方式" min-width="150">
                <template #default="{ row }">
                    <dict-tag v-for="receiveType in row.receiveTypes" :key="receiveType"
                        :type="DICT_TYPE.IOT_ALERT_RECEIVE_TYPE" :value="receiveType" class="mr-4px" />
                </template>
            </UiTableColumn>
            <UiTableColumn label="接收人" min-width="180">
                <template #default="{ row }">
                    <span>{{ receiverNames(row) || '-' }}</span>
                </template>
            </UiTableColumn>
            <UiTableColumn label="创建时间" prop="createTime" width="180">
                <template #default="{ row }">
                    {{ row.createTime ? formatTime(row.createTime, 'yyyy-MM-dd HH:mm:ss') : '-' }}
                </template>
            </UiTableColumn>
            <UiTableColumn fixed="right" label="操作" width="120">
                <template #default="{ row }">
                    <UiButton v-if="$hasPermi(['PUT:/iot/alert-config/**'])" link type="primary"
                        @click="openForm('update', row.id)">编辑</UiButton>
                    <UiButton v-if="$hasPermi(['DELETE:/iot/alert-config/**'])" link type="danger"
                        @click="handleDelete(row.id)">删除</UiButton>
                </template>
            </UiTableColumn>
        </UiTable>
        <Pagination v-model:limit="queryParams.pageSize" v-model:page="queryParams.pageNo" :total="total"
            @pagination="getList" />
    </ContentWrap>
    <AlertConfigForm ref="formRef" @success="getList" />
</template>
<script setup lang="ts">
import { UiForm, UiFormItem, UiInput, UiSelect, UiOption, UiDatePicker, UiButton, UiTable, UiTableColumn, UiTag } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
    AlertConfigService,
    RuleOptionService,
    SceneRuleService,
    formatRuleLabel,
    type AlertConfig,
    type SceneRule
} from '../../../../../shared/index.ts'
import type { EntityId } from '@zjarlin/grm-db-core'
import { DICT_TYPE, getIntDictOptions } from '@zjarlin/system-dict-ui/dict'
import { formatTime } from '@zjarlin/ui-foundation/time/format-time'
import AlertConfigForm from './AlertConfigForm.vue'
defineOptions({ name: 'IotAlertConfig' })
const configService = useService(AlertConfigService)
const ruleOptionService = useService(RuleOptionService)
const sceneRuleService = useService(SceneRuleService)
const message = useMessage()
const loading = ref(false)
const list = ref<AlertConfig[]>([])
const total = ref(0)
const selectedIds = ref<EntityId[]>([])
const ruleNames = ref<Record<string, string>>({})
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
// 规则引擎接口单次最多返回 100 条；先把列表里的编号逐条按 id 解析，
// 仍查不到的再从旧场景联动表补名称，查不到才显示编号。
const loadRuleNames = async () => {
    const ruleIds = [...new Set(list.value.flatMap((row) => row.sceneRuleIds ?? []).map(String))]
    if (ruleIds.length === 0) {
        ruleNames.value = {}
        return
    }
    const [rules, resolved, legacyRules] = await Promise.all([
        ruleOptionService.list(),
        ruleOptionService.resolve(ruleIds),
        // 同上：`.catch(() => [])` 是 `never[]`，与另外两路的 `SceneRule[]` 合流后整组变 `never[]`。
        sceneRuleService.simpleList().catch((): SceneRule[] => [])
    ])
    ruleNames.value = {
        ...Object.fromEntries(
            legacyRules
                .filter((rule) => Boolean(rule.id))
                .map((rule) => [String(rule.id), rule.name])
        ),
        ...Object.fromEntries(
            Object.entries(resolved).map(([id, rule]) => [id, formatRuleLabel(rule)])
        ),
        ...Object.fromEntries(rules.map((rule) => [String(rule.id), formatRuleLabel(rule)]))
    }
}
const getList = async () => {
    loading.value = true
    try {
        const page = await configService.getPage(queryParams)
        list.value = page.list
        total.value = page.total
    } finally {
        loading.value = false
    }
    await loadRuleNames()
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
        await configService.delete(id)
        message.success('删除成功')
        await getList()
    } catch { }
}
const handleBatchDelete = async () => {
    try {
        await message.delConfirm()
        await configService.deleteList(selectedIds.value)
        selectedIds.value = []
        message.success('删除成功')
        await getList()
    } catch { }
}
onMounted(getList)
</script>
