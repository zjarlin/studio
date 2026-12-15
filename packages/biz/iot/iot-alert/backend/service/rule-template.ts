/**
 * 规则动作的消息模板渲染：`${变量}` 插值。
 *
 * 单独成文件是为了让 TypeScript 回调（`rule-message.ts`）也能复用同一份模板
 * 回退逻辑，同时避免与 `rule-engine-service.ts` 形成循环依赖。
 */
import type { EvaluationContext } from './rule-evaluator.ts'

export function renderTemplate(
  template: unknown,
  context: Pick<EvaluationContext, 'rootObjectId' | 'rootObjectName'>,
  facts: Readonly<Record<string, unknown>>,
  rule?: { readonly ruleCode?: string; readonly ruleName?: string } | null,
): string {
  const text = template === null || template === undefined ? '${rootObjectName} 触发告警：${ruleCode}' : String(template)
  const values: Record<string, unknown> = {
    rootObjectId: context.rootObjectId,
    rootObjectName: context.rootObjectName,
    ...facts,
    // 规则身份不是遥测事实，旧实现没把它放进 values，导致 ${ruleCode} 原样落库。
    ruleCode: rule?.ruleCode ?? '',
    ruleName: rule?.ruleName ?? '',
  }
  return text.replace(/\$\{([A-Za-z0-9_.-]+)\}/g, (whole, key: string) => {
    const value = values[key]
    return value === undefined || value === null ? whole : String(value)
  })
}
