<template>
    <AlertWorkflow v-meta="{ name: '告警中心_设置通知策略' }">
        <!-- 顶层菜单：不写 parentName。挂到「物联网」(status=0) 会让整棵子树在侧栏不可见。 -->
        <ContentWrap>
            <div class="mb-10px flex items-center justify-between">
                <span class="text-14px">
                    收件人、渠道与模板只在此配置一次；检测规则与自动化不再重复设置。
                </span>
                <el-button v-if="$hasPermi(['POST:/iot/notify-policy/**'])" type="primary" @click="openForm()">
                    <Icon class="mr-5px" icon="ep:plus" />新增策略
                </el-button>
            </div>
            <el-table v-loading="loading" :data="list" border>
                <el-table-column label="策略名称" min-width="160" prop="name" />
                <el-table-column label="状态" width="90">
                    <template #default="{ row }">
                        <dict-tag :type="DICT_TYPE.COMMON_STATUS" :value="row.status" />
                    </template>
                </el-table-column>
                <el-table-column label="匹配条件" min-width="180">
                    <template #default="{ row }">
                        {{ formatConditions(row.matchConditions) }}
                    </template>
                </el-table-column>
                <el-table-column label="渠道组合" min-width="220">
                    <template #default="{ row }">
                        <el-tag v-for="c in row.channels" :key="`${c.level}-${c.channel}`" class="mr-4px" size="small">
                            {{ levelLabel(c.level) }} → {{ channelLabel(c.channel) }}
                        </el-tag>
                    </template>
                </el-table-column>
                <el-table-column label="重复间隔(秒)" width="120" prop="repeatIntervalSeconds" />
                <el-table-column label="操作" width="180" fixed="right">
                    <template #default="{ row }">
                        <el-button link type="primary" @click="openForm(row)">编辑</el-button>
                        <el-button link type="primary" @click="openPreview(row)">预览</el-button>
                        <el-button link type="danger" @click="handleDelete(row)">删除</el-button>
                    </template>
                </el-table-column>
            </el-table>
        </ContentWrap>

        <ContentWrap class="mt-10px">
            <div class="mb-10px flex items-center justify-between">
                <span class="text-14px">静默窗口（计划维护期间抑制通知，不改变告警状态）</span>
                <el-button v-if="$hasPermi(['POST:/iot/notify-policy/**'])" type="primary" @click="openSilence()">
                    <Icon class="mr-5px" icon="ep:plus" />新增静默
                </el-button>
            </div>
            <el-table :data="silences" border>
                <el-table-column label="原因" min-width="160" prop="reason" />
                <el-table-column label="匹配规则" min-width="180">
                    <template #default="{ row }">{{ formatMatcher(row.matcher) }}</template>
                </el-table-column>
                <el-table-column label="开始" min-width="180">
                    <template #default="{ row }">{{ silenceTimeText(row.startsAt) }}</template>
                </el-table-column>
                <el-table-column label="结束" min-width="180">
                    <template #default="{ row }">{{ silenceTimeText(row.endsAt) }}</template>
                </el-table-column>
                <el-table-column label="状态" width="90">
                    <template #default="{ row }">
                        <el-tag :type="row.status === 1 ? 'success' : 'info'" size="small">
                            {{ row.status === 1 ? '生效' : '已撤销' }}
                        </el-tag>
                    </template>
                </el-table-column>
                <el-table-column label="操作" width="140" fixed="right">
                    <template #default="{ row }">
                        <el-button v-if="row.status === 1" link type="primary"
                            @click="openSilence(row)">编辑静默</el-button>
                        <el-button v-if="row.status === 1" link type="danger" @click="handleRevoke(row)">撤销</el-button>
                    </template>
                </el-table-column>
            </el-table>
        </ContentWrap>

        <Dialog v-model="formVisible" :title="formTitle" width="760px">
            <el-form ref="formRef" :model="form" :rules="rules" label-width="120px">
                <el-form-item label="策略名称" prop="name">
                    <el-input v-model="form.name" placeholder="例如：污水车间-夜间告警" />
                </el-form-item>
                <el-form-item label="状态" prop="status">
                    <el-radio-group v-model="form.status">
                        <el-radio :label="1">启用</el-radio>
                        <el-radio :label="0">停用</el-radio>
                    </el-radio-group>
                </el-form-item>
                <el-form-item label="匹配规则编码">
                    <el-select v-model="selectedRuleCodes" multiple filterable allow-create default-first-option
                        class="!w-full" placeholder="留空表示匹配所有规则；可搜索选择或直接输入编码">
                        <el-option v-for="opt in ruleCodeOptions" :key="opt.ruleCode"
                            :label="`${opt.name}（${opt.ruleCode}）`" :value="opt.ruleCode" />
                    </el-select>
                </el-form-item>
                <el-form-item label="通知组">
                    <el-select v-model="selectedGroupIds" multiple filterable class="!w-full"
                        placeholder="留空表示不按组过滤；接收人来自所选通知组成员">
                        <el-option v-for="opt in groupIdOptions" :key="opt.id" :label="opt.name" :value="opt.id" />
                    </el-select>
                </el-form-item>
                <el-form-item label="重复间隔(秒)">
                    <el-input-number v-model="repeatInterval" :min="0" :max="86400" controls-position="right" />
                    <span class="ml-8px text-12px text-gray-500">0 或不填表示告警期间不重复提醒</span>
                </el-form-item>
                <el-form-item label="渠道组合">
                    <div v-for="(channel, index) in form.channels" :key="index"
                        class="mb-8px flex items-center gap-8px">
                        <el-select v-model="channel.level" class="!w-140px" placeholder="告警级别">
                            <el-option v-for="lv in ALERT_LEVELS" :key="lv.value" :label="lv.label" :value="lv.value" />
                        </el-select>
                        <el-select v-model="channel.channel" class="!w-160px" placeholder="渠道"
                            @change="onChannelChange(channel)">
                            <el-option v-for="c in NOTIFY_CHANNELS" :key="c.value" :label="c.label" :value="c.value" />
                        </el-select>
                        <el-select :model-value="channel.templateCode || ''" filterable clearable allow-create
                            default-first-option class="!w-200px" :placeholder="channel.channel === 4
                                    ? 'WebSocket 无需模板'
                                    : `选择${channelLabel(channel.channel)}模板`
                                " :disabled="channel.channel === 4" @update:model-value="channel.templateCode = $event || null">
                            <el-option v-for="t in templateOptionsFor(channel)" :key="t.value" :label="t.label"
                                :value="t.value" />
                        </el-select>
                        <el-button text type="danger" @click="form.channels.splice(index, 1)">
                            <Icon icon="ep:delete" />
                        </el-button>
                    </div>
                    <el-button plain type="primary" @click="addChannel">
                        <Icon class="mr-4px" icon="ep:plus" />添加渠道
                    </el-button>
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="formVisible = false">取消</el-button>
                <el-button :loading="loading" type="primary" @click="submit">确定</el-button>
            </template>
        </Dialog>

        <Dialog v-model="previewVisible" title="投递预览" width="760px">
            <div class="mb-12px text-12px text-gray-500">
                用一条模拟事件跑一遍策略解析，只展示会命中哪些渠道、收件人和消息内容，不发送真实通知、不写投递回执。级别需与渠道组合里的级别一致；无结果时检查策略是否启用、规则编码是否匹配、通知组是否有成员。
            </div>
            <el-form :inline="true" :model="preview">
                <el-form-item label="事件 ID">
                    <el-input v-model="preview.eventId" class="!w-200px" />
                </el-form-item>
                <el-form-item label="级别">
                    <el-select v-model="preview.level" class="!w-160px">
                        <el-option v-for="lv in ALERT_LEVELS" :key="lv.value" :label="lv.label" :value="lv.value" />
                    </el-select>
                </el-form-item>
                <el-form-item label="规则编码">
                    <el-input v-model="preview.ruleCode" class="!w-160px" placeholder="留空表示不限规则" />
                </el-form-item>
                <el-form-item>
                    <el-button type="primary" @click="runPreview">解析</el-button>
                </el-form-item>
            </el-form>
            <el-alert v-if="previewResult?.suppressed" :title="previewResult.reason || '通知被抑制'" type="warning" />
            <el-table v-else :data="previewResult?.plans || []" border
                empty-text="没有命中任何投递计划：检查策略是否启用、规则编码与级别是否匹配、通知组是否有成员">
                <el-table-column label="渠道" prop="channel">
                    <template #default="{ row }">{{ channelLabel(row.channel) }}</template>
                </el-table-column>
                <el-table-column label="收件人" prop="recipient" />
                <el-table-column label="消息" min-width="260" prop="message" />
                <el-table-column label="策略 ID" prop="policyId" />
            </el-table>
        </Dialog>

        <Dialog v-model="silenceVisible" :title="silenceTitle" width="620px">
            <el-form :model="silence" label-width="100px">
                <el-form-item label="原因" prop="reason">
                    <el-input v-model="silence.reason" placeholder="例如：计划维护，勿填随意" />
                </el-form-item>
                <el-form-item label="开始时间">
                    <el-date-picker v-model="silence.startsAt" type="datetime" value-format="YYYY-MM-DDTHH:mm:ssZ"
                        placeholder="选择开始时间" />
                </el-form-item>
                <el-form-item label="结束时间">
                    <el-date-picker v-model="silence.endsAt" type="datetime" value-format="YYYY-MM-DDTHH:mm:ssZ"
                        placeholder="选择结束时间（必填）" />
                </el-form-item>
                <el-form-item label="匹配规则编码">
                    <el-select v-model="silence.ruleCode" filterable clearable allow-create default-first-option
                        class="!w-full" placeholder="留空表示匹配所有告警；可搜索选择或直接输入编码">
                        <el-option v-for="opt in ruleCodeOptions" :key="opt.ruleCode"
                            :label="`${opt.name}（${opt.ruleCode}）`" :value="opt.ruleCode" />
                    </el-select>
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="silenceVisible = false">取消</el-button>
                <el-button :loading="loading" type="primary" @click="submitSilence">确定</el-button>
            </template>
        </Dialog>
    </AlertWorkflow>
