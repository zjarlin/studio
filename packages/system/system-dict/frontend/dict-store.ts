import { reactive } from 'vue'
import { onResolverChange, resolveService } from '@zjarlin/cordis-ext/resolver'
import { parseDictDataList } from '../shared/dict-data.mjs'
import { HOST_DICT, type HostDictPort } from '../shared/index.ts'

/**
 * 数据字典的**读模型与写入口**（字典领域知识的归属地）。
 *
 * 以前它分成三处：`ui-kit/frontend/utils/dict.ts`（可变 store）、
 * `ui-kit/frontend/host/dict.ts`（只读访问器 + `DICT_TYPE`）与
 * `ui-kit/shared/dict.ts`（端口契约）。它们的共同点是「都在回答字典问题」，
 * 与 ui-kit 的组件像素无关 —— 唯一的理由是历史上先落在那里。现在都回到本包：
 *
 *   * 端口契约与类型（`HOST_DICT` / `DictDataType` / `HostDictPort`）：`../shared/index.ts`；
 *   * store + `DICT_TYPE` 常量：本文件（入口 `@zjarlin/system-dict-ui/dict`）；
 *   * 后端精简字典的解析：`../shared/dict-data.mjs`；
 *   * 取数那一跳：`./cordis-plugin.ts`（用容器里的 `HOST_REQUEST_CLIENT`）；
 *   * 标签组件：`./components/dict-tag/DictTag.vue`。
 *
 * 页面因此**不再经 ui-kit** 拿字典：`DICT_TYPE` / `getIntDictOptions` / `DictTag`
 * 一律从本包取，「要不要字典」与「要不要 ui-kit」是两个独立决定。
 */

export type DictColor = '' | 'primary' | 'success' | 'warning' | 'info' | 'danger'

/**
 * 字典项：`colorType` 收窄成本应用的 Element Plus 色调集合。
 * 与 `HOST_DICT` 端口里的 `DictDataType` 结构一致（只是 `colorType` 更窄）。
 */
export interface DictOption {
  dictType: string
  label: string
  value: string | number | boolean
  colorType: DictColor
  cssClass: string
}

// store 的初始状态是**空**：字典数据只有一个来源（后端 `/system/dict-data/simple-list`），
// 由本包的 Cordis 插件在**拿到会话之后**拉一次（装配期还没有令牌，硬拉只会 401）。
// 演示模式下那次请求照样经过宿主的演示传输层，它读的是同一份种子数据 ——
// 所以这里不再内置一份副本，也就不再依赖 ui-kit 的演示种子。
const dictionaries = reactive<Record<string, DictOption[]>>({})

// 未加载的类型返回同一个空数组引用：派生选项按「options 身份」缓存，
// 每次新建 [] 会让缓存永远命中不了，也会让依赖它的 computed 反复失效。
const EMPTY_DICT_OPTIONS: DictOption[] = []

/** 用后端字典覆盖演示枚举；同一字典类型整体替换。 */
export const setDictMap = (list: unknown): void => {
  for (const [dictType, options] of parseDictDataList(list)) {
    dictionaries[dictType] = options as DictOption[]
  }
}

export const getDictMap = (): Record<string, DictOption[]> => dictionaries

export const getDictOptions = (dictType: string): DictOption[] =>
  dictionaries[dictType] ?? EMPTY_DICT_OPTIONS

/** 已加载的字典类型编码列表。 */
export const getDictTypes = (): string[] => Object.keys(dictionaries).sort()

const intCache = new Map<string, { source: DictOption[]; value: (DictOption & { value: number })[] }>()

export const getIntDictOptions = (dictType: string) => {
  const options = getDictOptions(dictType)
  const cached = intCache.get(dictType)
  if (cached && cached.source === options) {
    return cached.value
  }
  const value = options.map((dict) => ({ ...dict, value: Number.parseInt(String(dict.value)) }))
  intCache.set(dictType, { source: options, value })
  return value
}

const strCache = new Map<string, { source: DictOption[]; value: (DictOption & { value: string })[] }>()

export const getStrDictOptions = (dictType: string) => {
  const options = getDictOptions(dictType)
  const cached = strCache.get(dictType)
  if (cached && cached.source === options) {
    return cached.value
  }
  const value = options.map((dict) => ({ ...dict, value: String(dict.value) }))
  strCache.set(dictType, { source: options, value })
  return value
}

const boolCache = new Map<string, { source: DictOption[]; value: (DictOption & { value: boolean })[] }>()

