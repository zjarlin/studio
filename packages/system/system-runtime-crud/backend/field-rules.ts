/**
 * 元数据里的字段校验规则 → zod schema。
 *
 * ## 规则放哪儿、谁来判
 *
 * `runtime_resource.definition.option.column[].rules` 是**登记元数据**（登记人写、
 * 前端 Avue 也用它渲染表单提示）。这里把它编译成 zod schema，在**写入口**
 * （`create` / `update`）校验一遍 —— 不是让前端当唯一判据：直接打 API 的调用方
 * 不该绕过校验，而且中文提示（`手机号不能为空`）要来自同一处元数据。
 *
 * ## 支持哪些规则
 *
 * Avue / async-validator 的常用子集；不认识的一律忽略（**不报错**：元数据里可能
 * 有给前端渲染用的 `trigger` 等键，不认识不等于非法）：
 *
 * | rule 字段 | zod | 中文提示回退（优先用 rule.message） |
 * | --- | --- | --- |
 * | `required: true` | 非空（`undefined` / `null` / 空串都算空） | `<label>不能为空` |
 * | `pattern` | `.regex()`（字符串或 `/.../flags`） | `<label>格式不正确` |
 * | `min` / `max` | 字符串长度或数值范围 | `<label>长度不能小于 n` |
 * | `len` | 精确长度 | `<label>长度必须为 n` |
 * | `type: 'email' \| 'url' \| 'integer' \| 'number'` | 内置格式 | `<label>格式不正确` |
 * | `enum` | `.refine()` 取值在集合内 | `<label>取值不在允许范围` |
 *
 * 不存在「字段不存在」的规则：只对**提交了**的值校验；`update` 是 patch 语义 ——
 * 没提交的列不校验。
 *
 * ## 不做什么
 *
 * - 不在 `page` 的查询串上校验 `pattern` —— 查询参数是过滤条件不是业务值。
 * - 不替代 `parseWriteValue` 的类型归一（它先把字符串归一成 long / decimal / boolean
 *   等存储形状，这里只加**语义**约束：必填 / 格式 / 长度）。
 */
import { z } from 'zod'

/** 一条 Avue 规则（只列本层认得的字段；其余键忽略）。 */
export interface ColumnRule {
  readonly required?: boolean
  readonly message?: string
  readonly pattern?: string | RegExp
  readonly min?: number
  readonly max?: number
  readonly len?: number
  readonly type?: string
  readonly enum?: readonly unknown[]
}

/** 一列可用的校验上下文：`label` 用于回退文案。 */
export interface FieldRuleTarget {
  readonly prop: string
  readonly label?: string
  readonly rules: readonly ColumnRule[]
}

function labelOf(target: FieldRuleTarget): string {
  return typeof target.label === 'string' && target.label.trim().length > 0
    ? target.label.trim()
    : target.prop
}

/** `pattern` 可能是字符串（`^1[3-9]\d{9}$` 或 `/.../flags`），编译成 RegExp；非法就忽略。 */
function regexOf(pattern: ColumnRule['pattern']): RegExp | undefined {
  if (pattern instanceof RegExp) return pattern
  if (typeof pattern !== 'string' || pattern.length === 0) return undefined
  const slashed = /^\/(.*)\/([a-z]*)$/.exec(pattern)
  try {
    return slashed === null ? new RegExp(pattern) : new RegExp(slashed[1] ?? '', slashed[2] ?? '')
  } catch {
    return undefined
  }
}

function isEmptyValue(value: unknown): boolean {
  return value === undefined || value === null || value === ''
}

/**
 * 编译**一条**规则为一个 zod schema（`z.any().refine(...)` 的包装）。
 *
 * 用 `z.any()` 而不是按存储类型挑 `z.string()` / `z.number()`：这里的入参是
 * `parseWriteValue` **归一之后**的值（long 是十进制字符串、boolean 是布尔），
 * 按存储类型再挑一次只会跟归一逻辑打架；规则要加的是**语义**（必填 / 格式 / 长度）。
 */
