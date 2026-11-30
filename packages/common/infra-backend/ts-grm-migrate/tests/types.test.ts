import { describe, expect, test } from 'bun:test'
import { compareTypes, modelFamily, typeFamily } from '../backend/schema/types.ts'

/**
 * 类型可表达性的偏序表 —— 这张表是「该不该 alter 类型」的唯一判据。
 *
 * 背景：ts-grm 模型只有 6 个类型词（`bigint` / `varchar` / `integer` / `boolean` /
 * `simple-json` / `double precision`），而库里真实存在 `timestamp` / `jsonb` / `uuid` /
 * `numeric(p,s)` / `smallint` 十几种。于是「模型说 varchar、库里是 timestamp」有两种
 * 完全不同的含义，判错任一边都会产生破坏性迁移。
 */

describe('typeFamily：等价写法归一', () => {
  test('文本类全部归到 text（长度不表达）', () => {
    for (const type of ['text', 'varchar(50)', 'character varying(255)', 'char(2)', 'citext']) {
      expect(typeFamily(type)).toBe('text')
    }
  })

  test('时间戳带不带时区都归到 timestamp', () => {
    expect(typeFamily('timestamptz')).toBe('timestamp')
    expect(typeFamily('timestamp with time zone')).toBe('timestamp')
    expect(typeFamily('timestamp without time zone')).toBe('timestamp')
    expect(typeFamily('timestamp')).toBe('timestamp')
  })

  test('整数族各自的族名不合并（宽窄要靠 INTEGER_RANK 判）', () => {
    expect(typeFamily('smallint')).toBe('smallint')
    expect(typeFamily('int2')).toBe('smallint')
    expect(typeFamily('integer')).toBe('integer')
    expect(typeFamily('int4')).toBe('integer')
    expect(typeFamily('bigint')).toBe('bigint')
    expect(typeFamily('int8')).toBe('bigint')
  })

  test('numeric 带参数也归到 numeric', () => {
    expect(typeFamily('numeric(19,2)')).toBe('numeric')
    expect(typeFamily('numeric(10, 2)')).toBe('numeric')
    expect(typeFamily('decimal')).toBe('numeric')
  })
})

describe('modelFamily：模型词 → 族', () => {
  test('simple-json 与 varchar 同族（本仓都是文本列）', () => {
    expect(modelFamily('varchar')).toBe('text')
    expect(modelFamily('simple-json')).toBe('text')
  })

  test('double precision 归到 double', () => {
    expect(modelFamily('double precision')).toBe('double')
  })
})

describe('compareTypes：该不该 alter', () => {
  test('同族 = same（不 alter）', () => {
    expect(compareTypes('text', 'varchar')).toBe('same')
    expect(compareTypes('varchar(50)', 'varchar')).toBe('same')
    expect(compareTypes('bigint', 'bigint')).toBe('same')
  })

  test('模型把库里的类型压扁 = model-collapsed（不 alter）', () => {
    // 本仓有意为之：createTime 声明 varchar，写侧统一传 yyyy-MM-dd HH:mm:ss 文本。
    // alter 成 timestamp 会反过来打断写侧。
    for (const actual of ['timestamp', 'timestamptz', 'jsonb', 'uuid', 'date', 'bytea']) {
      expect(compareTypes(actual, 'varchar')).toBe('model-collapsed')
    }
  })

  test('模型更宽 = widen（安全扩宽，该 alter）', () => {
    expect(compareTypes('integer', 'bigint')).toBe('widen')
    expect(compareTypes('smallint', 'bigint')).toBe('widen')
  })

  test('模型更窄 = conflict（可能丢数据，交给破坏性判定）', () => {
    expect(compareTypes('bigint', 'integer')).toBe('conflict')
    expect(compareTypes('numeric(19,2)', 'integer')).toBe('conflict')
  })

  /**
   * `smallint → integer` 是**存储放粗**，不是收窄也不是扩宽。
   *
   * 模型侧没有 `smallint` 这个词，所以「库是 smallint、模型是 integer」只表示
   * 「这是一个整数」——不是「我要把 smallint 改掉」。值域上 smallint ⊂ integer，
   * alter 只会换来一次全表重写。
   *
   * 真库实测：`system_notice_scope.deleted` 是 `smallint DEFAULT 0`，而
   * `LOGICAL_DELETED` trait 声明 `integer`。判成 widen 就会产出
   * `alter column deleted type integer`。
   */
  test('smallint → integer = model-collapsed（存储放粗，不 alter）', () => {
    expect(compareTypes('smallint', 'integer')).toBe('model-collapsed')
  })

  test('smallint → bigint 仍是 widen（真的是扩宽）', () => {
    expect(compareTypes('smallint', 'bigint')).toBe('widen')
  })

  test('跨族 = conflict', () => {
    expect(compareTypes('text', 'integer')).toBe('conflict')
    expect(compareTypes('jsonb', 'boolean')).toBe('conflict')
    expect(compareTypes('boolean', 'double precision')).toBe('conflict')
  })
})
