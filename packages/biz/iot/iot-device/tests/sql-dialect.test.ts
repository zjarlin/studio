import { describe, expect, test } from 'bun:test'
import { dialectOf } from '../backend/sql.ts'

function dbOf(dialect: 'postgres' | 'sqlite') {
  return {
    connection: () => ({
      dialect,
      placeholder: dialect === 'postgres' ? 'numbered' as const : 'positional' as const,
    }),
  }
}

describe('装配域裸 SQL 片段', () => {
  test('绑定器与通用方言片段来自 tgm-ext', () => {
    const pg = dialectOf(dbOf('postgres') as never)
    const b = pg.bindings()
    expect(b.add('a')).toBe('?1')
    expect(b.add('b')).toBe('?2')
    expect(pg.idEquals('id', '9223372036854775807', b)).toBe('id = ?3::bigint')
    expect(pg.jsonParam('?4')).toBe('?4::jsonb')
    expect(pg.nowExpr()).toBe('now()')
    expect(pg.forUpdate()).toBe(' FOR UPDATE')
    expect(pg.forUpdateOf('s', 'n')).toBe(' FOR UPDATE OF s, n')

    const sqlite = dialectOf(dbOf('sqlite') as never)
    const sb = sqlite.bindings()
    expect(sb.add('a')).toBe('?1')
    expect(sqlite.idEquals('id', '9223372036854775807', sb)).toBe('CAST(id AS TEXT) = ?2')
    expect(sqlite.jsonParam('?1')).toBe('?1')
    expect(sqlite.nowExpr()).toBe("(unixepoch('subsec') * 1000)")
    expect(sqlite.forUpdate()).toBe('')
    expect(sqlite.forUpdateOf('s', 'n')).toBe('')
  })
})
