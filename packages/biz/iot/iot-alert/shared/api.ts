/**
 * 告警功能包的 HTTP 默认实现。
 *
 * 传输层从容器取（`HOST_REQUEST_CLIENT`），不 import `@zjarlin/http` 单例：
 * 应用壳与独立预览是两个宿主，各自绑一份请求客户端；页面因此完全不用知道
 * 请求是 axios、fetch 还是内存桩。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { EntityId, PageResult } from '@zjarlin/ui-foundation/types'
import {
    AlertConfigService,
    AlarmLifecycleService,
    FaultAlarmService,
    NotifyGroupService,
    NotifyPolicyService,
    PushRecipientService,
    RuleOptionService,
    SceneRuleService,
    type AlarmLifecycleDetail,
    type AlertConfig,
    type AlertConfigPageQuery,
    type FaultAlarmPageQuery,
    type FaultAlarmRecord,
    type MemberRoleOption,
    type MemberUserOption,
    type NotifyGroup,
    type NotifyGroupMember,
    type NotifyPolicy,
    type PolicyRuleOption,
    type PolicyTemplateOption,
    type PushRecipient,
    type PushRecipientPageQuery,
    type ResolveResult,
    type RuleOption,
    type SceneRule,
    type SceneRulePageQuery,
    type SilenceInput,
    type SilenceView,
    type WorkOrder,
    type WorkOrderPageQuery,
    WorkOrderService
} from './index.ts'

/** 后端 `/page` 接口把 pageSize 限制在 1..100。 */
const MAX_PAGE_SIZE = 100

/** 后端分页可能把 total 序列化成字符串（Long），统一收敛成 number。 */
function toPageResult<T>(page: { list?: T[]; total?: number | string }): PageResult<T> {
    return { list: page.list ?? [], total: Number(page.total ?? 0) }
}

/** 旧版告警配置走关联对象回传，读取时补齐成「编号数组 + 收件人对象」两套字段。 */
function normalizeConfig(config: AlertConfig): AlertConfig {
    return {
        ...config,
        receiveTypes: config.receiveTypes ?? [],
        sceneRuleIds: [
            ...new Set(
                (config.sceneRuleIds ?? config.sceneRules?.map((rule) => rule.id).filter(Boolean) ?? []).map((id) => String(id))
            )
        ],
        pushRecipients: config.pushRecipients ?? [],
        pushRecipientIds: config.pushRecipientIds ?? config.pushRecipients?.map((r) => r.id).filter(Boolean) ?? []
    }
}

function normalizeRule(rule: RuleOption): RuleOption {
    return { id: String(rule.id), name: rule.name, ruleCode: rule.ruleCode, status: rule.status }
}

@Single(PushRecipientService)
export class HttpPushRecipientService extends PushRecipientService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    async getPage(params: PushRecipientPageQuery) {
        return toPageResult(await this.request.get<{ list?: PushRecipient[]; total?: number | string }>({
            url: '/iot/push-recipient/page',
            params
        }))
    }

    get(id: EntityId) {
        return this.request.get<PushRecipient>({ url: '/iot/push-recipient/get', params: { id } })
    }

    simpleList(params?: Record<string, unknown>) {
        return this.request.get<PushRecipient[]>({ url: '/iot/push-recipient/simple-list', params })
    }

    create(data: PushRecipient) {
        return this.request.post<EntityId>({ url: '/iot/push-recipient/create', data })
    }

    update(data: PushRecipient) {
        return this.request.put<number>({ url: '/iot/push-recipient/update', data })
    }

    delete(id: EntityId) {
        return this.request.delete<number>({ url: '/iot/push-recipient/delete', params: { id } })
    }

    deleteList(ids: EntityId[]) {
        return this.request.delete<number>({ url: '/iot/push-recipient/delete-list', params: { ids: ids.join(',') } })
    }
}