</template>

<script setup lang="ts">
import { DICT_TYPE } from '@zjarlin/system-dict-ui/dict'
import type { EntityId } from '@zjarlin/grm-db-core'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
    ALERT_LEVELS,
    NOTIFY_CHANNELS,
    NotifyGroupService,
    NotifyPolicyService,
    TEMPLATE_PREFIX,
    type NotifyPolicy,
    type NotifyPolicyChannel,
    type ResolveResult,
    type SilenceInput,
    type SilenceView
} from '../../../../../shared/index.ts'
import { stringIdsOf } from '../notify-identifiers.ts'
import { silenceTimeText } from './silence-time.ts'

import { AlertWorkflow } from '@zjarlin/iot-alert-ui/alert-center'
import { ref, computed, onMounted } from 'vue'

defineOptions({ name: 'NotifyPolicyPage' })

const policyService = useService(NotifyPolicyService)
const groupService = useService(NotifyGroupService)
const message = useMessage()
const loading = ref(false)
const list = ref<NotifyPolicy[]>([])
const silences = ref<SilenceView[]>([])

const formVisible = ref(false)
const formRef = ref()
const form = ref<NotifyPolicy>(emptyPolicy())
const selectedRuleCodes = ref<string[]>([])
const selectedGroupIds = ref<string[]>([])
const repeatInterval = ref<number | undefined>()
const formMode = ref<'create' | 'edit'>('create')
const formTitle = computed(() => ({
    create: '新增通知策略',
    edit: '编辑通知策略'
})[formMode.value])
const silenceVisible = ref(false)
const silence = ref({ reason: '', startsAt: '', endsAt: '', ruleCode: '' })
const editingSilenceId = ref<EntityId | null>(null)
const editingMatcher = ref<Record<string, unknown>>({})
const silenceTitle = computed(() => (editingSilenceId.value ? '编辑静默窗口' : '新增静默窗口'))

