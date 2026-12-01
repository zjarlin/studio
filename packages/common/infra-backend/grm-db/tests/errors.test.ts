import { describe, expect, test } from 'bun:test'

import {
  DatabaseConflictError,
  DatabaseReferenceError,
  classifyDbWriteFailureOf,
  isDbRejectionOf,
} from '../backend/errors.ts'

/**
 * 写失败的三档判据。
 *
 * ## 为什么这一组值得纯单元测试（不连库）
 *
 * 三个函数都是**形状判据**：给一个对象，回答「这算哪一档」。它们没有 SQL，
 * 也就没有方言差异；真库那一侧（`connection/postgres.test.ts`、
 * `connection/sqljs.test.ts`）验的是「驱动抛出来的东西长这样」，
 * 两份合起来才闭环：
 *
 * | 这一份（纯形状） | 真库那一份 |
 * | --- | --- |
 * | 给 `{ code: '22001' }` ⇒ 拒绝 | PG 上文本超长真的抛 `22001` |
 * | 给 `no such table` 文案 ⇒ 拒绝 | sql.js 上缺表真的抛这句 |
 *
 * 分开的理由是**门控**：`TS_PG_URL` 没设时真库用例整段跳过，而这三条判据
 * 是「改了就该红」的核心 —— 不能因为本机没配库而一起静默。
 *
 * ## 这些数字是哪来的
 *
 * `22` / `23` / `42` 都是 PostgreSQL 的 SQLSTATE 类别（`errcodes-appendix`），
 * `22001` / `22007` / `23505` / `42P01` 那几条是**真库实测**的（`wt_imp_jvm` /
 * `wt_imp_ts`，见 `isDbRejectionOf()` 的注释），不是从文档抄的猜测。
 */

/** 造一个「pg 驱动抛出来的形状」：`code` 平铺，没有 `cause`（池上的错）。 */
function driverError(code: string, message = ''): Error & { code: string } {
  return Object.assign(new Error(message), { code })
}

/** 造一个「事务翻译之后」的形状：领域类型 + 原始错误挂在 `cause` 上。 */
function wrapped<T extends Error>(wrapped: T, code: string): T {
  ;(wrapped as unknown as { cause: unknown }).cause = { code }
  return wrapped
}

describe('isDbRejectionOf：库拒绝了这次输入（22 / 42 类）', () => {
  test('文本超长 / 时间格式 / 时间越界 / 非法文本表示都算', () => {
    // 四条都在真库上打过（`wt_imp_jvm` 对 `iot_simulator`），JVM 全给
    // `400 数据库拒绝该操作`，而修前的 TS 给 500。
    for (const code of ['22001', '22007', '22008', '22P02', '22003']) {
      expect({ code, rejection: isDbRejectionOf(driverError(code)) }).toEqual({ code, rejection: true })
    }
  })

  test('缺表 / 缺列（42 类）也算：那是登记写错了表名或列名', () => {
    expect(isDbRejectionOf(driverError('42P01'))).toBe(true)
    expect(isDbRejectionOf(driverError('42703'))).toBe(true)
  })

  test('事务翻译之后 code 挂在 cause 上也要认', () => {
    // `db.transaction()` 在边界上会把 `pg` 的错包成领域错误，`code` 掉进 `cause`
    // —— 与 `classifyDbWriteFailureOf()` 要穿的那一层是同一层。
    expect(isDbRejectionOf(wrapped(new Error('x'), '22001'))).toBe(true)
  })

  test('sql.js 没有 SQLSTATE，只给文案：缺表 / 缺列按文案认', () => {
    // 实测文案（`connection/sqljs.test.ts` 同一条）：
    //   `no such table: nope_table`
    //   `no such column: nope_column`
    expect(isDbRejectionOf(new Error('no such table: nope_table'))).toBe(true)
    expect(isDbRejectionOf(new Error('no such column: nope_column'))).toBe(true)
  })

  test('**不是**拒绝的那些：23 类、连接错、程序缺陷都不能算', () => {
    // 23 类是 conflict / reference 的专门处置（409），归成 400 会把
    // 「这个编码已存在」说成「你的内容不被接受」。
    expect(isDbRejectionOf(driverError('23505', 'duplicate key'))).toBe(false)
    expect(isDbRejectionOf(driverError('23502', 'null value'))).toBe(false)
    expect(isDbRejectionOf(driverError('23503', 'foreign key'))).toBe(false)
    // 连接类：那是服务端/网络，用户改什么都没用。
    expect(isDbRejectionOf(driverError('57P01'))).toBe(false)
    expect(isDbRejectionOf(driverError('08006'))).toBe(false)
    // `no such function` 是写错了函数名（程序缺陷），不是调用方的输入。
    expect(isDbRejectionOf(new Error('no such function: foo'))).toBe(false)
    // 不是对象 / 空值。
    expect(isDbRejectionOf(undefined)).toBe(false)
    expect(isDbRejectionOf(null)).toBe(false)
    expect(isDbRejectionOf('22001')).toBe(false)
  })
})

