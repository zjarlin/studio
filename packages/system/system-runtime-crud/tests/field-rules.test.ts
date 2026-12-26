import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'

import { firstRuleFailureOf, zodSchemaOf, type ColumnRule, type FieldRuleTarget } from '../backend/field-rules.ts'
import { RuntimeCrud } from '../backend/database-runtime.ts'
import { openRuntimeSqlite, registerResource, type RuntimeDatabase } from './support/database.ts'

/**
 * 元数据校验规则（`option.column[].rules` → zod）的行为用例。
 *
 * 分两层：
 * 1. **单元**：`zodSchemaOf` / `firstRuleFailureOf` 对各类规则的判据与中文文案；
 * 2. **集成**：一条真资源登记带 `rules`，走 `RuntimeCrud.create` / `update` —— 证明
 *    规则真的在写入口生效，而不只是单元里「函数能跑」。
 */

const RULES_RESOURCE = {
  code: 'PhoneRecord',
  table: 'phone_record',
  id: 'id',
  permissions: { read: 'R', create: 'C', update: 'U', delete: 'D' },
  option: {
    title: '手机号记录',
    column: [
      { prop: 'id', type: 'number', storage: { column: 'id', type: 'long', nullable: false, create: true, update: false } },
      {
        prop: 'mobile',
        label: '手机号',
        rules: [
          { required: true, message: '手机号不能为空' },
          { pattern: '^1[3-9]\\d{9}$', message: '手机号格式不正确' },
        ],
        storage: { column: 'mobile', type: 'string', nullable: true },
      },
      {
        prop: 'email',
        label: '邮箱',
        rules: [{ type: 'email' }],
        storage: { column: 'email', type: 'string', nullable: true },
      },
      {
        prop: 'nickname',
        label: '昵称',
        rules: [{ min: 2, max: 8 }, { len: 4 }],
        storage: { column: 'nickname', type: 'string', nullable: true },
      },
    ],
  },
} as const

const SIGNED_IN: HttpContext = {
  principal: principal({ userId: 1, userType: 1, tenantId: '7', permissions: ['*:*'], roles: [] }),
  visitTenantId: '7',
}

function target(prop: string, rules: readonly ColumnRule[], label?: string): FieldRuleTarget {
  return { prop, ...(label === undefined ? {} : { label }), rules }
}