// 候选项：规则编码 + 通知组 + 各渠道模板。编辑历史策略时，把已选但不在候选里的值补进去，避免回显丢失。
const ruleChoices = ref<Array<{ ruleCode: string; name: string }>>([])
const groupChoices = ref<Array<{ id: string; name: string }>>([])
const templateChoices = ref<Record<number, Array<{ code: string; name: string; status: number }>>>(
    {}
)
const ruleCodeOptions = computed(() => {
    const options = ruleChoices.value.map((item) => ({ ruleCode: item.ruleCode, name: item.name }))
    for (const code of [...selectedRuleCodes.value, silence.value.ruleCode]) {
        if (code && !options.some((item) => item.ruleCode === code)) {
            options.unshift({ ruleCode: code, name: `${code}（历史值）` })
        }
    }
    return options
})
const groupIdOptions = computed(() => {
    const options = [...groupChoices.value]
    for (const id of selectedGroupIds.value) {
        if (!options.some((item) => item.id === id)) {
            options.unshift({ id, name: `#${id}（历史值，请核对）` })
        }
    }
    return options
})
/** 按渠道返回模板下拉项；提交值带前缀（sms:/mail:/notify:），与后端 templateContent 的路由一致。 */
function templateOptionsFor(channel: NotifyPolicyChannel) {
    const prefix = TEMPLATE_PREFIX[channel.channel]
    if (!prefix) return []
    const options = (templateChoices.value[channel.channel] ?? [])
        // 只列启用模板。alarm_notify 虽然发送器也当外壳用，但 resolve 侧 render()
        // 已把 {{content}} 替换成告警正文（见 notify-resolve-service.ts），选它不会
        // 落字面量；它还是当前库里唯一启用的站内信模板，不能在这里排除，
        // 否则站内信渠道的下拉永远为空。
        .filter((item) => item.status === 1)
        .map((item) => ({
            value: `${prefix}:${item.code}`,
            label: `${item.name || item.code}（${item.code}）`
        }))
    const current = channel.templateCode
    if (current && !options.some((item) => item.value === current)) {
        options.unshift({ value: current, label: `${current}（历史值）` })
    }
    return options
}

