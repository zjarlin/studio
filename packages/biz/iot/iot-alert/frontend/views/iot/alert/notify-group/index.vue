<template>
    <AlertWorkflow v-meta="{ name: '告警中心_选择接收人' }">
        <!-- 顶层菜单：不写 parentName。挂到「物联网」(status=0) 会让整棵子树在侧栏不可见。 -->
        <ContentWrap>
            <div class="mb-10px flex items-center justify-between">
                <span class="text-14px">收件人只在这里维护一次；通知策略通过引用通知组决定谁接收告警。</span>
                <el-button v-if="$hasPermi(['POST:/iot/notify-policy/**'])" type="primary" @click="openForm()">
                    <Icon class="mr-5px" icon="ep:plus" />新增通知组
                </el-button>

            </div>
            <el-table v-loading="loading" :data="list" border>
                <el-table-column label="组名" min-width="180" prop="name" />
                <el-table-column label="说明" min-width="220" prop="description" show-overflow-tooltip />
                <el-table-column label="状态" width="90">
                    <template #default="{ row }">
                        <dict-tag :type="DICT_TYPE.COMMON_STATUS" :value="row.status" />
                    </template>
                </el-table-column>
                <el-table-column label="操作" width="220" fixed="right">
                    <template #default="{ row }">
                        <el-button link type="primary" @click="openMembers(row)">成员</el-button>
                        <el-button link type="primary" @click="openForm(row)">编辑</el-button>
                        <el-button link type="danger" @click="handleDelete(row)">删除</el-button>
                    </template>
                </el-table-column>
            </el-table>
        </ContentWrap>

        <Dialog v-model="formVisible" :title="formTitle" width="560px">
            <el-form :model="form" label-width="100px">
                <el-form-item label="组名">
                    <el-input v-model="form.name" placeholder="例如：污水车间值班组" maxlength="100" />
                </el-form-item>
                <el-form-item label="说明">
                    <el-input v-model="form.description" placeholder="选填" maxlength="200" />
                </el-form-item>
                <el-form-item label="状态">
                    <el-radio-group v-model="form.status">
                        <el-radio :label="1">启用</el-radio>
                        <el-radio :label="0">停用</el-radio>
                    </el-radio-group>
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="formVisible = false">取消</el-button>
                <el-button type="primary" :loading="loading" @click="submitGroup">确定</el-button>
            </template>
        </Dialog>

        <Dialog v-model="memberVisible" :title="memberTitle" width="860px">
            <div class="mb-10px text-13px text-gray-500">
                渠道由通知策略统一决定，成员不再单独配置渠道。手机号覆盖仅对短信渠道生效，邮箱覆盖仅对邮件渠道生效；站内信与
                WebSocket 留空即可（按用户编号送达）。
            </div>
            <el-table v-loading="memberLoading" :data="members" border size="small">
                <el-table-column label="类型" width="130">
                    <template #default="{ row }">{{ memberTypeLabel(row.memberType) }}</template>
                </el-table-column>
                <el-table-column label="成员" min-width="200">
                    <template #default="{ row }">{{ memberLabel(row) }}</template>
                </el-table-column>
                <el-table-column label="手机号覆盖" min-width="160" prop="mobileOverride" show-overflow-tooltip>
                    <template #default="{ row }">{{ row.mobileOverride || '（使用用户资料）' }}</template>
                </el-table-column>
                <el-table-column label="邮箱覆盖" min-width="180" prop="emailOverride" show-overflow-tooltip>
                    <template #default="{ row }">{{ row.emailOverride || '（使用用户资料）' }}</template>
                </el-table-column>
                <el-table-column label="操作" width="140" fixed="right">
                    <template #default="{ row }">
                        <el-button link type="primary" @click="editMember(row)">编辑</el-button>
                        <el-button link type="danger" @click="handleDeleteMember(row)">删除</el-button>
                    </template>
                </el-table-column>
            </el-table>
            <el-divider />
            <el-form :inline="true" :model="memberForm" class="-mb-15px">
                <el-form-item label="成员类型">
                    <el-select v-model="memberForm.memberType" class="!w-160px" @change="onMemberTypeChange">
                        <el-option v-for="option in MEMBER_TYPES" :key="option.value" :label="option.label"
                            :value="option.value" />
                    </el-select>
                </el-form-item>
                <el-form-item label="成员">
                    <el-select v-model="memberForm.memberId" filterable clearable class="!w-240px" :placeholder="memberForm.memberType === 'USER' ? '搜索并选择用户' : '搜索并选择指定角色'
                        ">
                        <el-option v-for="option in memberIdOptions" :key="option.id" :label="option.label"
                            :value="option.id" />
                    </el-select>
                </el-form-item>
                <el-form-item label="手机号覆盖">
                    <el-input v-model="memberForm.mobileOverride" class="!w-200px" placeholder="短信渠道；留空用用户资料" />
                </el-form-item>
                <el-form-item label="邮箱覆盖">
                    <el-input v-model="memberForm.emailOverride" class="!w-200px" placeholder="邮件渠道；留空用用户资料" />
                </el-form-item>
                <el-form-item>
                    <el-button type="primary" :loading="memberLoading" @click="submitMember">
                        {{ editingMemberId ? '保存修改' : '添加成员' }}
                    </el-button>
                    <el-button v-if="editingMemberId" @click="resetMemberForm">取消编辑</el-button>
                </el-form-item>
            </el-form>
        </Dialog>
    </AlertWorkflow>
