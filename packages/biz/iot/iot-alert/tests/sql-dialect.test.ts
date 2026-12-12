import { describe, expect, test } from 'bun:test'
import { alertSql } from '../backend/sql.ts'
import { ruleSql } from '../backend/rule-sql.ts'

function dbOf(dialect: 'postgres' | 'sqlite') {
  return {
    connection: () => ({
      dialect,
      placeholder: dialect === 'postgres' ? 'numbered' as const : 'positional' as const,
    }),
  }
}

describe('告警/规则裸 SQL 片段', () => {
  test('AlertSql 继承 tgm-ext 的方言片段，绑定器产出编号占位', () => {
    const pg = alertSql(dbOf('postgres') as never)
    const pgBindings = pg.bindings()
    expect(pgBindings.add('a')).toBe('?1')
    expect(pgBindings.add('b')).toBe('?2')
    expect(pg.jsonParam(pgBindings.add('{"a":1}'))).toBe('?3::jsonb')
    expect(pg.nowExpr()).toBe('now()')
    expect(pg.timestampText('recover_time'))
      .toBe("to_char(recover_time, 'YYYY-MM-DD HH24:MI:SS.US') AS recover_time")
    expect(pg.idEquals('id', '9223372036854775807', pgBindings)).toBe('id = ?4::bigint')

    const sqlite = alertSql(dbOf('sqlite') as never)
    const sqliteBindings = sqlite.bindings()
    expect(sqliteBindings.add('a')).toBe('?1')
    expect(sqlite.jsonParam('?1')).toBe('?1')
    expect(sqlite.nowExpr()).toBe("(unixepoch('subsec') * 1000)")
    expect(sqlite.timestampText('recover_time')).toBe('recover_time')
    expect(sqlite.idEquals('id', '9223372036854775807', sqliteBindings)).toBe('CAST(id AS TEXT) = ?2')
  })

  test('RuleSql 的租户谓词与绑定器同口径', () => {
    const pg = ruleSql(dbOf('postgres') as never)
    const b = pg.bindings()
    expect(b.add('tenant')).toBe('?1')
    expect(pg.nowExpr()).toBe('now()')
    expect(pg.timestampText('created_at'))
      .toBe("to_char(created_at, 'YYYY-MM-DD HH24:MI:SS.US') AS created_at")
    expect(pg.idEquals('id', '9223372036854775807', b)).toBe('id = ?2::bigint')

    const sqlite = ruleSql(dbOf('sqlite') as never)
    const sb = sqlite.bindings()
    expect(sqlite.idEquals('id', '9223372036854775807', sb)).toBe('CAST(id AS TEXT) = ?1')
    expect(sqlite.nowPlusExpr('?1')).toBe("((unixepoch('subsec') * 1000) + ?1)")
  })
})
