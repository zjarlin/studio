import type { RuleActionDsl, RuleDsl } from '@iot/api/iot/rule/engine'
export function defaultRule(): RuleDsl
export function defaultAction(id: string): RuleActionDsl
export function defaultSimulationRange(): [string, string]
