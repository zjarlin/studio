<template>
    <AlertWorkflow
        v-meta="{
            parentName: '告警中心',
            path: '/iot/rule/engine',
            name: '场景联动',
        }">
        <ContentWrap>
            <UiForm ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px">
                <UiFormItem label="规则名称" prop="keyword">
                    <UiInput v-model="queryParams.keyword" class="!w-240px" clearable placeholder="请输入规则名称或编码"
                        @keyup.enter="handleQuery" />
                </UiFormItem>
                <UiFormItem label="规则状态" prop="status">
                    <UiSelect v-model="queryParams.status" class="!w-180px" clearable placeholder="请选择状态">
                        <UiOption v-for="item in statusOptions" :key="item.value" :label="item.label"
                            :value="item.value" />
                    </UiSelect>
                </UiFormItem>
                <UiFormItem>
                    <UiButton type="primary" @click="handleQuery">
                        <Icon class="mr-5px" icon="ep:search" />查询
                    </UiButton>
                    <UiButton @click="resetQuery">
                        <Icon class="mr-5px" icon="ep:refresh" />重置
                    </UiButton>
                    <UiButton type="primary" @click="openForm('create')">
                        <Icon class="mr-5px" icon="ep:plus" />新增规则
                    </UiButton>
                </UiFormItem>
            </UiForm>
        </ContentWrap>
        <ContentWrap>
            <UiTable v-loading="loading" :data="list" row-key="id" stripe>
                <UiTableColumn label="规则" min-width="260">
                    <template #default="{ row }">
                        <div class="font-500">{{ row.name }}</div>
                        <div class="mt-4px text-12px text-gray-500">{{ row.ruleCode }}</div>
                        <div v-if="row.description" class="mt-3px text-12px text-gray-500">
                            {{ row.description }}
                        </div>
                    </template>
                </UiTableColumn>
                <UiTableColumn label="状态" width="110">
                    <template #default="{ row }">
                        <UiTag :type="statusMeta(row.status).type" effect="plain">{{
                            statusMeta(row.status).label
                        }}</UiTag>
                    </template>
                </UiTableColumn>
                <UiTableColumn label="触发条件" min-width="300">
                    <template #default="{ row }">
                        <div class="font-500">{{ conditionSummary(row.dsl) }}</div>
                        <div class="mt-4px text-12px text-gray-500">{{ actionSummary(row.dsl) }}</div>
                    </template>
                </UiTableColumn>
                <UiTableColumn label="版本" width="90">
                    <template #default="{ row }">
                        <div>草稿 v{{ row.version }}</div>
                        <div v-if="row.publishedVersion" class="text-12px text-gray-500">
                            发布 v{{ row.publishedVersion }}
                        </div>
                    </template>
                </UiTableColumn>
                <UiTableColumn label="更新时间" prop="updateTime" width="180">
                    <template #default="{ row }">{{
                        formatTime(row.updateTime, 'yyyy-MM-dd HH:mm:ss')
                    }}</template>
                </UiTableColumn>
                <UiTableColumn fixed="right" label="操作" width="370">
                    <template #default="{ row }">
                        <UiButton link type="primary" @click="openForm('update', row.id)">编辑</UiButton>
                        <UiButton v-if="row.status === 'PUBLISHED'" link type="warning"
                            @click="handleToggle(row, false)">
                            停用
                        </UiButton>
                        <UiButton v-if="row.status === 'DISABLED'" link type="success"
                            @click="handleToggle(row, true)">
                            启用
                        </UiButton>
                        <UiButton v-if="row.publishedVersion" link type="primary"
                            :disabled="!row.dsl?.triggerModes?.includes('MANUAL')" :loading="runningRuleId === row.id"
                            title="按已发布版本立即执行一次；需勾选手动模式" @click="handleRun(row)">
                            立即执行
                        </UiButton>
                        <UiButton link type="info" @click="openEvidence(row)">运行证据</UiButton>
                        <UiButton link type="danger" @click="handleDelete(row.id)">删除</UiButton>
                    </template>
                </UiTableColumn>
            </UiTable>
            <Pagination v-model:limit="queryParams.pageSize" v-model:page="queryParams.pageNo" :total="total"
                @pagination="getList" />
        </ContentWrap>
        <RuleEngineForm ref="formRef" @success="getList" />
        <Drawer v-model="evidenceVisible" title="规则运行证据" size="72%">
            <UiTable v-loading="evidenceLoading" :data="executions" row-key="id">
                <UiTableColumn label="评估时间" width="180">
                    <template #default="{ row }">{{
                        formatTime(row.evaluatedAt, 'yyyy-MM-dd HH:mm:ss')
                    }}</template>
                </UiTableColumn>
                <UiTableColumn prop="rootObjectName" label="业务对象" min-width="180" />
                <UiTableColumn label="结果" width="90">
                    <template #default="{ row }">
                        <UiTag :type="row.matched ? 'success' : 'info'">{{
                            row.matched ? '命中' : '未命中'
                        }}</UiTag>
                    </template>
                </UiTableColumn>
                <UiTableColumn label="判断依据" min-width="300">
                    <template #default="{ row }">{{ row.evidence?.[0]?.reason ?? '-' }}</template>
                </UiTableColumn>
                <UiTableColumn label="动作" min-width="220">
                    <template #default="{ row }">
                        <div v-for="action in row.actionResults" :key="action.actionId" class="mb-3px">
                            <div>{{ action.action }} · {{ action.state }}</div>
                            <div v-if="action.message" class="text-gray-500 text-xs">{{ action.message }}</div>
                        </div>
                        <span v-if="!row.actionResults.length" class="text-gray-500">无</span>
                    </template>
                </UiTableColumn>
                <UiTableColumn label="耗时" width="100">
                    <template #default="{ row }">{{ row.durationMillis }} ms</template>
                </UiTableColumn>
            </UiTable>
        </Drawer>
    </AlertWorkflow>
