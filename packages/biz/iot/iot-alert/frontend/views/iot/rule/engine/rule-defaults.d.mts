import type { RuleActionDsl, RuleActionType, RuleDsl } from '../../../../../shared/index.ts'
export function defaultRule(): RuleDsl
/** 动作参数的默认值工厂（`mjs` 的实现是 switch，运行期导出，声明里漏了这一条）。 */
export function defaultParamsFor(action: string): Record<string, unknown>
export function defaultAction(id: string, action?: RuleActionType): RuleActionDsl
export function defaultMessageScript(): string
export function defaultSimulationRange(): [string, string]