export const getBoolDictOptions = (dictType: string) => {
  const options = getDictOptions(dictType)
  const cached = boolCache.get(dictType)
  if (cached && cached.source === options) {
    return cached.value
  }
  const value = options.map((dict) => ({ ...dict, value: String(dict.value) === 'true' }))
  boolCache.set(dictType, { source: options, value })
  return value
}

export const getDictObj = (dictType: string, value: unknown): DictOption | undefined =>
  getDictOptions(dictType).find((dict) => String(dict.value) === String(value))

export const getDictLabel = (dictType: string, value: unknown): string =>
  getDictObj(dictType, value)?.label ?? ''

/** 字典 store 的最小读模型：按 store 形状取整份字典表的代码用它。 */
export interface DictStoreLike {
  readonly getDictMap: Record<string, DictOption[]> | undefined
  getDictByType: (dictType: string) => DictOption[]
  setDictMap: () => Promise<void>
}

/** 与旧 `useDictStore()` 同形的只读适配器（不缓存快照，读到的永远是当前值）。 */
export const useDictStore = (): DictStoreLike => ({
  get getDictMap() {
    return dictionaries
  },
  getDictByType: (dictType: string) => getDictOptions(dictType),
  setDictMap: () => loadDictOptions()
})

/**
 * 「把字典拉下来」的命令式入口。
 *
 * 它**不自己发请求**：取数那一跳由绑定 `HOST_DICT` 的实现负责（本包的
 * `cordis-plugin.ts` 用容器里的 `HOST_REQUEST_CLIENT`，独立预览/沙箱用各自的桩）。
 * 这种分工让商店保持纯读模型，同时给「进入壳时预热一次」这类调用方留一个稳定名字。
 *
 * 没有绑定时是空操作：字典并非启动的硬前提（`DICT_TYPE` 的枚举值仍能用），
 * 抛错只会让整页白屏。
 */
let port: HostDictPort | undefined = resolveService(HOST_DICT)

onResolverChange(() => {
  port = resolveService(HOST_DICT)
})

export const loadDictOptions = async (): Promise<void> => {
  await port?.loadDictOptions?.()
}

/** 强制刷新：语义上与 `loadDictOptions` 相同（整体替换，不做增量）。 */
export const resetDict = async (): Promise<void> => {
  await port?.resetDict?.()
}

/**
 * 字典类型常量表：后端字典编码的协议常量。
 *
 * 它跟着字典领域走（页面读标签时必然一起用），不再留在 ui-kit。
 */
