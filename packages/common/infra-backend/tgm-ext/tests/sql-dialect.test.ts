import { describe, expect, test } from 'bun:test'
import { SqlDialect } from '../backend/sql-dialect.ts'

const pg = new SqlDialect('postgres')
const sqlite = new SqlDialect('sqlite')

class Binder {
  readonly values: unknown[] = []
  add(value: unknown): string {
    this.values.push(value)
    return '?'
  }
}

describe('tgm-ext 的裸 SQL 方言片段', () => {
  test('JSON / 时间 / 雪花号的双方言形状', () => {
    expect(pg.jsonParam('?')).toBe('?::jsonb')
    expect(sqlite.jsonParam('?')).toBe('?')
    expect(pg.jsonText('payload')).toBe('CAST(payload AS TEXT)')
    expect(sqlite.jsonText('payload')).toBe('payload')
    expect(pg.idColumn('id', 'id')).toBe('CAST(id AS TEXT) AS id')
    expect(sqlite.idColumn('id')).toBe('CAST(id AS TEXT)')
    expect(pg.nowExpr()).toBe('now()')
    expect(sqlite.nowExpr()).toBe("(unixepoch('subsec') * 1000)")
    expect(pg.nowPlusExpr('?')).toBe("(now() + (? * interval '1 millisecond'))")
    expect(sqlite.nowPlusExpr('?')).toBe('((unixepoch(\'subsec\') * 1000) + ?)')
    expect(pg.timestampText('recover_time'))
      .toBe("to_char(recover_time, 'YYYY-MM-DD HH24:MI:SS.US') AS recover_time")
    expect(sqlite.timestampText('recover_time')).toBe('recover_time')
  })

  test('idEquals 只绑定十进制字符串，非法值恒假', () => {
    const pgBinder = new Binder()
    expect(pg.idEquals('id', '9223372036854775807', pgBinder)).toBe('id = ?::bigint')
    expect(pgBinder.values).toEqual(['9223372036854775807'])

    const sqliteBinder = new Binder()
    expect(sqlite.idEquals('id', '9223372036854775807', sqliteBinder)).toBe('CAST(id AS TEXT) = ?')
    expect(sqliteBinder.values).toEqual(['9223372036854775807'])

    const invalid = new Binder()
    expect(pg.idEquals('id', 'abc', invalid)).toBe('1 = 0')
    expect(invalid.values).toEqual([])
  })

  test('JSON 路径读取与类型判断的双方言形状', () => {
    expect(pg.jsonExtractText('b.configuration', 'transport')).toBe("b.configuration->>'transport'")
    expect(sqlite.jsonExtractText('b.configuration', 'transport'))
      .toBe("json_extract(b.configuration, '$.transport')")
    expect(pg.jsonTypeOf('b.configuration', 'subscribeTopics'))
      .toBe("jsonb_typeof(b.configuration->'subscribeTopics')")
    expect(sqlite.jsonTypeOf('b.configuration', 'subscribeTopics'))
      .toBe("json_type(b.configuration, '$.subscribeTopics')")
  })

  test('行锁子句只在 PG 上出现', () => {
    expect(pg.forUpdate()).toBe(' FOR UPDATE')
    expect(pg.forUpdateOf('s', 'n')).toBe(' FOR UPDATE OF s, n')
    expect(sqlite.forUpdate()).toBe('')
    expect(sqlite.forUpdateOf('s', 'n')).toBe('')
  })

  test('timeValue / timeText 的双方言入口', () => {
    expect(pg.timeValue(0)).toBe('1970-01-01T00:00:00.000Z')
    expect(sqlite.timeValue(0)).toBe(0)
    expect(pg.timeText(new Date('2026-01-02T03:04:05.000Z'))).toBe('2026-01-02T03:04:05.000Z')
    expect(sqlite.timeText(0)).toBe('1970-01-01T00:00:00.000Z')
    expect(pg.bool(true)).toBe(true)
    expect(sqlite.bool(true)).toBe(1)
  })
})