</template>

<script setup lang="ts">
import { DICT_TYPE } from '@zjarlin/system-dict-ui/dict'
import type { EntityId } from '@zjarlin/grm-db-core'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
    MEMBER_TYPES,
    NotifyGroupService,
    type NotifyGroup,
    type NotifyGroupMember,
    type NotifyMemberType
} from '../../../../../shared/index.ts'
import { positiveDecimalIdText } from '../notify-identifiers.ts'

import { AlertWorkflow } from '@zjarlin/iot-alert-ui/alert-center'
import { ref, computed, onMounted } from 'vue'

defineOptions({ name: 'NotifyGroupPage' })

const groupService = useService(NotifyGroupService)
const message = useMessage()
const loading = ref(false)
const memberLoading = ref(false)
const list = ref<NotifyGroup[]>([])
const members = ref<NotifyGroupMember[]>([])

const userOpts = ref<Array<{ id: EntityId; nickname: string }>>([])
const roleOpts = ref<Array<{ id: EntityId; name: string; code?: string }>>([])

const formVisible = ref(false)
const form = ref<NotifyGroup>(emptyGroup())
const formTitle = computed(() => (form.value.id ? '编辑通知组' : '新增通知组'))

const memberVisible = ref(false)
const memberTitle = ref('组成员')
const currentGroup = ref<NotifyGroup | null>(null)
const editingMemberId = ref<EntityId | undefined>(undefined)
const memberForm = ref({
    memberType: 'ROLE' as NotifyMemberType,
    memberId: undefined as string | undefined,
    mobileOverride: '',
    emailOverride: ''
})

/** 按成员类型给出候选；若当前编辑值已不在候选里（历史/已删除对象），补一项保证可回显。 */
const memberIdOptions = computed(() => {
    const isUser = memberForm.value.memberType === 'USER'
    const options = isUser
        ? userOpts.value.flatMap((item) => {
            const id = positiveDecimalIdText(item.id)
            return id === undefined ? [] : [{ id, label: `${item.nickname}（#${id}）` }]
        })
        : roleOpts.value.flatMap((item) => {
            const id = positiveDecimalIdText(item.id)
            return id === undefined ? [] : [{ id, label: `${item.name}（${item.code ?? id}）` }]
        })
    const current = memberForm.value.memberId
    if (current && !options.some((option) => option.id === current)) {
        options.unshift({ id: current, label: `#${current}（历史数据，请核对）` })
    }
    return options
})

function emptyGroup(): NotifyGroup {
    return { name: '', description: '', status: 1 }
}

function memberTypeLabel(type: NotifyMemberType): string {
    return MEMBER_TYPES.find((item) => item.value === type)?.label ?? type
}