export const DICT_TYPE = {
  USER_TYPE: 'user_type',
  COMMON_STATUS: 'common_status',
  TERMINAL: 'terminal',
  DATE_INTERVAL: 'date_interval',

  // ========== SYSTEM 模块 ==========
  SYSTEM_USER_SEX: 'system_user_sex',
  SYSTEM_MENU_TYPE: 'system_menu_type',
  SYSTEM_ROLE_TYPE: 'system_role_type',
  SYSTEM_DATA_SCOPE: 'system_data_scope',
  SYSTEM_NOTICE_TYPE: 'system_notice_type',
  SYSTEM_LOGIN_TYPE: 'system_login_type',
  SYSTEM_LOGIN_RESULT: 'system_login_result',
  SYSTEM_SMS_CHANNEL_CODE: 'system_sms_channel_code',
  SYSTEM_SMS_TEMPLATE_TYPE: 'system_sms_template_type',
  SYSTEM_SMS_SEND_STATUS: 'system_sms_send_status',
  SYSTEM_SMS_RECEIVE_STATUS: 'system_sms_receive_status',
  SYSTEM_OAUTH2_GRANT_TYPE: 'system_oauth2_grant_type',
  SYSTEM_MAIL_SEND_STATUS: 'system_mail_send_status',
  SYSTEM_NOTIFY_TEMPLATE_TYPE: 'system_notify_template_type',
  SYSTEM_SOCIAL_TYPE: 'system_social_type',

  // ========== 设备模块 ==========
  ENABLE_STATUS: 'enable_status',
  IOT_DEVICE_ENABLE_STATUS: 'iot_device_enable_status',
  NODE_TYPE: 'node_type',
  INDUSTRY_TYPE: 'industryType',
  IOT_COMMAND_STATUS: 'iot_command_status',
  IOT_ALARM_NOTICE_TYPE: 'iot_alarm_notice_type',
  IOT_ALARM_LEVEL: 'iot_alarm_level',
  IOT_ALERT_RECEIVE_TYPE: 'iot_alert_receive_type',
  IOT_ALERT_LEVEL: 'iot_alert_level',
  IOT_OPERATOR: 'iot_operator',
  IOT_FIELD_TYPE: 'iot_field_type',
  IOT_PATROL_POINT_TYPE: 'iot_patrol_point_type',
  IOT_DEVICE_TYPE: 'iot_device_family',

  // ========== INFRA 模块 ==========
  INFRA_BOOLEAN_STRING: 'infra_boolean_string',
  INFRA_JOB_STATUS: 'infra_job_status',
  INFRA_JOB_LOG_STATUS: 'infra_job_log_status',
  INFRA_API_ERROR_LOG_PROCESS_STATUS: 'infra_api_error_log_process_status',
  INFRA_CONFIG_TYPE: 'infra_config_type',
  INFRA_CODEGEN_TEMPLATE_TYPE: 'infra_codegen_template_type',
  INFRA_CODEGEN_FRONT_TYPE: 'infra_codegen_front_type',
  INFRA_CODEGEN_SCENE: 'infra_codegen_scene',
  INFRA_FILE_STORAGE: 'infra_file_storage',
  INFRA_OPERATE_TYPE: 'infra_operate_type',

  // ========== BPM 模块 ==========
  BPM_MODEL_TYPE: 'bpm_model_type',
  BPM_MODEL_FORM_TYPE: 'bpm_model_form_type',
  BPM_TASK_CANDIDATE_STRATEGY: 'bpm_task_candidate_strategy',
  BPM_PROCESS_INSTANCE_STATUS: 'bpm_process_instance_status',
  BPM_TASK_STATUS: 'bpm_task_status',
  BPM_OA_LEAVE_TYPE: 'bpm_oa_leave_type',
  BPM_PROCESS_LISTENER_TYPE: 'bpm_process_listener_type',
  BPM_PROCESS_LISTENER_VALUE_TYPE: 'bpm_process_listener_value_type',

  // ========== PAY 模块 ==========
  PAY_CHANNEL_CODE: 'pay_channel_code',
  PAY_ORDER_STATUS: 'pay_order_status',
  PAY_REFUND_STATUS: 'pay_refund_status',
  PAY_NOTIFY_STATUS: 'pay_notify_status',
  PAY_NOTIFY_TYPE: 'pay_notify_type',
  PAY_TRANSFER_STATUS: 'pay_transfer_status',

  // ========== MP 模块 ==========
  MP_AUTO_REPLY_REQUEST_MATCH: 'mp_auto_reply_request_match',
  MP_MESSAGE_TYPE: 'mp_message_type',

  // ========== Member 模块 ==========
  MEMBER_POINT_BIZ_TYPE: 'member_point_biz_type',
  MEMBER_EXPERIENCE_BIZ_TYPE: 'member_experience_biz_type',

  // ========== MALL 商品 ==========
  PRODUCT_SPU_STATUS: 'product_spu_status',

  // ========== MALL 交易 ==========
  EXPRESS_CHARGE_MODE: 'trade_delivery_express_charge_mode',
  TRADE_AFTER_SALE_STATUS: 'trade_after_sale_status',
  TRADE_AFTER_SALE_WAY: 'trade_after_sale_way',
  TRADE_AFTER_SALE_TYPE: 'trade_after_sale_type',
  TRADE_ORDER_TYPE: 'trade_order_type',
  TRADE_ORDER_STATUS: 'trade_order_status',
  TRADE_ORDER_ITEM_AFTER_SALE_STATUS: 'trade_order_item_after_sale_status',
  TRADE_DELIVERY_TYPE: 'trade_delivery_type',
  BROKERAGE_ENABLED_CONDITION: 'brokerage_enabled_condition',
  BROKERAGE_BIND_MODE: 'brokerage_bind_mode',
  BROKERAGE_BANK_NAME: 'brokerage_bank_name',
  BROKERAGE_WITHDRAW_TYPE: 'brokerage_withdraw_type',
  BROKERAGE_RECORD_BIZ_TYPE: 'brokerage_record_biz_type',
  BROKERAGE_RECORD_STATUS: 'brokerage_record_status',
  BROKERAGE_WITHDRAW_STATUS: 'brokerage_withdraw_status',

  // ========== MALL 营销 ==========
  PROMOTION_DISCOUNT_TYPE: 'promotion_discount_type',
  PROMOTION_PRODUCT_SCOPE: 'promotion_product_scope',
  PROMOTION_COUPON_TEMPLATE_VALIDITY_TYPE: 'promotion_coupon_template_validity_type',
  PROMOTION_COUPON_STATUS: 'promotion_coupon_status',
  PROMOTION_COUPON_TAKE_TYPE: 'promotion_coupon_take_type',
  PROMOTION_CONDITION_TYPE: 'promotion_condition_type',
  PROMOTION_BARGAIN_RECORD_STATUS: 'promotion_bargain_record_status',
  PROMOTION_COMBINATION_RECORD_STATUS: 'promotion_combination_record_status',
  PROMOTION_BANNER_POSITION: 'promotion_banner_position',

  // ========== 客户关系（CRM） ==========
  CRM_AUDIT_STATUS: 'crm_audit_status',
  CRM_BIZ_TYPE: 'crm_biz_type',
  CRM_BUSINESS_END_STATUS_TYPE: 'crm_business_end_status_type',
  CRM_RECEIVABLE_RETURN_TYPE: 'crm_receivable_return_type',
  CRM_CUSTOMER_INDUSTRY: 'crm_customer_industry',
  CRM_CUSTOMER_LEVEL: 'crm_customer_level',
  CRM_CUSTOMER_SOURCE: 'crm_customer_source',
  CRM_PRODUCT_STATUS: 'crm_product_status',
  CRM_PERMISSION_LEVEL: 'crm_permission_level',
  CRM_PRODUCT_UNIT: 'crm_product_unit',
  CRM_FOLLOW_UP_TYPE: 'crm_follow_up_type',

  // ========== 企业资源（ERP） ==========
  ERP_AUDIT_STATUS: 'erp_audit_status',
  ERP_STOCK_RECORD_BIZ_TYPE: 'erp_stock_record_biz_type',

  // ========== 人工智能（AI） ==========
  AI_PLATFORM: 'ai_platform',
  AI_MODEL_TYPE: 'ai_model_type',
  AI_IMAGE_STATUS: 'ai_image_status',
  AI_MUSIC_STATUS: 'ai_music_status',
  AI_GENERATE_MODE: 'ai_generate_mode',
  AI_WRITE_TYPE: 'ai_write_type',
  AI_WRITE_LENGTH: 'ai_write_length',
  AI_WRITE_FORMAT: 'ai_write_format',
  AI_WRITE_TONE: 'ai_write_tone',
  AI_WRITE_LANGUAGE: 'ai_write_language',

  // ========== 物联网（IoT） ==========
  IOT_NET_TYPE: 'iot_net_type',
  IOT_VALIDATE_TYPE: 'iot_validate_type',
  IOT_PRODUCT_STATUS: 'iot_product_status',
  IOT_PRODUCT_DEVICE_TYPE: 'iot_product_device_type',
  IOT_DATA_FORMAT: 'iot_data_format',
  IOT_PROTOCOL_TYPE: 'iot_protocol_type',
  IOT_DEVICE_STATE: 'iot_device_state',
  IOT_THING_MODEL_TYPE: 'iot_thing_model_type',
  IOT_DATA_TYPE: 'iot_data_type',
  IOT_THING_MODEL_UNIT: 'iot_thing_model_unit',
  IOT_RW_TYPE: 'iot_rw_type',
  IOT_PLUGIN_DEPLOY_TYPE: 'iot_plugin_deploy_type',
  IOT_PLUGIN_STATUS: 'iot_plugin_status',
  IOT_PLUGIN_TYPE: 'iot_plugin_type',
  IOT_DATA_BRIDGE_DIRECTION_ENUM: 'iot_data_bridge_direction_enum',
  IOT_DATA_BRIDGE_TYPE_ENUM: 'iot_data_bridge_type_enum',
  IOT_PATROL_PLAN_CYCLE_TYPE: 'iot_patrol_plan_cycle_type',
  IOT_FAILURE_TYPE: 'iot_failure_type'
} as const

/**
 * 清空整份字典（退出登录时用）。
 *
 * 必须有这一条：`setDictMap()` 只**覆盖出现过的**字典类型，传空数组时一个键都不会动。
 * 退出登录后若沿用上一个人的字典，同一个标签页换人登录会先看到前者能看到的标签
 * （跨租户时更明显：`status` 的值相同、文案却是另一个租户配的）。
 *
 * 三个强类型缓存要一起清：它们按「options 数组身份」命中，
 * 新的空数组不会让旧缓存失效，于是 `getIntDictOptions()` 还会返回上一个人的值 ——
 * 那是本仓最容易漏、也最难在界面上看出来的一处（`0`/`1` 的值相同，只是文案不同）。
 */
export const clearDictMap = (): void => {
  for (const dictType of Object.keys(dictionaries)) delete dictionaries[dictType]
  intCache.clear()
  strCache.clear()
  boolCache.clear()
}