@Single(AlertConfigService)
export class HttpAlertConfigService extends AlertConfigService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    async getPage(params: AlertConfigPageQuery) {
        const page = await this.request.get<{ list?: AlertConfig[]; total?: number | string }>({
            url: '/iot/alert-config/page',
            params
        })
        return { list: (page.list ?? []).map(normalizeConfig), total: Number(page.total ?? 0) }
    }

    async get(id: EntityId) {
        return normalizeConfig(await this.request.get<AlertConfig>({ url: '/iot/alert-config/get', params: { id } }))
    }

    async simpleList() {
        const list = await this.request.get<AlertConfig[]>({ url: '/iot/alert-config/simple-list' })
        return list.map(normalizeConfig)
    }

    create(data: AlertConfig) {
        return this.request.post<EntityId>({ url: '/iot/alert-config/create', data })
    }

    update(data: AlertConfig) {
        return this.request.put<number>({ url: '/iot/alert-config/update', data })
    }

    delete(id: EntityId) {
        return this.request.delete<number>({ url: '/iot/alert-config/delete', params: { id } })
    }

    deleteList(ids: EntityId[]) {
        return this.request.delete<number>({ url: '/iot/alert-config/delete-list', params: { ids: ids.join(',') } })
    }
}

@Single(NotifyPolicyService)
export class HttpNotifyPolicyService extends NotifyPolicyService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    list() {
        return this.request.get<NotifyPolicy[]>({ url: '/iot/notify-policy/list' })
    }

    save(data: NotifyPolicy) {
        return this.request.post<EntityId>({ url: '/iot/notify-policy/save', data })
    }

    delete(id: EntityId) {
        return this.request.delete<boolean>({ url: '/iot/notify-policy/delete', params: { id } })
    }

    resolve(input: {
        eventId: string
        tenantId?: EntityId | null
        level: number
        labels?: Record<string, string>
        variables?: Record<string, unknown>
    }) {
        return this.request.post<ResolveResult>({ url: '/iot/notify-policy/resolve', data: input })
    }

    silences() {
        return this.request.get<SilenceView[]>({ url: '/iot/notify-policy/silences' })
    }

    async ruleOptions() {
        const page = await this.request.get<{ list?: PolicyRuleOption[] }>({
            url: '/iot/general-rule-engine/page',
            params: { pageNo: 1, pageSize: MAX_PAGE_SIZE }
        })
        return (page?.list ?? []).filter((item) => Boolean(item?.ruleCode))
    }

    /**
     * 通知模板候选。后端 `templateContent` 按编码前缀路由到不同模板表：
     * `sms:` → system_sms_template / `mail:` → system_mail_template /
     * `notify:` → system_notify_template（无前缀也走站内信）。
     * 因此下拉返回不带前缀的原始 code，由页面按渠道补前缀作为提交值。
     *
     * 邮件那一支已由运行期资源接管（`runtime_resource` 的 `mail_template`）：
     * 邮件三张表是「未迁移」而不是「已废弃」，`/system/mail-template` 从未在 TS 侧
     * 实现，读同一份元数据资源才和邮件页面看到同一批模板。运行期资源把 `status`
     * 按长整型交回十进制字符串，这里统一收敛成 number 供 `status === 1` 判定。
     */
    async templateOptions(channel: number) {
        if (channel === 2) {
            const page = await this.request.get<{ list?: Array<Record<string, unknown>> }>({
                url: '/runtime-crud/mail_template/page',
                params: { pageNo: 1, pageSize: MAX_PAGE_SIZE, status: 1 }
            })
            return (page?.list ?? []).flatMap((row) => {
                const code = row.code === undefined || row.code === null ? '' : String(row.code)
                if (code.length === 0) return []
                const name = row.name === undefined || row.name === null ? '' : String(row.name)
                const status = Number(row.status)
                return [{
                    code,
                    name,
                    status: Number.isFinite(status) ? status : 0
                } satisfies PolicyTemplateOption]
            })
        }
        const url = channel === 1 ? '/system/sms-template/page' : '/system/notify-template/page'
        const page = await this.request.get<{ list?: Array<Record<string, unknown>> }>({
            url,
            params: { pageNo: 1, pageSize: MAX_PAGE_SIZE }
        })
        // 与邮件分支同口径：通用 CRUD 也可能把 status 按长整型交回十进制字符串，
        // 页面用 `status === 1` 硬判，这里统一收敛成 number，避免整页模板被过滤光。
        return (page?.list ?? []).flatMap((row) => {
            const code = row.code === undefined || row.code === null ? '' : String(row.code)
            if (code.length === 0) return []
            const name = row.name === undefined || row.name === null ? '' : String(row.name)
            const status = Number(row.status)
            return [{
                code,
                name,
                status: Number.isFinite(status) ? status : 0
            } satisfies PolicyTemplateOption]
        })
    }

    createSilence(data: SilenceInput) {
        return this.request.post<EntityId>({ url: '/iot/notify-policy/silence', data })
    }

    updateSilence(id: EntityId, data: SilenceInput) {
        return this.request.put<boolean>({ url: '/iot/notify-policy/silence', params: { id }, data })
    }

    revokeSilence(id: EntityId) {
        return this.request.delete<boolean>({ url: '/iot/notify-policy/silence', params: { id } })
    }
}