const previewVisible = ref(false)
const preview = ref({
    eventId: `preview-${Date.now()}`,
    level: 3,
    ruleCode: '',
    tenantId: undefined as EntityId | null | undefined
})
const previewResult = ref<ResolveResult | null>(null)

const rules = {
    name: [{ required: true, message: '请输入策略名称', trigger: 'blur' }]
}

function emptyPolicy(): NotifyPolicy {
    return {
        name: '',
        status: 1,
        matchConditions: {},
        channels: []
    }
}

function levelLabel(level: number): string {
    return ALERT_LEVELS.find((item) => item.value === level)?.label ?? String(level)
}

function formatMatcher(matcher: Record<string, unknown> | undefined): string {
    if (!matcher || Object.keys(matcher).length === 0) return '全部告警'
    return Object.entries(matcher)
        .map(([key, value]) =>
            key === 'ruleCode' ? `规则=${ruleNameOf(String(value))}` : `${key}=${String(value)}`
        )
        .join('，')
}

function channelLabel(channel: number): string {
    return NOTIFY_CHANNELS.find((item) => item.value === channel)?.label ?? String(channel)
}

function ruleNameOf(code: string): string {
    const hit = ruleChoices.value.find((item) => item.ruleCode === code)
    return hit ? hit.name : `${code}（历史值）`
}

function groupNameOf(id: string): string {
    const hit = groupChoices.value.find((item) => item.id === String(id))
    return hit ? hit.name : `#${id}（历史值）`
}

function formatConditions(conditions: Record<string, unknown>): string {
    if (!conditions || Object.keys(conditions).length === 0) return '全部告警'
    return Object.entries(conditions)
        .map(([key, value]) => {
            const list = Array.isArray(value) ? value.map(String) : [String(value)]
            if (key === 'ruleCodes') return `规则：${list.map(ruleNameOf).join('、')}`
            if (key === 'groupIds') return `通知组：${list.map(groupNameOf).join('、')}`
            return `${key}=${list.join('/')}`
        })
        .join('，')
}

async function loadList() {
    loading.value = true
    try {
        list.value = await policyService.list()
    } finally {
        loading.value = false
    }
}

async function loadSilences() {
    silences.value = await policyService.silences()
}

function openForm(row?: NotifyPolicy) {
    // 只浅复制表单会改动的层级。`structuredClone()` / JSON 往返都不能用于整份策略：
    // `match` 等任意 JSON 子树里的 19 位整数是保真标记，复制会丢原文或直接抛错。
    formMode.value = row ? 'edit' : 'create'
    form.value = row
        ? {
            ...row,
            matchConditions: { ...row.matchConditions },
            effectiveWindow: row.effectiveWindow ? { ...row.effectiveWindow } : row.effectiveWindow,
            channels: row.channels.map((channel) => ({ ...channel }))
        }
        : emptyPolicy()
    selectedRuleCodes.value =
        (form.value.matchConditions.ruleCodes as string[] | undefined)?.map(String) ?? []
    selectedGroupIds.value = stringIdsOf(form.value.matchConditions.groupIds)
    repeatInterval.value = form.value.repeatIntervalSeconds ?? undefined
    formVisible.value = true
    void loadChoices()
}

async function loadChoices() {
    // 三组候选项独立加载：任一接口失败只影响自己那一个下拉，不再像 Promise.all 那样全盘清空。
    await Promise.allSettled([
        policyService
            .ruleOptions()
            .then((rules) => {
                ruleChoices.value = rules ?? []
            })
            .catch(() => { }),
        groupService
            .list()
            .then((groups) => {
                groupChoices.value = (groups ?? [])
                    .filter((item) => item.status === 1)
                    .map((item) => ({ id: String(item.id), name: item.name }))
            })
            .catch(() => { }),
        // 三种渠道各有自己的模板表；WebSocket 无模板。
        ...[1, 2, 3].map((ch) =>
            policyService
                .templateOptions(ch)
                .then((templates) => {
                    templateChoices.value[ch] = templates ?? []
                })
                .catch(() => { })
        )
    ])
}

function onChannelChange(channel: NotifyPolicyChannel) {
    // 切换渠道后旧模板编码属于另一张表，清空避免错配。
    channel.templateCode = null
}

