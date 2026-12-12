import type { RuleDraft } from '../../../../../shared/index.ts'

/** 规则 DSL 的条件表达式；只用于本页的条件完整性校验。 */
export type Expression = RuleDraft['dsl']['when']['predicate']