describe('元数据 rules → zod（单元）', () => {
  test('required：空值 / undefined / 空串拒绝，文案取 rule.message 或中文回退', () => {
    const withMessage = target('mobile', [{ required: true, message: '手机号不能为空' }], '手机号')
    const fallback = target('mobile', [{ required: true }], '手机号')

    expect(zodSchemaOf(withMessage).safeParse('13800138000').success).toBe(true)
    expect(zodSchemaOf(withMessage).safeParse('').success).toBe(false)
    expect(zodSchemaOf(withMessage).safeParse(null).success).toBe(false)
    expect(zodSchemaOf(withMessage).safeParse(undefined).success).toBe(false)

    const failed = zodSchemaOf(withMessage).safeParse('')
    expect(failed.success).toBe(false)
    if (!failed.success) expect(failed.error.issues[0]?.message).toBe('手机号不能为空')

    const fallbackFailed = zodSchemaOf(fallback).safeParse('')
    if (!fallbackFailed.success) expect(fallbackFailed.error.issues[0]?.message).toBe('手机号不能为空')
    else throw new Error('应当失败')
  })

  test('pattern：字符串与 /.../flags 两种写法；空值不校验格式', () => {
    const plain = target('code', [{ pattern: '^[A-Z]{2}\\d+$' }], '编码')
    expect(zodSchemaOf(plain).safeParse('AB12').success).toBe(true)
    expect(zodSchemaOf(plain).safeParse('ab12').success).toBe(false)
    expect(zodSchemaOf(plain).safeParse('').success).toBe(true)

    const slashed = target('code', [{ pattern: '/^[a-z]+$/i' }])
    expect(zodSchemaOf(slashed).safeParse('ABC').success).toBe(true)
    const bad = zodSchemaOf(plain).safeParse('x')
    if (!bad.success) expect(bad.error.issues[0]?.message).toBe('编码格式不正确')
    else throw new Error('应当失败')

    // 非法正则被忽略（不抛）：元数据写错多一点也不至于让整列校验崩掉。
    expect(zodSchemaOf(target('code', [{ pattern: '[' }])).safeParse('anything').success).toBe(true)
  })

  test('type：email / url / integer / number 的通过、拒绝与失败用例', () => {
    const email = target('mail', [{ type: 'email' }], '邮箱')
    expect(zodSchemaOf(email).safeParse('a@b.co').success).toBe(true)
    for (const bad of ['no-at', 'a@b', 'a b@c.com', '']) {
      expect(zodSchemaOf(email).safeParse(bad).success).toBe(bad === '')
    }
    const url = target('site', [{ type: 'url' }], '站点')
    expect(zodSchemaOf(url).safeParse('https://a.test').success).toBe(true)
    expect(zodSchemaOf(url).safeParse('ftp://a.test').success).toBe(false)
    const integer = target('qty', [{ type: 'integer' }], '数量')
    expect(zodSchemaOf(integer).safeParse('12').success).toBe(true)
    expect(zodSchemaOf(integer).safeParse('1.5').success).toBe(false)
    const number = target('rate', [{ type: 'number' }], '比率')
    expect(zodSchemaOf(number).safeParse('1.5').success).toBe(true)
    expect(zodSchemaOf(number).safeParse(3).success).toBe(true)
    expect(zodSchemaOf(number).safeParse('x').success).toBe(false)
  })

  test('min / max / len：字符串长度按长度判，数字按数值判', () => {
    const minOnly = target('name', [{ min: 2 }], '名称')
    expect(zodSchemaOf(minOnly).safeParse('ab').success).toBe(true)
    expect(zodSchemaOf(minOnly).safeParse('a').success).toBe(false)
    expect(zodSchemaOf(target('n', [{ min: 2 }])).safeParse(1).success).toBe(false)
    expect(zodSchemaOf(target('n', [{ min: 2 }])).safeParse(2).success).toBe(true)

    const maxOnly = target('name', [{ max: 3 }], '名称')
    expect(zodSchemaOf(maxOnly).safeParse('abcd').success).toBe(false)
    expect(zodSchemaOf(maxOnly).safeParse('abc').success).toBe(true)

    const len = target('name', [{ len: 4 }], '名称')
    expect(zodSchemaOf(len).safeParse('abcd').success).toBe(true)
    expect(zodSchemaOf(len).safeParse('abc').success).toBe(false)
    const lenBad = zodSchemaOf(len).safeParse('abc')
    if (!lenBad.success) expect(lenBad.error.issues[0]?.message).toBe('名称长度必须为 4')
    else throw new Error('应当失败')
  })

  test('enum：取值必须在集合内，String 化比较（long 列提交字符串）', () => {
    const status = target('status', [{ enum: [1, 2, 3] }], '状态')
    expect(zodSchemaOf(status).safeParse('2').success).toBe(true)
    expect(zodSchemaOf(status).safeParse(1).success).toBe(true)
    expect(zodSchemaOf(status).safeParse('9').success).toBe(false)
    const bad = zodSchemaOf(status).safeParse('9')
    if (!bad.success) expect(bad.error.issues[0]?.message).toBe('状态取值不在允许范围')
    else throw new Error('应当失败')
  })

  test('firstRuleFailureOf：只验提交了的列（update 的 patch 语义）；返回第一条失败', () => {
    const targets = [
      target('mobile', [{ required: true, message: '手机号不能为空' }, { pattern: '^1\\d{10}$', message: '手机号格式不正确' }], '手机号'),
      target('email', [{ type: 'email', message: '邮箱格式不正确' }], '邮箱'),
    ]

    // 没提交 mobile → 不触发 required。
    expect(firstRuleFailureOf(targets, {})).toBeUndefined()
    // 提交空串 → required 报第一条。
    expect(firstRuleFailureOf(targets, { mobile: '' })).toEqual({ prop: 'mobile', message: '手机号不能为空' })
    // 提交了但格式错 → 第二条。
    expect(firstRuleFailureOf(targets, { mobile: '123' })).toEqual({ prop: 'mobile', message: '手机号格式不正确' })
    // 手机号对、邮箱错 → 报邮箱。
    expect(firstRuleFailureOf(targets, { mobile: '13800138000', email: 'bad' })).toEqual({
      prop: 'email',
      message: '邮箱格式不正确',
    })
    expect(firstRuleFailureOf(targets, { mobile: '13800138000', email: 'a@b.co' })).toBeUndefined()
  })
})

