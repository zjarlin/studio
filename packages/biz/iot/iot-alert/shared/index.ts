/**
 * 告警功能包对外契约。
 *
 * 这里回答两个问题：「告警这个业务对象长什么样」与「页面能向它要什么」。
 * 页面只从这里取类型与 token，`backend/` 里的 HTTP 实现在另一个半边——
 * 换数据源（演示数据、sidecar、测试桩）只换 provider，页面一行不改。
 */
import type { EntityId, PageResult } from '@zjarlin/ui-foundation/types'

// ---------------------------------------------------------------------------
// 推送人（告警接收人）
// ---------------------------------------------------------------------------

/** 推送人：不要求是系统用户，有手机号或邮箱就能接到通知。 */
export interface PushRecipient {
  id?: EntityId
  name: string
  email?: string
  mobile?: string
  status?: number
  createTime?: string
  updateTime?: string
}

export interface PushRecipientPageQuery {
  pageNo: number
  pageSize: number
  name?: string
  email?: string
  mobile?: string
  status?: number
  createTime?: string[]
}

export abstract class PushRecipientService {
  abstract getPage(params: PushRecipientPageQuery): Promise<PageResult<PushRecipient>>
  abstract get(id: EntityId): Promise<PushRecipient>
  abstract simpleList(params?: Record<string, unknown>): Promise<PushRecipient[]>
  abstract create(data: PushRecipient): Promise<EntityId>
  abstract update(data: PushRecipient): Promise<number>
  abstract delete(id: EntityId): Promise<number>
  abstract deleteList(ids: EntityId[]): Promise<number>
}

// ---------------------------------------------------------------------------
// 告警配置（历史兼容；新功能请用通知策略）
// ---------------------------------------------------------------------------

/** 推送人引用：配置里只记 id 与展示字段，避免每处都去查人。 */
export interface PushRecipientRef {
  id: EntityId
  name?: string
  email?: string
  mobile?: string
  status?: number
}

/**
 * 告警配置。
 *
 * 收件人、渠道、模板已迁移到通知策略（见 `NotifyPolicy`）；本模型只为存量数据与
 * 尚未迁移的调用方保留读写能力，新功能不要再用它配置通知。
 */
export interface AlertConfig {
  id?: EntityId
  createTime?: string
  updateTime?: string
  name: string
  description?: string
  level: number
  status: number
  receiveTypes: number[]
  smsTemplateCode?: string
  mailTemplateCode?: string
  notifyTemplateCode?: string
  /** 兼容旧响应：旧版通过关联对象回传，现已改为规则编号列。 */
  sceneRules?: Array<{ id: EntityId; name?: string }>
  sceneRuleIds: EntityId[]
  pushRecipients: PushRecipientRef[]
  pushRecipientIds?: EntityId[]
}

export interface AlertConfigPageQuery {
  pageNo: number
  pageSize: number
  name?: string
  status?: number
  createTime?: string[]
}

/**
 * 告警配置表单模型。
 *
 * 与 `AlertConfig` 的差别只有「历史兼容字段」：`createTime` / `updateTime` /
 * `sceneRules` / `pushRecipients` 都是后端回传的展示或旧版结构，表单既不显示也不提交。
 */
export interface AlertConfigFormData {
  id?: EntityId
  name: string
  description?: string
  level?: number
  status: number
  receiveTypes: number[]
  smsTemplateCode?: string
  mailTemplateCode?: string
  notifyTemplateCode?: string
  sceneRuleIds: EntityId[]
  pushRecipientIds: EntityId[]
}

export abstract class AlertConfigService {
  abstract getPage(params: AlertConfigPageQuery): Promise<PageResult<AlertConfig>>
  abstract get(id: EntityId): Promise<AlertConfig>
  abstract simpleList(): Promise<AlertConfig[]>
  abstract create(data: AlertConfig): Promise<EntityId>
  abstract update(data: AlertConfig): Promise<number>
  abstract delete(id: EntityId): Promise<number>
  abstract deleteList(ids: EntityId[]): Promise<number>
}

/** 按渠道绑定通知模板时的候选项；`value` 就是提交给后端的模板编码。 */
export interface TemplateOption {
  code: string
  name?: string
}

// ---------------------------------------------------------------------------
// 通知策略
// ---------------------------------------------------------------------------

