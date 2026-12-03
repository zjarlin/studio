import { describe, expect, test } from 'bun:test'
import { analyzeStatement, wrapForRowLimit } from '../backend/statement.ts'

/**
 * 这些断言针对的是**静默缺陷**，不是 happy path。
 *
 * 三条真实后果：
 *
 * 1. **多语句在 SQLite 上只跑第一条**。`insert …; insert …` 经 `prepare()` 返回成功，
 *    第二条被丢掉。用户以为两条都写了，而库里只有一行 —— 这条只能在这里拦。
 * 2. **注释与字面量会伪装成关键字**。`/* delete *​/ select 1` 是读，
 *    `select '/* drop *​/'` 也是读；朴素的 `startsWith` 会把两者判反。
 * 3. **`text` 必须是可执行原文**。词法扫描剥掉了字面量内容，从标记 `join` 回去
 *    得到的语句跑不起来（`select 'a b'` 变成 `select`）。这一条钉住「用原文」。
 */

const kindOf = (sql: string) => analyzeStatement(sql).kind

describe('种类判定', () => {
  test('读：select / with-select / values / table', () => {
    expect(kindOf('select 1')).toBe('read')
    expect(kindOf('SELECT * FROM t WHERE a = 1')).toBe('read')
    expect(kindOf('values (1, 2)')).toBe('read')
    expect(kindOf('table information_schema.tables')).toBe('read')
    expect(kindOf('with x as (select 1) select * from x')).toBe('read')
    // 递归 CTE：`recursive` 这个词不能把 CTE 名的查找带偏。
    expect(kindOf('with recursive t(n) as (select 1 union all select n+1 from t where n<3) select n from t'))
      .toBe('read')
    // 多个 CTE + `materialized` 修饰。
    expect(kindOf('with a as materialized (select 1), b as not materialized (select 2) select * from a, b'))
      .toBe('read')
  })

  test('写：with 开头的写语句按主语句归类，不按第一个词', () => {
    expect(kindOf('insert into t values (1)')).toBe('write')
    expect(kindOf('update t set a = 1')).toBe('write')
    expect(kindOf('delete from t')).toBe('write')
    expect(kindOf('with x as (select 1) insert into t select * from x')).toBe('write')
    expect(kindOf('with x as (select 1) update t set a = 1')).toBe('write')
    expect(kindOf('copy t to stdout')).toBe('write')
    expect(kindOf('call p()')).toBe('write')
  })

  test('DDL 与元语句分开归类', () => {
    expect(kindOf('create table t (id int)')).toBe('ddl')
    expect(kindOf('drop table t')).toBe('ddl')
    expect(kindOf('alter table t add column b int')).toBe('ddl')
    expect(kindOf('vacuum')).toBe('ddl')
    expect(kindOf('explain select 1')).toBe('meta')
    expect(kindOf('show search_path')).toBe('meta')
    // `set` 在 PostgreSQL 上是事务局部的（回滚即复原），所以留在 meta。
    expect(kindOf('set search_path = public')).toBe('meta')
  })

  /**
   * 会话级语句：**回滚收不回来的那些**。
   *
   * 这一类不按权限放行。判据来自实测（sql.js 1.17，回滚后逐条读回）：赋值形式的
   * `pragma` 与 `attach` 在事务回滚之后**仍然生效**，而这条连接与整个应用共用 ——
   * 一条 `pragma query_only = 1` 会让登录、登记、所有写入一起报
   * `attempt to write a readonly database`，直到重启进程。
   *
   * 白名单（只读内省 pragma）在这条判据的另一侧：它们只返回行，两种方言都在事务里安全。
   */
  test('会话级：事务 / 挂库 / 切换库恒拒绝', () => {
    for (const sql of [
      'begin', 'begin transaction', 'start transaction', 'commit', 'rollback',
      'savepoint sp1', 'release sp1', "attach database 'x.db' as aux", 'detach database aux', 'use other',
    ]) {
      expect([sql, kindOf(sql)]).toEqual([sql, 'session'])
    }
  })

  test('会话级：赋值形式的 `pragma` 恒拒绝，等号优先于白名单', () => {
    expect(kindOf('pragma query_only = 1')).toBe('session')
    expect(kindOf('pragma foreign_keys = on')).toBe('session')
    expect(kindOf('pragma case_sensitive_like = on')).toBe('session')
    expect(kindOf('pragma journal_mode = memory')).toBe('session')
    // 白名单里的名字也照样拒：`pragma user_version` 是读，`pragma user_version = 5` 是写库头。
    expect(kindOf('pragma user_version')).toBe('meta')
    expect(kindOf('pragma user_version = 5')).toBe('session')
    // `pragma main.query_only = 1`（带 schema 前缀）也是赋值。
    expect(kindOf('pragma main.query_only = 1')).toBe('session')
  })

  test('会话级：白名单外的裸 pragma 一律拒绝（白名单=只读内省）', () => {
    // 白名单里：只返回行。
    for (const sql of [
      'pragma table_info("t")',
      'pragma table_list',
      'pragma index_list(t)',
      'pragma database_list',
      'pragma foreign_key_check(t)',
      'pragma compile_options',
      'pragma integrity_check',
    ]) {
      expect([sql, kindOf(sql)]).toEqual([sql, 'meta'])
    }
    // 白名单外：可能改连接状态，也可能什么都不做 —— 但「可能」就够拒了。
    expect(kindOf('pragma cache_size = 100000')).toBe('session')
    expect(kindOf('pragma wal_checkpoint')).toBe('session')
    expect(kindOf('pragma')).toBe('session')
    // 名字不认识的 pragma 也不放行：白名单判据，不是黑名单。
    expect(kindOf('pragma some_future_thing = 1')).toBe('session')
    expect(kindOf('pragma some_future_thing')).toBe('session')
  })

  test('会话级：`with … insert` 之后跟着会话词也按会话判', () => {
    // 语法上不成立，但判据不能因为「认识 with」就把它当读放行。
    expect(kindOf('with x as (select 1) commit')).toBe('session')
  })

  test('`select … into` 单列一类（PostgreSQL 会建表）', () => {
    expect(kindOf('select * into t2 from t1')).toBe('read-into')
    expect(kindOf('with x as (select 1) select * into t2 from x')).toBe('read-into')
    // 子查询里的 `into` 不算（那也不是合法语法，但不该让整句变成 read-into）。
    expect(kindOf('select a from t where a in (select b from u)')).toBe('read')
  })

  test('认不出来就是 unknown，不猜', () => {
    expect(kindOf('')).toBe('unknown')
    expect(kindOf('   ')).toBe('unknown')
    expect(kindOf('-- 只有注释')).toBe('unknown')
    expect(kindOf('/* 只有块注释 */')).toBe('unknown')
    // `with` 之后跟一个本表不认识的词 ⇒ 不猜成读。
    expect(kindOf('with x as (select 1) nonsense')).toBe('unknown')
    expect(kindOf('frobnicate the database')).toBe('unknown')
  })
})