</template>
<script setup lang="ts">
import { UiForm, UiFormItem, UiInput, UiSelect, UiOption, UiButton, UiTable, UiTableColumn, UiTag } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
    RuleEngineService,
    type EntityId,
    type RuleDraft,
    type RuleExecution,
    type RuleLifecycleState,
    type StatusTagType
} from '../../../../../shared/index.ts'
import { formatTime } from '@zjarlin/ui-foundation/time/format-time'
import RuleEngineForm from './RuleEngineForm.vue'
import type { Expression } from './types.ts'
import { AlertWorkflow } from '@zjarlin/iot-alert-ui/alert-center'
import { ref, reactive, onMounted } from 'vue'
defineOptions({ name: 'IoTGeneralRuleEngine' })
const engineService = useService(RuleEngineService)
const message = useMessage()
const loading = ref(false)
const list = ref<RuleDraft[]>([])
const total = ref(0)
const queryFormRef = ref()
const formRef = ref()
const evidenceVisible = ref(false)
const evidenceLoading = ref(false)
// `EntityId`（number | string）：草稿 id 由后端给，可能是数字也可能是字符串。
// 写成 `ref<string>()` 时 `runningRuleId.value = row.id` 就报「EntityId 不能赋给 string」，
// 与 `RuleEngineForm.vue` 里 `currentId` 同一处根因。
const runningRuleId = ref<EntityId>()
const executions = ref<RuleExecution[]>([])
const queryParams = reactive({
    pageNo: 1,
    pageSize: 10,
    keyword: undefined as string | undefined,
    status: undefined as RuleLifecycleState | undefined
})
const statusOptions = [
    { label: '草稿', value: 'DRAFT' },
    { label: '已校验', value: 'VALIDATED' },
    { label: '已发布', value: 'PUBLISHED' },
    { label: '已停用', value: 'DISABLED' }
]
const statusMeta = (status: RuleLifecycleState): { label: string; type: StatusTagType } =>
    (
        ({
            DRAFT: { label: '草稿', type: 'info' },
            VALIDATED: { label: '已校验', type: 'primary' },
            PUBLISHED: { label: '已发布', type: 'success' },
            DISABLED: { label: '已停用', type: 'warning' },
            ARCHIVED: { label: '已归档', type: 'info' }
        }) as Record<RuleLifecycleState, { label: string; type: StatusTagType }>
    )[status] ?? {
        label: status,
        type: 'info'
    }
const missingField = (expr: Expression): boolean =>
    expr.type === 'GROUP' ? Boolean(expr.children?.some(missingField)) : !expr.left?.trim()
const needsField = (dsl: RuleDraft['dsl']) =>
    dsl.when.type === 'CONDITION' && missingField(dsl.when.predicate)
const conditionSummary = (dsl: RuleDraft['dsl']) => {
    if (needsField(dsl)) return '触发条件未完成：请选择采集属性'
    if (dsl.when.type === 'AGGREGATE') {
        return `${dsl.when.source} · ${dsl.when.window?.duration ?? '-'} · ${dsl.when.having?.metric ?? '-'} ${dsl.when.having?.operator ?? ''} ${dsl.when.having?.value ?? ''}`
    }
    return `${dsl.when.source} · ${dsl.when.predicate.children?.length ?? 1} 个条件`
}
const actionSummary = (dsl: RuleDraft['dsl']) => dsl.then.map((item) => item.action).join(' → ')
const getList = async () => {
    loading.value = true
    try {
        const page = await engineService.page(queryParams)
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
const openForm = (type: 'create' | 'update', id?: string) => formRef.value?.open(type, id)
const handleToggle = async (row: RuleDraft, enable: boolean) => {
    if (enable) await engineService.enable(row.id)
    else await engineService.disable(row.id)
    message.success(enable ? '规则已启用' : '规则已停用')
    await getList()
}
const handleRun = async (row: RuleDraft) => {
    runningRuleId.value = row.id
    try {
        const versions = await engineService.versions(row.id)
        const published =
            row.publishedVersion === undefined
                ? versions[0]
                : versions.find((item) => item.version === row.publishedVersion)
        if (!published) {
            message.error('未找到已发布版本，请先发布规则')
            return
        }
        const result = await engineService.run({ versionId: published.id, mode: 'MANUAL', limit: 50 })
        const matched = result.executions.filter((item) => item.matched).length
        message.success(
            `执行完成：评估 ${result.executions.length} 个对象，命中 ${matched} 个，新增告警 ${result.alarmsCreated} 条，自动恢复 ${result.alarmsRecovered ?? 0} 条`
        )
        await openEvidence(row)
    } catch (error) {
        message.error(error instanceof Error ? error.message : '规则执行失败')
    } finally {
        runningRuleId.value = undefined
    }
}
const openEvidence = async (row: RuleDraft) => {
    evidenceVisible.value = true
    evidenceLoading.value = true
    try {
        executions.value = await engineService.executions(row.id, 100)
    } finally {
        evidenceLoading.value = false
    }
}
const handleDelete = async (id: string) => {
    try {
        await message.delConfirm()
        await engineService.delete(id)
        message.success('删除成功')
        await getList()
    } catch { }
}
onMounted(getList)
</script>