/** 通知策略：收件人、渠道、模板、重复间隔、静默的唯一事实来源。 */
export interface NotifyPolicy {
  id?: EntityId
  tenantId?: EntityId | null
  name: string
  status: number
  matchConditions: Record<string, unknown>
  effectiveWindow?: Record<string, unknown> | null
  repeatIntervalSeconds?: number | null
  escalationPolicyId?: EntityId | null
  channels: NotifyPolicyChannel[]
}

export interface NotifyPolicyChannel {
  id?: EntityId
  level: number
  channel: number
  templateCode?: string | null
}

export interface SilenceInput {
  matcher: Record<string, unknown>
  startsAt: string
  endsAt: string
  reason: string
}

export interface SilenceView {
  id: EntityId
  matcher: Record<string, unknown>
  startsAt: string
  endsAt: string
  reason: string
  status: number
}

/** 一次规则解析的结果：要投递的计划与被抑制的原因。 */
export interface ResolveResult {
  plans: Array<{
    eventId: string
    policyId: EntityId
    level: number
    channel: number
    recipient: string
    message: string
    /** 渠道行的模板编码（可带 sms:/mail:/notify: 前缀）；宿主发送器据此取标题、账号与服务商模板编号。 */
    templateCode?: string | null
    /**
     * 短信渠道送服务商的 TemplateParam（键为正文占位符名，值为字符串）。
     * 测试发送传弹窗填的值，告警投递传事件变量；不传时网关收到 `{}`，
     * 阿里云会以 `isv.SMS_TEMPLATE_ILLEGAL` 拒绝。
     */
    templateParams?: Readonly<Record<string, unknown>>
    repeatIntervalSeconds?: number | null
  }>
  suppressed: boolean
  reason?: string | null
}

/** 规则编码候选项（来自规则引擎的定义列表）。 */
export interface PolicyRuleOption {
  ruleCode: string
  name: string
}

/** 通知模板候选项；`status` 用于标记停用模板。 */
export interface PolicyTemplateOption {
  code: string
  name: string
  status: number
}

export abstract class NotifyPolicyService {
  abstract list(): Promise<NotifyPolicy[]>
  abstract save(data: NotifyPolicy): Promise<EntityId>
  abstract delete(id: EntityId): Promise<boolean>
  abstract resolve(input: {
    eventId: string
    tenantId?: EntityId | null
    level: number
    labels?: Record<string, string>
    variables?: Record<string, unknown>
  }): Promise<ResolveResult>
  abstract silences(): Promise<SilenceView[]>
  abstract ruleOptions(): Promise<PolicyRuleOption[]>
  abstract templateOptions(channel: number): Promise<PolicyTemplateOption[]>
  abstract createSilence(data: SilenceInput): Promise<EntityId>
  abstract updateSilence(id: EntityId, data: SilenceInput): Promise<boolean>
  abstract revokeSilence(id: EntityId): Promise<boolean>
}

/** 渠道字典值（与 `iot_alert_receive_type` 对齐）。 */
export const NOTIFY_CHANNELS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: '短信' },
  { value: 2, label: '邮件' },
  { value: 3, label: '站内信' },
  { value: 4, label: 'WebSocket 弹窗' }
]

/**
 * 模板编码前缀：与后端 `NotifyContactResolver.templateContent` 的前缀路由一致。
 *
 * 通知正文的权威源是规则动作的「消息模板」：它渲染成 `alarmContent`，渠道模板只做信封，
 * 正文写 `${alarmContent}` 即引用规则消息。四渠道未配模板时统一回退到 `${alarmContent}`；
 * `deviceName` / `rootObjectName` 等只是兼容别名，不是权威写法。
 */
export const TEMPLATE_PREFIX: Readonly<Record<number, string>> = {
  1: 'sms', // 短信 → system_sms_template
  2: 'mail', // 邮件 → system_mail_template
  3: 'notify' // 站内信 → system_notify_template
}

/** 告警级别（与 `iot_alert_level` 对齐）。 */
export const ALERT_LEVELS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: '提示 INFO' },
  { value: 3, label: '警告 WARN' },
  { value: 5, label: '错误 ERROR' }
]

/**
 * 把任意历史告警级别归一到字典值 1/3/5。
 *
 * 规则引擎旧 DSL 写 NORMAL/WARN/ERROR/FATAL，画面位号写 HI/HIHI/LO/LOLO/ALARM；
 * 新写入与迁移统一为 1/3/5。未识别的值按最低级 1 处理，与旧 `levelNumber` 行为一致。
 * 前后端共用这一份映射，避免再出现两套中英口径。
 */