describe('注释与字面量不能伪装成关键字', () => {
  test('前置注释不影响首词', () => {
    expect(kindOf('-- delete everything\nselect 1')).toBe('read')
    expect(kindOf('/* delete from t */ select 1')).toBe('read')
    expect(kindOf('/* a */ /* b */ select 1')).toBe('read')
    // 反过来也要成立：注释里写着 select，真语句是 delete。
    expect(kindOf('/* select 1 */ delete from t')).toBe('write')
  })

  test('字面量与引用标识符里的词不参与判定', () => {
    expect(kindOf("select 'drop table t' as note")).toBe('read')
    expect(kindOf('select "update" from t')).toBe('read')
    expect(kindOf("select 'it''s' as note")).toBe('read')
    // 字面量里带分号不是语句边界。
    expect(analyzeStatement("select 'a;b' as note").multiple).toBe(false)
    expect(analyzeStatement("select 'a;b' as note").kind).toBe('read')
  })

  test('块注释里带引号也能正确闭掉', () => {
    // 朴素实现会先看见 `'` 就进字符串状态，然后整句都错。
    expect(analyzeStatement("/* ' */ select 1").kind).toBe('read')
  })
})

describe('多语句必须被拒', () => {
  test('分号分隔的两条语句', () => {
    const analysis = analyzeStatement('insert into t values (1); insert into t values (2)')
    expect(analysis.multiple).toBe(true)
  })

  test('结尾分号不算多语句', () => {
    expect(analyzeStatement('select 1;').multiple).toBe(false)
    expect(analyzeStatement('select 1 ;  ').multiple).toBe(false)
  })

  test('括号里的分号不是语句边界', () => {
    expect(analyzeStatement('select (1) as a; ').multiple).toBe(false)
    expect(analyzeStatement('select 1').multiple).toBe(false)
  })

  /**
   * 分号之后只有注释 / 只有空白 / 只有多余分号 —— **都不是**第二条语句。
   *
   * 这条边界值一次钱：判宽了会把用户习惯性的 `select 1; -- 备注` 拒掉，而那种写法
   * 在每一个 SQL 客户端里都成立；判窄了才是真缺陷（SQLite 静默只跑第一条）。
   * 所以判据是「边界之后还有没有**词法标记**」，注释在扫描阶段就没了。
   */
  test('分号之后只有注释 / 空白 / 多余分号都不算多语句', () => {
    expect(analyzeStatement('select 1; -- 还有一句注释').multiple).toBe(false)
    expect(analyzeStatement('select 1; /* 也是注释 */').multiple).toBe(false)
    expect(analyzeStatement('select 1;   ').multiple).toBe(false)
    expect(analyzeStatement('select 1;;').multiple).toBe(false)
    // 反过来：边界之后有真标记就是多语句，哪怕它只有两个字符。
    expect(analyzeStatement('select 1; select 2').multiple).toBe(true)
    expect(analyzeStatement('select 1; /* c */ select 2').multiple).toBe(true)
  })
})