describe('元数据 rules 在 create / update 生效（集成）', () => {
  let db: RuntimeDatabase
  let runtime: RuntimeCrud

  beforeEach(async () => {
    db = await openRuntimeSqlite()
    await db.query(
      `CREATE TABLE phone_record (
        id INTEGER NOT NULL,
        mobile TEXT,
        email TEXT,
        nickname TEXT,
        PRIMARY KEY (id)
      )`,
    )
    await registerResource(db, RULES_RESOURCE)
    runtime = new RuntimeCrud(db.db)
  })

  afterEach(async () => {
    await db.close()
  })

  test('create：规则违反时 400（中文文案来自元数据），通过时正常落库', async () => {
    // 手机号为空 → 第一条 required 的 message。
    await expect(runtime.create('PhoneRecord', SIGNED_IN, { id: '1', mobile: '' }))
      .rejects.toMatchObject({ kind: 'validation', message: '手机号不能为空' })
    // 手机号格式错。
    await expect(runtime.create('PhoneRecord', SIGNED_IN, { id: '2', mobile: '123' }))
      .rejects.toMatchObject({ kind: 'validation', message: '手机号格式不正确' })
    // 邮箱格式错 → email 的回退中文。
    await expect(runtime.create('PhoneRecord', SIGNED_IN, { id: '3', mobile: '13800138000', email: 'bad' }))
      .rejects.toMatchObject({ kind: 'validation', message: '邮箱格式不正确' })

    const created = await runtime.create('PhoneRecord', SIGNED_IN, {
      id: '4',
      mobile: '13800138000',
      email: 'a@b.co',
    })
    expect(created).toBeDefined()
    expect(await db.query('SELECT mobile FROM phone_record WHERE id = ?', [4])).toMatchObject({
      rows: [{ mobile: '13800138000' }],
    })
  })

  test('update：只校验提交了的列（patch 语义），没提交 mobile 不触发 required', async () => {
    await runtime.create('PhoneRecord', SIGNED_IN, { id: '10', mobile: '13800138000' })

    // 只改 email（合法）→ 成功（没提交 mobile 不算违反必填）。
    await expect(runtime.update('PhoneRecord', SIGNED_IN, { id: '10', email: 'a@b.co' })).resolves.toBeDefined()

    // 显式提交空手机号 → 违反 required。
    await expect(runtime.update('PhoneRecord', SIGNED_IN, { id: '10', mobile: '' }))
      .rejects.toMatchObject({ kind: 'validation', message: '手机号不能为空' })
  })

  test('校验失败是 platform 错误（不是 500），且非规则字段行为不变', async () => {
    let caught: unknown
    try {
      await runtime.create('PhoneRecord', SIGNED_IN, { id: '5', mobile: '13800138000', nickname: 'a' })
    } catch (error) {
      caught = error
    }
    expect(isPlatformError(caught)).toBe(true)
  })
})
