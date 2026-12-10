import { TEMPLATE_PREFIX } from '../../shared/index.ts'

/** 模板编码解析结果：渠道前缀、剥前缀后的真实编码与目标模板表。 */
export interface NotifyTemplateRef {
  readonly prefix: string
  readonly rawCode: string
  readonly table: string
}

const TABLE_BY_PREFIX: Readonly<Record<string, string>> = {
  sms: 'system_sms_template',
  mail: 'system_mail_template',
  notify: 'system_notify_template',
}

/**
 * 模板编码分表解析，解析预览与真实发送共用这一份。
 *
 * 冻结 JVM 用 `startsWith(..., ignoreCase = true)` 选表，但 `removePrefix()` 仍区分
 * 大小写。因此 `SMS:foo` 会查短信表里的原编码 `SMS:foo`。无已知前缀时保留 TS 现有
 * 增强：按调用渠道回退到对应模板表。
 */
export function templateRefOf(code: string | null, channel: number): NotifyTemplateRef {
  if (code !== null && code !== '') {
    const colon = code.indexOf(':')
    if (colon > 0) {
      const prefix = code.slice(0, colon).toLowerCase()
      const table = TABLE_BY_PREFIX[prefix]
      if (table !== undefined) {
        const rawCode = code.startsWith(`${prefix}:`) ? code.slice(colon + 1) : code
        return { prefix, rawCode, table }
      }
    }
  }
  const prefix = TEMPLATE_PREFIX[channel] ?? 'notify'
  return {
    prefix,
    rawCode: code ?? '',
    table: TABLE_BY_PREFIX[prefix] ?? 'system_notify_template',
  }
}