describe('执行原文', () => {
  test('`text` 保留字面量原文（不能从标记重建）', () => {
    const sql = "select 'a b' as note, 2 as n from t"
    expect(analyzeStatement(sql).text).toBe(sql)
  })

  test('去掉首尾空白与结尾分号（分号会让包装后的语句语法错）', () => {
    expect(analyzeStatement('  select 1 ;  ').text).toBe('select 1')
    expect(analyzeStatement('select 1;').text).toBe('select 1')
  })

  test('中间的分号与注释原样保留', () => {
    const sql = "select '-- not a comment' as a"
    expect(analyzeStatement(sql).text).toBe(sql)
  })
})

describe('可包一层', () => {
  test('只有 read 可包', () => {
    expect(analyzeStatement('select 1').wrappable).toBe(true)
    expect(analyzeStatement('with x as (select 1) select * from x').wrappable).toBe(true)
    expect(analyzeStatement('values (1)').wrappable).toBe(true)
    // 元语句包了就必炸（PG 42601 / sql.js 语法错）。
    expect(analyzeStatement('explain select 1').wrappable).toBe(false)
    expect(analyzeStatement('show search_path').wrappable).toBe(false)
    expect(analyzeStatement('pragma table_info("t")').wrappable).toBe(false)
    expect(analyzeStatement('create table t (id int)').wrappable).toBe(false)
    expect(analyzeStatement('select * into t2 from t1').wrappable).toBe(false)
  })

  test('外层 limit：原语句自带 limit 时少的那一侧赢', async () => {
    // 语义靠真库验证（见 `tests/execute.test.ts` 的 SQLite 一组）；
    // 这里只钉拼接形状，避免别名被改成与用户列冲突的写法。
    expect(wrapForRowLimit('select 1 AS a', 5, 'zj_wb_rows'))
      .toBe('select * from (select 1 AS a) zj_wb_rows limit 5')
  })
})