export function normalizeAlertLevel(level: unknown): 1 | 3 | 5 {
  if (level === 1 || level === 3 || level === 5) return level
  const key = typeof level === 'string' ? level.toUpperCase() : level
  if (key === '1' || key === 'INFO' || key === 'NORMAL') return 1
  if (key === '3' || key === 'WARN' || key === 'WARNING'
    || key === 'ALARM' || key === 'HI' || key === 'LO') return 3
  if (key === '5' || key === 'ERROR' || key === 'SERIOUS'
    || key === 'CRITICAL' || key === 'FATAL' || key === 'HIHI' || key === 'LOLO') return 5
  return 1
}

// ---------------------------------------------------------------------------
// 通知组（收件人集合）
// ---------------------------------------------------------------------------

/** 通知组：收件人的唯一维护入口，策略通过 match_conditions.groupIds 引用。 */
export interface NotifyGroup {
  id?: EntityId
  tenantId?: EntityId | null
  name: string
  description?: string | null
  status: number
}

export interface NotifyGroupMember {
  id?: EntityId
  groupId: EntityId
  memberType: NotifyMemberType
  memberId: EntityId
  channel?: number | null
  /** 短信（channel=1）覆盖号码；留空用用户的 system_users.mobile。 */
  mobileOverride?: string | null
  /** 邮件（channel=2）覆盖地址；留空用用户的 system_users.email。 */
  emailOverride?: string | null
  /** 已废弃：旧版单一覆盖列，V20270127 起按内容分流进上面两列；仅用于兼容旧客户端入参。 */
  contactOverride?: string | null
}

export type NotifyMemberType = 'USER' | 'ROLE'

/** 成员 ID 下拉数据源：USER 取用户，ROLE 取角色。 */
export interface MemberOption {
  id: EntityId
  label: string
}

/** 成员类型：角色优先于具体人，便于按班组整体换人。 */
export const MEMBER_TYPES: ReadonlyArray<{ value: NotifyMemberType; label: string }> = [
  { value: 'ROLE', label: '指定角色' },
  { value: 'USER', label: '指定用户' }
]

/** 用户候选：`simple-list` 只回 id / nickname。 */
export interface MemberUserOption {
  id: EntityId
  nickname: string
}

/** 角色候选：`simple-list` 回 id / name / code。 */
export interface MemberRoleOption {
  id: EntityId
  name: string
  code?: string
}

export abstract class NotifyGroupService {
  abstract userOptions(): Promise<MemberUserOption[]>
  abstract roleOptions(): Promise<MemberRoleOption[]>
  abstract list(): Promise<NotifyGroup[]>
  abstract save(data: NotifyGroup): Promise<EntityId>
  abstract delete(id: EntityId): Promise<boolean>
  abstract members(groupId: EntityId): Promise<NotifyGroupMember[]>
  abstract saveMember(data: NotifyGroupMember): Promise<EntityId>
  abstract deleteMember(id: EntityId): Promise<boolean>
}

// ---------------------------------------------------------------------------
// 规则候选（与「规则引擎」页面同一数据源）
// ---------------------------------------------------------------------------

/** 告警配置可关联的规则引擎规则。 */
export interface RuleOption {
  id: EntityId
  name: string
  ruleCode?: string
  status?: string
}

/** 名称后带编码，避免同名规则无法区分。 */
export const formatRuleLabel = (rule: RuleOption): string =>
  rule.ruleCode ? `${rule.name}（${rule.ruleCode}）` : rule.name

export abstract class RuleOptionService {
  abstract list(keyword?: string): Promise<RuleOption[]>
  /** 按编号批量解析：分页只取第一页，历史编号可能不在其中。 */
  abstract resolve(ids: EntityId[]): Promise<Record<string, RuleOption>>
}

// ---------------------------------------------------------------------------
// 场景规则
// ---------------------------------------------------------------------------

export interface SceneRuleCondition {
  type: number
  productId?: EntityId
  deviceId?: EntityId
  identifier?: string
  operator: string
  param: string
}

export interface SceneRuleTrigger {
  type: number
  productId?: EntityId
  deviceId?: EntityId
  identifier?: string
  operator?: string
  value?: string
  cronExpression?: string
  conditionGroups?: SceneRuleCondition[][]
}