function addChannel() {
    // templateCode 留空时站内信直接用 ${alarmContent}（规则告警正文）；
    // 显式选 alarm_notify 效果相同：resolve 会把 {{content}} 渲染成同一份正文。
    form.value.channels.push({ level: 3, channel: 3, templateCode: null })
}

function buildConditions(): Record<string, unknown> {
    const conditions: Record<string, unknown> = { ...form.value.matchConditions }
    if (selectedRuleCodes.value.length) conditions.ruleCodes = [...selectedRuleCodes.value]
    else delete conditions.ruleCodes
    if (selectedGroupIds.value.length) conditions.groupIds = [...selectedGroupIds.value]
    else delete conditions.groupIds
    return conditions
}

async function submit() {
    await formRef.value?.validate()
    loading.value = true
    try {
        const payload: NotifyPolicy = {
            ...form.value,
            matchConditions: buildConditions(),
            repeatIntervalSeconds: repeatInterval.value || null
        }
        // 后端 savePolicy 以 id 有无区分 UPDATE / INSERT：编辑必须带上原 id，
        // 删掉就会被当作新增，列表里多出一条同名策略。新增时 emptyPolicy() 本身没有 id。
        delete payload.tenantId
        await policyService.save(payload)
        message.success('保存成功')
        formVisible.value = false
        await loadList()
    } finally {
        loading.value = false
    }
}

async function handleDelete(row: NotifyPolicy) {
    await message.confirm(`确认删除策略「${row.name}」？`)
    await policyService.delete(row.id!)
    message.success('已删除')
    await loadList()
}

function openPreview(row?: NotifyPolicy) {
    // 用策略自己的规则编码与租户构造模拟事件：此前硬编码 'preview'，
    // 与策略里的 ruleCodes 必然不匹配，预览永远「暂无数据」。
    const ruleCodes = row?.matchConditions?.ruleCodes
    preview.value = {
        eventId: `preview-${Date.now()}`,
        level: row?.channels[0]?.level ?? 3,
        ruleCode: Array.isArray(ruleCodes) && ruleCodes.length ? String(ruleCodes[0]) : '',
        tenantId: row?.tenantId
    }
    previewResult.value = null
    previewVisible.value = true
}

async function runPreview() {
    previewResult.value = await policyService.resolve({
        eventId: preview.value.eventId,
        tenantId: preview.value.tenantId ?? null,
        level: preview.value.level,
        // 策略未限定规则时留空，让「匹配所有告警」的策略也能预览出结果。
        labels: preview.value.ruleCode ? { ruleCode: preview.value.ruleCode } : {},
        variables: { deviceName: '示例设备', metricName: '温度', metricValue: '88' }
    })
}

function openSilence(row?: SilenceView) {
    editingSilenceId.value = row?.id ?? null
    // 浅复制一层即可：页面只改 `ruleCode`，其余 matcher 子树保持原文标记。
    editingMatcher.value = row ? { ...row.matcher } : {}
    silence.value = row
        ? {
            reason: row.reason,
            startsAt: row.startsAt,
            endsAt: row.endsAt,
            ruleCode: String(row.matcher?.ruleCode ?? '')
        }
        : { reason: '', startsAt: '', endsAt: '', ruleCode: '' }
    silenceVisible.value = true
}

async function submitSilence() {
    if (!silence.value.reason) {
        message.warning('请填写静默原因')
        return
    }
    if (!silence.value.startsAt || !silence.value.endsAt) {
        message.warning('请选择开始与结束时间')
        return
    }
    loading.value = true
    try {
        const matcher: Record<string, unknown> = { ...editingMatcher.value }
        if (silence.value.ruleCode) matcher.ruleCode = silence.value.ruleCode
        else delete matcher.ruleCode
        const input: SilenceInput = {
            matcher,
            startsAt: silence.value.startsAt,
            endsAt: silence.value.endsAt,
            reason: silence.value.reason
        }
        if (editingSilenceId.value) {
            await policyService.updateSilence(editingSilenceId.value, input)
            message.success('静默窗口已更新')
        } else {
            await policyService.createSilence(input)
            message.success('静默窗口已创建')
        }
        silenceVisible.value = false
        await loadSilences()
    } finally {
        loading.value = false
    }
}

async function handleRevoke(row: { id: EntityId }) {
    await message.confirm('确认撤销该静默窗口？')
    await policyService.revokeSilence(row.id)
    message.success('已撤销')
    await loadSilences()
}

onMounted(() => {
    loadList()
    loadSilences()
    loadChoices()
})
</script>