describe('classifyDbWriteFailureOf 与 isDbRejectionOf 的分工', () => {
  /**
   * 两条判据**互斥**：一档归 conflict/reference（409），另一档归拒绝（400），
   * 中间不许有交集也不许有空洞（空洞就是 500）。
   *
   * 这条用例守的是「有人把 `22` 加进 `classifyDbWriteFailureOf` 的 `23` 前缀判断」
   * 那种改法 —— 它会让超长字段变成「数据已存在」的提示。
   */
  test('23 类只走 conflict / reference，22 与 42 类只走拒绝 —— 不许同时认领', () => {
    const table = [
      ['23505', 'conflict'],
      ['23502', 'conflict'],
      ['23514', 'conflict'],
      ['23503', 'reference'],
    ] as const
    for (const [code, expected] of table) {
      const error = driverError(code)
      expect({ code, failure: classifyDbWriteFailureOf(error), rejection: isDbRejectionOf(error) })
        .toEqual({ code, failure: expected, rejection: false })
    }
    for (const code of ['22001', '22003', '22007', '22008', '22P02', '42P01', '42703']) {
      const error = driverError(code)
      // 判据是 `rejected`（−1 档），**不是** conflict —— 归成 conflict 会让
      // 「这一列的内容不被接受」被说成「数据已存在」。
      expect({ code, failure: classifyDbWriteFailureOf(error), rejection: isDbRejectionOf(error) })
        .toEqual({ code, failure: 'rejected', rejection: true })
    }
  })

  /**
   * 互斥不等于穷尽：`57P01`（admin shutdown）两边都不归，落回 500。
   *
   * 这条与上一条是一对 —— 上一条守「别把 22 塞进 23」，这一条守
   * 「别为了消灭 500 把连接类也归成 400」。用户改什么都没用的错误，
   * 说成「你的输入有问题」只是把排查方向带偏。
   */
  test('既不冲突也不拒绝的错误落回 500（连接类 / 程序缺陷）', () => {
    for (const code of ['57P01', '08006', '53300']) {
      const error = driverError(code)
      expect({ code, failure: classifyDbWriteFailureOf(error), rejection: isDbRejectionOf(error) })
        .toEqual({ code, failure: 'rejected', rejection: false })
    }
  })

  test('领域类型优先于 cause 里的 code', () => {
    // `DatabaseConflictError` 是本包抛的，身份判定最准 —— 即使它的 `cause` 是
    // 一个 22 类（理论上不会同时发生），也必须按冲突处置。
    expect(classifyDbWriteFailureOf(wrapped(new DatabaseConflictError('x'), '22001'))).toBe('conflict')
    expect(classifyDbWriteFailureOf(new DatabaseReferenceError('x'))).toBe('reference')
  })
})