export interface SceneRuleAction {
  type: number
  productId?: EntityId
  deviceId?: EntityId
  identifier?: string
  params?: string
  alertConfigId?: EntityId
}

export interface SceneRule {
  id?: EntityId
  createTime?: string
  updateTime?: string
  name: string
  description?: string
  lastTriggerTime?: string
  status: number
  triggers: SceneRuleTrigger[]
  actions: SceneRuleAction[]
}

export interface SceneRulePageQuery {
  pageNo: number
  pageSize: number
  name?: string
  status?: number
  createTime?: string[]
}

export abstract class SceneRuleService {
  abstract getPage(params: SceneRulePageQuery): Promise<PageResult<SceneRule>>
  abstract get(id: EntityId): Promise<SceneRule>
  abstract simpleList(): Promise<SceneRule[]>
  abstract create(data: SceneRule): Promise<EntityId>
  abstract update(data: SceneRule): Promise<number>
  abstract delete(id: EntityId): Promise<number>
  abstract deleteList(ids: EntityId[]): Promise<number>
}

// ---------------------------------------------------------------------------
// 故障告警记录与生命周期
// ---------------------------------------------------------------------------

/**
 * 告警级别：规则引擎写 NORMAL/SERIOUS，告警配置字典写 1/3/5，
 * 画面位号告警写 HI/HIHI/LO/LOLO/ALARM。这里保留字符串，展示统一走
 * `frontend/views/iot/alert/alarm/alarmSocket.mjs` 的 `alarmLevelLabel`。
 */
export type FaultAlarmLevel = string
export type FaultAlarmProcessStatus = 'PENDING' | 'PROCESSING' | 'PROCESSED'

/** 告警记录列表行：后端只回设备关联，页面要的是展平后的设备编码/名称/分类。 */
export interface FaultAlarmRecord {
  id: EntityId
  deviceCode?: string
  deviceName?: string
  categoryIds: EntityId[]
  categoryNames: string[]
  alarmLevel?: FaultAlarmLevel
  /** 告警生命周期状态：ACTIVE / ACKNOWLEDGED / RECOVERED（与处理状态 processStatus 是两个维度）。 */
  alarmStatus?: string
  alarmContent?: string
  installLocation?: string
  processor?: {
    id?: EntityId
    username?: string
    nickname?: string
    realname?: string
    mobile?: string
  }
  processorMobile?: string
  alarmTime?: string
  processStatus?: FaultAlarmProcessStatus
  ruleName?: string
  processDescription?: string
  processTime?: string
}

/**
 * 告警报表里的一行（Kotlin `AlarmRecord`）。
 *
 * 全部 `Long` 字段是十进制字符串：平台 Jackson 给 `Long` 注册了
 * `ToStringSerializer`，19 位雪花号与 `total` 都走同一套序列化器。
 * 时间字段是 `Instant.toString()` 形状（整秒不带 `.000`）。
 */
export interface AlarmRecordView {
  readonly id: string
  readonly alarmTime: string | null
  readonly recoverTime: string | null
  readonly metricCode: string | null
  readonly metricName: string | null
  readonly level: string | null
  readonly type: string | null
  readonly content: string | null
  readonly processStatus: string | null
  readonly deviceId: string | null
}

/** `GET /iot/fault-alarm/report/records` 的响应（Kotlin `AlarmRecordPage`）。 */
export interface AlarmRecordPageView {
  readonly list: readonly AlarmRecordView[]
  readonly total: string
}

/** 统计里的一个时间桶（Kotlin `AlarmCountBucket`）。 */
export interface AlarmCountBucketView {
  readonly bucketAt: string
  readonly count: string
}

/** `GET /iot/fault-alarm/report/statistics` 的响应（Kotlin `AlarmReport`）。 */
export interface AlarmReportView {
  readonly total: string
  readonly durationMillis: string
  readonly peakBucketAt: string | null
  readonly peakCount: string
  readonly buckets: readonly AlarmCountBucketView[]
}

/** 按位号分组的统计（Kotlin `MetricAlarmReport`）。 */
export interface AlarmMetricReportView {
  readonly metricCode: string
  readonly metricName: string | null
  readonly total: string
  readonly durationMillis: string
  readonly peakBucketAt: string | null
  readonly peakCount: string
}