@Single(NotifyGroupService)
export class HttpNotifyGroupService extends NotifyGroupService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    userOptions() {
        return this.request.get<MemberUserOption[]>({ url: '/system/user/simple-list' })
    }

    roleOptions() {
        return this.request.get<MemberRoleOption[]>({ url: '/system/role/simple-list' })
    }

    list() {
        return this.request.get<NotifyGroup[]>({ url: '/iot/notify-policy/group/list' })
    }

    save(data: NotifyGroup) {
        return this.request.post<EntityId>({ url: '/iot/notify-policy/group/save', data })
    }

    delete(id: EntityId) {
        return this.request.delete<boolean>({ url: '/iot/notify-policy/group/delete', params: { id } })
    }

    members(groupId: EntityId) {
        return this.request.get<NotifyGroupMember[]>({ url: '/iot/notify-policy/group/members', params: { groupId } })
    }

    saveMember(data: NotifyGroupMember) {
        return this.request.post<EntityId>({ url: '/iot/notify-policy/group/member/save', data })
    }

    deleteMember(id: EntityId) {
        return this.request.delete<boolean>({ url: '/iot/notify-policy/group/member/delete', params: { id } })
    }
}

@Single(RuleOptionService)
export class HttpRuleOptionService extends RuleOptionService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    async list(keyword?: string) {
        const page = await this.request.get<{ list?: RuleOption[] }>({
            url: '/iot/general-rule-engine/page',
            params: { pageNo: 1, pageSize: MAX_PAGE_SIZE, keyword: keyword?.trim() || undefined }
        })
        return (page.list ?? []).filter((rule) => Boolean(rule.id)).map(normalizeRule)
    }

    /**
     * 按编号逐条查询，保证告警配置里保存的历史编号也能回显名称而不是裸编号：
     * 列表分页只取第一页，老编号可能已经不在其中。查不到就跳过，不阻断页面。
     */
    async resolve(ids: EntityId[]) {
        const uniqueIds = [...new Set(ids.map(String))].filter(Boolean)
        const entries = await Promise.all(
            uniqueIds.map(async (id) => {
                try {
                    const rule = await this.request.get<RuleOption>({ url: '/iot/general-rule-engine/get', params: { id } })
                    return rule?.id ? ([id, normalizeRule(rule)] as const) : null
                } catch {
                    return null
                }
            })
        )
        return Object.fromEntries(entries.filter((entry): entry is readonly [string, RuleOption] => Boolean(entry)))
    }
}

