import { t } from '../host/i18n'

/**
 * Element Plus 的「必填」规则。
 *
 * 消息用 getter 延迟取词条：模块可能在宿主安装 i18n 之前就被 auto-import 求值，
 * 提前固化的字符串会停在 key 上；校验时再取则始终是当前语言。
 */
export const required = {
  required: true,
  get message(): string {
    return t('common.required')
  }
}
