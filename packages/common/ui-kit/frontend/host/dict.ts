

/**
 * 宿主数据字典端口。
 *
 * 页面包（biz/system）不得 import 应用壳的 `@/utils/dict`：那会把 pinia store、
 * 会话缓存和宿主 HTTP 客户端一起拖进来。宿主在这里注入同一份字典读模型，
 * 包内拿到稳定的空数组引用（避免渲染期反复触发更新）。
 */
export interface DictDataType {
  dictType: string
  label: string
  value: string | number | boolean
  colorType: string
  cssClass: string
}

export interface NumberDictDataType extends DictDataType {
  value: number
}

export interface StringDictDataType extends DictDataType {
  value: string
}

export interface HostDictPort {
  /** 读取某个字典类型的原始选项；未加载时返回 undefined。 */
  getDictOptions: (dictType: string) => DictDataType[] | undefined
  /** 读取整份字典表（dictType -> 选项），供需要枚举全部字典类型的表单使用。 */
  getDictMap?: () => Record<string, DictDataType[]> | undefined
  /** 确保字典已加载（命令式调用，等于宿主 `loadDictOptions`）。 */
  loadDictOptions?: () => Promise<void>
  /** 强制刷新字典（宿主可选能力）。 */
  resetDict?: () => Promise<void>
}

const EMPTY: DictDataType[] = []

const fallback: HostDictPort = {
  getDictOptions: () => undefined
}

let port: HostDictPort = fallback

/** 宿主启动时注入字典读模型。 */
export function configureHostDict(next: HostDictPort): () => void {
  port = next
  return () => {
    if (port === next) port = fallback
  }
}

export const loadDictOptions = async (): Promise<void> => {
  await port.loadDictOptions?.()
}

export const resetDict = async (): Promise<void> => {
  await port.resetDict?.()
}

export const getDictOptions = (dictType: string): DictDataType[] =>
  port.getDictOptions(dictType) ?? EMPTY

/** 整份字典表；未注入时返回空对象，调用方不必判空宿主机。 */
export const getDictMap = (): Record<string, DictDataType[]> => port.getDictMap?.() ?? {}

/** 已加载的字典类型编码列表。 */
export const getDictTypes = (): string[] => Object.keys(getDictMap()).sort()

const intCache = new Map<string, { source: DictDataType[]; value: NumberDictDataType[] }>()

export const getIntDictOptions = (dictType: string): NumberDictDataType[] => {
  const options = getDictOptions(dictType)
  const cached = intCache.get(dictType)
  if (cached && cached.source === options) {
    return cached.value
  }
  const value = options.map((dict) => ({
    ...dict,
    value: Number.parseInt(String(dict.value))
  }))
  intCache.set(dictType, { source: options, value })
  return value
}

const strCache = new Map<string, { source: DictDataType[]; value: StringDictDataType[] }>()

export const getStrDictOptions = (dictType: string): StringDictDataType[] => {
  const options = getDictOptions(dictType)
  const cached = strCache.get(dictType)
  if (cached && cached.source === options) {
    return cached.value
  }
  const value = options.map((dict) => ({ ...dict, value: String(dict.value) }))
  strCache.set(dictType, { source: options, value })
  return value
}

const boolCache = new Map<string, { source: DictDataType[]; value: (DictDataType & { value: boolean })[] }>()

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

export const getDictObj = (dictType: string, value: unknown): DictDataType | undefined => {
  return getDictOptions(dictType).find((dict) => String(dict.value) === String(value))
}

export const getDictLabel = (dictType: string, value: unknown): string => {
  return getDictObj(dictType, value)?.label ?? ''
}

/**
 * 字典类型常量表。
 *
 * 它是**领域无关的协议常量**（后端字典编码），不是应用壳状态，因此以唯一真相源放在这里；
 * 宿主的 `@/utils/dict` 与页面包都从这里 re-export，不再各写一份。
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

/** 字典 store 的最小读模型：包内按 store 形状取整份字典表时使用。 */
export interface HostDictStoreLike {
  readonly getDictMap: Record<string, DictDataType[]> | undefined
  getDictByType: (dictType: string) => DictDataType[]
  setDictMap: () => Promise<void>
}

/**
 * 与宿主 `useDictStore()` 同形的只读适配器。
 * 不缓存快照：每次读取都回到宿主端口，字典重新加载后组件能立即看到新值。
 */
export const useDictStore = (): HostDictStoreLike => ({
  get getDictMap() {
    return port.getDictMap?.()
  },
  getDictByType: (dictType: string) => getDictOptions(dictType),
  setDictMap: () => loadDictOptions()
})