export function zodRuleOf(rule: ColumnRule, target: FieldRuleTarget): z.ZodType<unknown> | undefined {
  const label = labelOf(target)
  if (rule.required === true) {
    const message = rule.message ?? `${label}不能为空`
    return z.any().refine((value) => !isEmptyValue(value), message)
  }
  if (typeof rule.pattern === 'string' || rule.pattern instanceof RegExp) {
    const regex = regexOf(rule.pattern)
    if (regex !== undefined) {
      const message = rule.message ?? `${label}格式不正确`
      return z.any().refine((value) => isEmptyValue(value) || regex.test(String(value)), message)
    }
  }
  if (typeof rule.type === 'string') {
    const type = rule.type
    const message = rule.message ?? `${label}格式不正确`
    const checkOf: Record<string, (text: string, value: unknown) => boolean> = {
      email: (text) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text),
      url: (text) => /^https?:\/\/\S+$/.test(text),
      integer: (text) => /^-?\d+$/.test(text),
      number: (text, value) => typeof value === 'number' || /^-?\d+(\.\d+)?$/.test(text),
    }
    const check = checkOf[type]
    if (check !== undefined) {
      return z.any().refine((value) => isEmptyValue(value) || check(String(value), value), message)
    }
  }
  if (typeof rule.len === 'number') {
    const message = rule.message ?? `${label}长度必须为 ${rule.len}`
    return z.any().refine((value) => {
      if (isEmptyValue(value)) return true
      const length = typeof value === 'string' || Array.isArray(value) ? value.length : String(value).length
      return length === rule.len
    }, message)
  }
  if (typeof rule.min === 'number') {
    const message = rule.message ?? `${label}长度不能小于 ${rule.min}`
    return z.any().refine((value) => {
      if (isEmptyValue(value)) return true
      if (typeof value === 'string' || Array.isArray(value)) return value.length >= rule.min!
      return typeof value === 'number' ? value >= rule.min! : true
    }, message)
  }
  if (typeof rule.max === 'number') {
    const message = rule.message ?? `${label}长度不能大于 ${rule.max}`
    return z.any().refine((value) => {
      if (isEmptyValue(value)) return true
      if (typeof value === 'string' || Array.isArray(value)) return value.length <= rule.max!
      return typeof value === 'number' ? value <= rule.max! : true
    }, message)
  }
  if (Array.isArray(rule.enum)) {
    const message = rule.message ?? `${label}取值不在允许范围`
    const values = rule.enum
    return z.any().refine(
      (value) => isEmptyValue(value) || values.some((candidate) => String(candidate) === String(value)),
      message,
    )
  }
  return undefined
}

/**
 * 把一列的 `rules` 编译成一个 zod schema 对象。
 *
 * 返回 `z.unknown()` 当一列没有规则（没有规则 = 不校验，但仍然返回 schema 以统一形状）。
 */
export function zodSchemaOf(target: FieldRuleTarget): z.ZodType<unknown> {
  const rules = target.rules.map((rule) => zodRuleOf(rule, target)).filter((schema): schema is z.ZodType<unknown> => schema !== undefined)
  if (rules.length === 0) return z.unknown()
  // 逐条 `safeParse` 取第一条失败：`z.intersection` 会把失败拼成一堆嵌套审计，
  // 这里只要「第一条中文提示」—— 与 `firstRuleFailureOf` 的返回形状一致。
  const [first, ...rest] = rules
  return z.any().superRefine((value, context) => {
    for (const schema of [first!, ...rest]) {
      const parsed = schema.safeParse(value)
      if (!parsed.success) {
        context.addIssue({ code: 'custom', message: parsed.error.issues[0]?.message ?? `${labelOf(target)}格式不正确` })
        return
      }
    }
  })
}

/** 一条失败：哪一列 + 中文提示。 */
export interface FieldRuleFailure {
  readonly prop: string
  readonly message: string
}

/**
 * 按元数据规则校验一组**提交值**（`parseWriteValue` 归一后的存储形状）。
 *
 * 只校验提交了的列：`undefined` 不触发 `required`（`update` 是 patch，不提交一列
 * 不是「违反必填」）；`required` 判的是「显式给空」（`null` / `''`），那是表单清空。
 * 返回第一条失败，全部通过返回 `undefined`。
 */
export function firstRuleFailureOf(
  targets: readonly FieldRuleTarget[],
  input: Readonly<Record<string, unknown>>,
): FieldRuleFailure | undefined {
  for (const target of targets) {
    if (target.rules.length === 0) continue
    if (!(target.prop in input)) continue
    const value = input[target.prop]
    const result = zodSchemaOf(target).safeParse(value)
    if (!result.success) {
      return { prop: target.prop, message: result.error.issues[0]?.message ?? `${labelOf(target)}格式不正确` }
    }
  }
  return undefined
}