@Single(SceneRuleService)
export class HttpSceneRuleService extends SceneRuleService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    async getPage(params: SceneRulePageQuery) {
        return toPageResult(
            await this.request.get<{ list?: SceneRule[]; total?: number | string }>({
                url: '/iot/scene-rule/page',
                params
            })
        )
    }

    get(id: EntityId) {
        return this.request.get<SceneRule>({ url: '/iot/scene-rule/get', params: { id } })
    }

    simpleList() {
        return this.request.get<SceneRule[]>({ url: '/iot/scene-rule/simple-list' })
    }

    create(data: SceneRule) {
        return this.request.post<EntityId>({ url: '/iot/scene-rule/create', data })
    }

    update(data: SceneRule) {
        return this.request.put<number>({ url: '/iot/scene-rule/update', data })
    }

    delete(id: EntityId) {
        return this.request.delete<number>({ url: '/iot/scene-rule/delete', params: { id } })
    }

    deleteList(ids: EntityId[]) {
        return this.request.delete<number>({ url: '/iot/scene-rule/delete-list', params: { ids: ids.join(',') } })
    }
}

@Single(FaultAlarmService)
export class HttpFaultAlarmService extends FaultAlarmService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    async getPage(params: FaultAlarmPageQuery) {
        const page = await this.request.get<{
            list?: Array<Omit<FaultAlarmRecord, 'categoryIds' | 'categoryNames'> & {
                device?: {
                    id: EntityId
                    deviceKey?: string
                    name?: string
                    address?: string
                    categories?: Array<{ id: EntityId; name?: string }>
                } | null
            }>
            total?: number | string
        }>({ url: '/iot/fault-alarm/page', params })
        return {
            list: (page.list ?? []).map((alarm) => ({
                ...alarm,
                deviceCode: alarm.device?.deviceKey,
                deviceName: alarm.device?.name,
                categoryIds: alarm.device?.categories?.map((category) => category.id) ?? [],
                categoryNames:
                    alarm.device?.categories?.flatMap((category) => (category.name ? [category.name] : [])) ?? [],
                installLocation: alarm.device?.address,
                processorMobile: alarm.processor?.mobile
            })),
            total: Number(page.total ?? 0)
        }
    }

    process(id: EntityId, processDescription: string) {
        return this.request.post<boolean>({ url: '/iot/fault-alarm/process', data: { id, processDescription } })
    }
}

@Single(AlarmLifecycleService)
export class HttpAlarmLifecycleService extends AlarmLifecycleService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    detail(id: EntityId) {
        return this.request.get<AlarmLifecycleDetail>({ url: '/iot/alarm-lifecycle/detail', params: { alarmId: id } })
    }

    acknowledge(id: EntityId) {
        return this.request.post<boolean>({ url: '/iot/alarm-lifecycle/acknowledge', data: { alarmId: id } })
    }

    recover(id: EntityId) {
        return this.request.post<boolean>({ url: '/iot/alarm-lifecycle/recover', data: { alarmId: id } })
    }
}

@Single(WorkOrderService)
export class HttpWorkOrderService extends WorkOrderService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    async getPage(params: WorkOrderPageQuery) {
        return toPageResult(await this.request.get<{ list?: WorkOrder[]; total?: number | string }>({
            url: '/iot/work-order/page',
            params
        }))
    }

    get(id: EntityId) {
        return this.request.get<WorkOrder>({ url: '/iot/work-order/get', params: { id } })
    }

    claim(id: EntityId) {
        return this.request.post<boolean>({ url: '/iot/work-order/claim', data: { id } })
    }

    close(id: EntityId, handleNote: string) {
        return this.request.post<boolean>({ url: '/iot/work-order/close', data: { id, handleNote } })
    }
}

// 规则引擎的 HTTP 默认实现（`@@Single(RuleEngineService)`）。
// 与告警侧同住 `./di` 入口：宿主只 import 这一个模块就同时登记两组服务。
export * from './rule-api.ts'