/** 一条告警 → 画面图元定位（Kotlin `AlarmTarget`）。 */
export interface AlarmTargetView {
  /** 画面资产标识（`asset.code`）。 */
  readonly viewId: string
  readonly viewName: string
  readonly nodeId: string
  readonly nodeLabel: string
}

export interface FaultAlarmPageQuery {
  pageNo: number
  pageSize: number
  deviceCode?: string
  deviceName?: string
  ruleName?: string
  alarmLevel?: FaultAlarmLevel
  processStatus?: FaultAlarmProcessStatus
  /** `BETWEEN` 下界，UTC 墙钟 `yyyy-MM-dd HH:mm:ss`。 */
  alarmTime?: string
  /** `BETWEEN` 上界，UTC 墙钟 `yyyy-MM-dd HH:mm:ss`。 */
  alarmTimeEnd?: string
}

/** 状态机一次转换，用于告警记录页的轨迹展示。 */
export interface LifecycleEventView {
  id: EntityId
  eventType: string
  fromState?: string | null
  toState: string
  actorId?: EntityId | null
  note?: string | null
  occurredAt?: string | null
}

/** 一条通知投递回执；后端以告警 id 作为 event_id 关联。 */
export interface DeliveryReceiptView {
  id: EntityId
  eventId: string
  channel: number
  recipient?: string | null
  state: string
  attempts: number
  sentAt?: string | null
  error?: string | null
  createdAt?: string | null
}

export interface AlarmLifecycleDetail {
  alarmId: EntityId
  /** 唯一状态列：ACTIVE / ACKNOWLEDGED / RECOVERED（原 lifecycle_state 已合并进来）。 */
  alarmStatus?: string | null
  firingSince?: string | null
  clearSince?: string | null
  ackBy?: EntityId | null
  ackAt?: string | null
  lastNotifiedAt?: string | null
  recoverTime?: string | null
  events: LifecycleEventView[]
  deliveries: DeliveryReceiptView[]
}

export abstract class FaultAlarmService {
  abstract getPage(params: FaultAlarmPageQuery): Promise<PageResult<FaultAlarmRecord>>
  abstract process(id: EntityId, processDescription: string): Promise<boolean>
}

export abstract class AlarmLifecycleService {
  abstract detail(id: EntityId): Promise<AlarmLifecycleDetail>
  abstract acknowledge(id: EntityId): Promise<boolean>
  abstract recover(id: EntityId): Promise<boolean>
}

// ---------------------------------------------------------------------------
// 轻量待办工单（开放待办池 + 人工认领/处理/关闭）
// ---------------------------------------------------------------------------

/** 工单状态：OPEN 待办 / CLAIMED 处理中 / CLOSED 已关闭。 */
export type WorkOrderState = 'OPEN' | 'CLAIMED' | 'CLOSED'

/** 工单优先级：与规则动作参数一致。 */
export type WorkOrderPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT'

/** 工单列表行 / 详情。 */
export interface WorkOrder {
  id: EntityId
  tenantId?: string | null
  ruleCode?: string
  ruleName?: string
  episodeId?: string | null
  actionId?: string
  deviceId?: string | null
  rootObjectName?: string | null
  title: string
  description?: string | null
  priority?: WorkOrderPriority | null
  state: WorkOrderState
  claimantId?: string | null
  claimantName?: string | null
  claimedAt?: string | null
  handleNote?: string | null
  handlerId?: string | null
  handledAt?: string | null
  createdAt?: string | null
  updatedAt?: string | null
}

/** 工单分页查询条件。 */
export interface WorkOrderPageQuery {
  pageNo: number
  pageSize: number
  state?: WorkOrderState | undefined
  priority?: WorkOrderPriority | undefined
  /** 标题 / 设备名称 / 规则名称关键字。 */
  keyword?: string | undefined
}

export abstract class WorkOrderService {
  abstract getPage(params: WorkOrderPageQuery): Promise<PageResult<WorkOrder>>
  abstract get(id: EntityId): Promise<WorkOrder>
  abstract claim(id: EntityId): Promise<boolean>
  abstract close(id: EntityId, handleNote: string): Promise<boolean>
}

// 规则引擎契约（原 `@zjarlin/iot-rule-ui/shared`，2026-12-07 并入本包）。
// 规则类型全部带 `Rule` 前缀，与告警侧的 `RuleOption` / `SceneRule*` 不重名。
export * from './rule.ts'
