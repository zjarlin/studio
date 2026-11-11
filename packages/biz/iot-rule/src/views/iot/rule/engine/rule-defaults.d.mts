import type { RuleActionDsl, RuleDsl } from './api'
export function defaultRule(): RuleDsl
export function defaultAction(id: string): RuleActionDsl
export function defaultSimulationRange(): [string, string]