/** 表格里把成员 ID 反查为昵称/角色名，便于核对（历史数据回退显示 ID）。 */
function memberLabel(row: NotifyGroupMember): string {
    const id = positiveDecimalIdText(row.memberId)
    if (id === undefined) return '#（非法编号）'
    const pool = row.memberType === 'USER' ? userOpts.value : roleOpts.value
    const found = pool.find((item) => positiveDecimalIdText(item.id) === id)
    const name = found ? ('nickname' in found ? found.nickname : found.name) : undefined
    return name ? `${name}（#${id}）` : `#${id}`
}

async function loadList() {
    loading.value = true
    try {
        list.value = await groupService.list()
    } finally {
        loading.value = false
    }
}

async function loadMemberOptions() {
    try {
        const [users, roles] = await Promise.all([
            groupService.userOptions(),
            groupService.roleOptions()
        ])
        userOpts.value = users ?? []
        roleOpts.value = roles ?? []
    } catch {
        // 下拉加载失败不阻断成员维护，仍可编辑历史值
    }
}

function openForm(row?: NotifyGroup) {
    form.value = row ? { ...row } : emptyGroup()
    formVisible.value = true
}

async function submitGroup() {
    if (!form.value.name.trim()) {
        message.warning('请填写组名')
        return
    }
    loading.value = true
    try {
        await groupService.save({ ...form.value, name: form.value.name.trim() })
        message.success('保存成功')
        formVisible.value = false
        await loadList()
    } finally {
        loading.value = false
    }
}

async function handleDelete(row: NotifyGroup) {
    if (!row.id) return
    let confirmed = false
    try {
        await message.confirm(`确认删除「${row.name}」？引用该组的策略将收不到收件人。`)
        confirmed = true
    } catch {
        return
    }
    if (!confirmed) return
    await groupService.delete(row.id)
    message.success('删除成功')
    await loadList()
}

function resetMemberForm() {
    editingMemberId.value = undefined
    memberForm.value = {
        memberType: 'ROLE',
        memberId: undefined,
        mobileOverride: '',
        emailOverride: ''
    }
}

function onMemberTypeChange() {
    // 用户与角色 ID 空间不通用，切换类型必须清空已选，避免把角色 ID 当用户 ID 保存
    memberForm.value.memberId = undefined
}

async function openMembers(row: NotifyGroup) {
    if (!row.id) return
    currentGroup.value = row
    memberTitle.value = `组成员 - ${row.name}`
    resetMemberForm()
    memberVisible.value = true
    await Promise.all([loadMembers(), loadMemberOptions()])
}

async function loadMembers() {
    if (!currentGroup.value?.id) return
    memberLoading.value = true
    try {
        members.value = await groupService.members(currentGroup.value.id)
    } finally {
        memberLoading.value = false
    }
}

function editMember(row: NotifyGroupMember) {
    editingMemberId.value = row.id
    memberForm.value = {
        memberType: row.memberType,
        memberId: positiveDecimalIdText(row.memberId),
        mobileOverride: row.mobileOverride ?? '',
        emailOverride: row.emailOverride ?? ''
    }
}

async function submitMember() {
    const groupId = currentGroup.value?.id
    if (!groupId) return
    const memberId = memberForm.value.memberId
    if (memberId === undefined) {
        message.warning('请选择成员')
        return
    }
    memberLoading.value = true
    try {
        await groupService.saveMember({
            id: editingMemberId.value,
            groupId,
            memberType: memberForm.value.memberType,
            memberId,
            channel: null,
            mobileOverride: memberForm.value.mobileOverride.trim() || null,
            emailOverride: memberForm.value.emailOverride.trim() || null
        })
        message.success('保存成功')
        resetMemberForm()
        await loadMembers()
    } finally {
        memberLoading.value = false
    }
}

async function handleDeleteMember(row: NotifyGroupMember) {
    if (!row.id) return
    let confirmed = false
    try {
        await message.confirm(`确认移除成员 ${memberLabel(row)}？`)
        confirmed = true
    } catch {
        return
    }
    if (!confirmed) return
    await groupService.deleteMember(row.id)
    message.success('已移除')
    await loadMembers()
}

onMounted(loadList)
</script>
